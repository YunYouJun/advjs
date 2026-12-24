import CryptoKit
import Foundation

/// Deterministic SHA-256 fingerprint for managed agent task requests and idempotency records.
public enum AgentRequestFingerprint {
    public static func compute(
        for request: CreateTaskRequest,
        applicationID: String? = nil,
        accountID: String? = nil
    ) throws -> String {
        struct Envelope: Encodable {
            let accountId: String?
            let applicationId: String?
            let capability: AgentCapability
            let input: [String: ContentValue]
            let locale: String
            let project: AgentProjectContext
            let protocolVersion: Int
        }

        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        let canonical = try encoder.encode(
            Envelope(
                accountId: accountID,
                applicationId: applicationID,
                capability: request.capability,
                input: request.input,
                locale: request.locale,
                project: request.project,
                protocolVersion: request.protocolVersion
            )
        )
        let digest = SHA256.hash(data: canonical)
            .map { String(format: "%02x", $0) }
            .joined()
        return "sha256:\(digest)"
    }
}

public enum AgentPendingRequestStatus: String, Codable, Equatable, Sendable {
    /// Persisted strictly before the first `POST` request so crashes never lose the idempotency key.
    case submitting
    /// Server returned a task ID; tracked across restarts until settled or reconciled.
    case accepted
    /// Outcome is ambiguous or billing reconciliation is pending; blocks new task dispatch.
    case reconcileRequired = "reconcile_required"
}

public struct AgentPendingRequest: Codable, Equatable, Sendable {
    public let idempotencyKey: String
    public let requestFingerprint: String
    public let accountID: String?
    public let applicationID: String?
    public let projectID: UUID
    public let projectRevision: String
    public let capability: AgentCapability
    public let createdAt: Date
    public var taskId: String?
    public var eventsURL: String?
    public var status: AgentPendingRequestStatus
    public var lastErrorCode: AgentErrorCode?
    public var updatedAt: Date

    public init(
        idempotencyKey: String,
        requestFingerprint: String,
        accountID: String? = nil,
        applicationID: String? = nil,
        projectID: UUID,
        projectRevision: String,
        capability: AgentCapability,
        createdAt: Date = .now,
        taskId: String? = nil,
        eventsURL: String? = nil,
        status: AgentPendingRequestStatus = .submitting,
        lastErrorCode: AgentErrorCode? = nil,
        updatedAt: Date = .now
    ) {
        self.idempotencyKey = idempotencyKey
        self.requestFingerprint = requestFingerprint
        self.accountID = accountID
        self.applicationID = applicationID
        self.projectID = projectID
        self.projectRevision = projectRevision
        self.capability = capability
        self.createdAt = createdAt
        self.taskId = taskId
        self.eventsURL = eventsURL
        self.status = status
        self.lastErrorCode = lastErrorCode
        self.updatedAt = updatedAt
    }
}

/// Account-scoped persistence for pre-POST idempotency keys and unresolved tasks.
public protocol AgentPendingRequestPersisting: Sendable {
    func load(accountID: String?) throws -> AgentPendingRequest?
    func save(_ request: AgentPendingRequest) throws
    func clear(accountID: String?) throws
}

public struct FileAgentPendingRequestStore: AgentPendingRequestPersisting, Sendable {
    public let fileURL: URL
    private let encoder: JSONEncoder
    private let decoder: JSONDecoder

    public init(fileURL: URL) {
        self.fileURL = fileURL
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .prettyPrinted]
        self.encoder = encoder

        self.decoder = JSONDecoder()
    }

    public func load(accountID: String?) throws -> AgentPendingRequest? {
        let map = try loadMap()
        return map[Self.storageKey(for: accountID)]
    }

    public func save(_ request: AgentPendingRequest) throws {
        var map = try loadMap()
        map[Self.storageKey(for: request.accountID)] = request
        let data = try encoder.encode(map)
        try CoordinatedFiles.write(data, to: fileURL)
    }

    public func clear(accountID: String?) throws {
        var map = try loadMap()
        guard map.removeValue(forKey: Self.storageKey(for: accountID)) != nil else { return }
        if map.isEmpty {
            try CoordinatedFiles.delete(fileURL)
        }
        else {
            let data = try encoder.encode(map)
            try CoordinatedFiles.write(data, to: fileURL)
        }
    }

    private func loadMap() throws -> [String: AgentPendingRequest] {
        do {
            let data = try CoordinatedFiles.read(fileURL)
            return try decoder.decode([String: AgentPendingRequest].self, from: data)
        }
        catch let error as CocoaError where error.code == .fileReadNoSuchFile {
            return [:]
        }
    }

    private static func storageKey(for accountID: String?) -> String {
        guard let trimmed = accountID?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else {
            return "__anonymous__"
        }
        return trimmed
    }
}

public enum AgentDispatchBlockReason: Equatable, Sendable {
    case unauthenticated
    case generationDisabled
    case reconcileRequired(taskId: String?)
    case activeTask(status: AgentTaskStatus)
    case pendingRequestUnreconciled(idempotencyKey: String, status: AgentPendingRequestStatus)
    case serverReservationPending(activeTask: String?, activeReservationCount: Int, reservedMicroPoints: Int)
}

/// Independent dispatch admission checks (M6).
/// Reconcile states, persisted pre-POST intents, and server reservations block new task
/// starts even though `AgentTaskStatus.reconcileRequired.isActive` is `false`.
public enum AgentDispatchAdmission {
    public static func evaluate(
        isSignedIn: Bool,
        isGenerationEnabled: Bool,
        activeTaskStatus: AgentTaskStatus?,
        activeTaskId: String?,
        activeBillingStatus: AgentBillingStatus?,
        pendingRequest: AgentPendingRequest?,
        points: ManagedAgentPointsAccount?
    ) -> AgentDispatchBlockReason? {
        guard isSignedIn else {
            return .unauthenticated
        }
        guard isGenerationEnabled else {
            return .generationDisabled
        }
        if activeTaskStatus == .reconcileRequired || activeBillingStatus == .reconcileRequired {
            return .reconcileRequired(taskId: activeTaskId)
        }
        if let pendingRequest, pendingRequest.status == .reconcileRequired {
            return .reconcileRequired(taskId: pendingRequest.taskId)
        }
        if let activeTaskStatus, activeTaskStatus.isActive {
            return .activeTask(status: activeTaskStatus)
        }
        if let pendingRequest {
            return .pendingRequestUnreconciled(
                idempotencyKey: pendingRequest.idempotencyKey,
                status: pendingRequest.status
            )
        }
        if let points {
            let activeTask = points.activeTask?.isEmpty == false ? points.activeTask : nil
            let reservationCount = points.activeReservationCount ?? 0
            if activeTask != nil || reservationCount > 0 || points.reservedMicroPoints > 0 {
                return .serverReservationPending(
                    activeTask: activeTask,
                    activeReservationCount: reservationCount,
                    reservedMicroPoints: points.reservedMicroPoints
                )
            }
        }
        return nil
    }
}

public enum AgentPendingRequestRecovery {
    /// Returns true only when an unidentified persisted intent matches an exact retry request.
    /// Accepted intents (with a known `taskId`) must be reconciled rather than re-submitted.
    public static func canReuseIdempotencyKey(
        for pending: AgentPendingRequest,
        requestFingerprint: String,
        accountID: String?,
        applicationID: String
    ) -> Bool {
        guard pending.taskId == nil else { return false }
        guard pending.status == .submitting || pending.status == .reconcileRequired else { return false }
        guard pending.accountID == accountID, pending.applicationID == applicationID else { return false }
        return pending.requestFingerprint == requestFingerprint
    }

    /// Returns true only for explicit pre-acceptance rejections (4xx server rejection or pre-POST local validation).
    /// Network drops, timeouts, conflicts, 5xx errors, post-2xx decode failures, `.protocolUnsupported`,
    /// cancellations, and unknown-origin errors stay persisted for reconciliation.
    public static func isDefinitivePreAcceptanceRejection(_ error: Error) -> Bool {
        guard let agentError = error as? AgentError else { return false }
        switch agentError.origin {
        case .responseDecoding, .clientTransport, .unknown:
            return false
        case .serverRejection:
            if let httpStatus = agentError.httpStatus, !(400 ..< 500).contains(httpStatus) {
                return false
            }
        case .localValidation:
            break
        }
        switch agentError.code {
        case .unauthenticated,
             .forbidden,
             .betaAccessRequired,
             .invalidRequest,
             .quotaExceeded,
             .balanceInsufficient,
             .concurrencyLimit,
             .platformBudgetExceeded,
             .capabilityDisabled,
             .contentBlocked:
            return true
        case .protocolUnsupported,
             .cancelled,
             .upstreamError,
             .parseError,
             .conflict,
             .reconcileRequired,
             .internalError:
            return false
        }
    }

    /// Returns true only when the task is terminal, billing is finalized (not reserved or reconciling),
    /// and a fresh non-nil account points payload confirms no active task or reservation remains.
    public static func canClearPendingRequest(
        snapshot: AgentTaskSnapshot,
        points: ManagedAgentPointsAccount?,
        requireExplicitZeroReservations: Bool = true
    ) -> Bool {
        guard let points else { return false }
        if snapshot.status.isActive || snapshot.status == .reconcileRequired {
            return false
        }
        if snapshot.billingStatus == .reconcileRequired || snapshot.billingStatus == .reserved {
            return false
        }
        if snapshot.points.reservedMicroPoints > 0 {
            return false
        }
        if let activeTask = points.activeTask, !activeTask.isEmpty {
            return false
        }
        if points.reservedMicroPoints > 0 {
            return false
        }
        if requireExplicitZeroReservations {
            return points.activeReservationCount == 0
        }
        return (points.activeReservationCount ?? 0) == 0
    }
}
