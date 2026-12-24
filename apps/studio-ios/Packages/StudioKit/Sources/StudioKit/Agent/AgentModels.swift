import CryptoKit
import Foundation

public enum AgentCapability: String, CaseIterable, Codable, Identifiable, Sendable {
    case generateOutline = "generate-outline"
    case generateChapterDraft = "generate-chapter-draft"
    case suggestPlot = "suggest-plot"
    case simulateRoleplay = "simulate-roleplay"
    case checkConsistency = "check-consistency"

    public var id: String { rawValue }

    public var requiresChapterPath: Bool {
        switch self {
        case .generateChapterDraft, .suggestPlot, .checkConsistency: true
        case .generateOutline, .simulateRoleplay: false
        }
    }

    public var supportsStreaming: Bool {
        switch self {
        case .generateOutline, .generateChapterDraft, .simulateRoleplay: true
        case .suggestPlot, .checkConsistency: false
        }
    }
}

public enum AgentProtocolMode: Equatable, Sendable {
    case v1
    case v2(applicationId: String)
}

public enum AgentTaskStatus: String, Codable, Equatable, Sendable {
    case authorizing
    case queued
    case running
    case settling
    case completed
    case cancelled
    case blocked
    case failed
    case reconcileRequired = "reconcile_required"

    public var isActive: Bool {
        switch self {
        case .authorizing, .queued, .running, .settling: true
        case .completed, .cancelled, .blocked, .failed, .reconcileRequired: false
        }
    }
}

public enum AgentBillingStatus: String, Codable, Equatable, Sendable {
    case none
    case reserved
    case settled
    case released
    case reconcileRequired = "reconcile_required"
}

public enum AgentErrorCode: String, Codable, CaseIterable, Equatable, Sendable {
    case unauthenticated
    case forbidden
    case betaAccessRequired = "beta_access_required"
    case invalidRequest = "invalid_request"
    case quotaExceeded = "quota_exceeded"
    case balanceInsufficient = "balance_insufficient"
    case concurrencyLimit = "concurrency_limit"
    case platformBudgetExceeded = "platform_budget_exceeded"
    case capabilityDisabled = "capability_disabled"
    case contentBlocked = "content_blocked"
    case upstreamError = "upstream_error"
    case parseError = "parse_error"
    case cancelled
    case conflict
    case reconcileRequired = "reconcile_required"
    case protocolUnsupported = "protocol_unsupported"
    case internalError = "internal_error"

    public static func fromServerCode(_ rawCode: String, category: String? = nil) -> AgentErrorCode {
        if let exact = AgentErrorCode(rawValue: rawCode.lowercased().replacingOccurrences(of: "-", with: "_")) {
            return exact
        }
        switch rawCode {
        case "AUTH_REQUIRED", "SERVICE_AUTH_REQUIRED":
            return .unauthenticated
        case "ORIGIN_FORBIDDEN", "FORBIDDEN":
            return .forbidden
        case "BETA_ACCESS_REQUIRED":
            return .betaAccessRequired
        case "RATE_LIMITED", "QUOTA_EXCEEDED":
            return .quotaExceeded
        case "POINTS_INSUFFICIENT":
            return .balanceInsufficient
        case "ACTIVE_TASK_EXISTS", "CREATIVE_ACTIVE_RUN_EXISTS":
            return .concurrencyLimit
        case "PLATFORM_DAILY_LIMIT":
            return .platformBudgetExceeded
        case "AI_DISABLED", "CREATIVE_TEAM_DISABLED", "CREATIVE_CAPABILITY_DISABLED":
            return .capabilityDisabled
        case _ where rawCode.hasPrefix("CONTENT_BLOCKED"):
            return .contentBlocked
        case "IDEMPOTENCY_CONFLICT", "INVALID_CURSOR",
             "CREATIVE_IDEMPOTENCY_CONFLICT", "CREATIVE_SOURCE_CONFLICT",
             "CREATIVE_PLAN_SOURCE_CONFLICT", "CREATIVE_SUBMISSION_CONFLICT",
             "CREATIVE_EDIT_SOURCE_CONFLICT", "CREATIVE_MILESTONE_CONFLICT":
            return .conflict
        case "PROTOCOL_UNSUPPORTED":
            return .protocolUnsupported
        case "RECONCILE_REQUIRED":
            return .reconcileRequired
        case "INVALID_CAPABILITY_INPUT", "REQUEST_TOO_LARGE", "IDEMPOTENCY_KEY_REQUIRED",
             "TASK_NOT_FOUND", "ROUTE_NOT_FOUND", "CREATIVE_RUN_NOT_FOUND", "CREATIVE_STORAGE_LIMIT":
            return .invalidRequest
        default:
            break
        }
        switch category {
        case "provider": return .upstreamError
        case "ledger": return .reconcileRequired
        case "product": return .invalidRequest
        default: return .internalError
        }
    }
}

public enum AgentErrorOrigin: String, Codable, Equatable, Sendable {
    case serverRejection = "server_rejection"
    case clientTransport = "client_transport"
    case responseDecoding = "response_decoding"
    case localValidation = "local_validation"
    case unknown
}

public struct AgentError: LocalizedError, Codable, Equatable, Sendable {
    public let code: AgentErrorCode
    public let message: String
    public let retryable: Bool
    public let requestId: String?
    public let origin: AgentErrorOrigin
    public let httpStatus: Int?

    enum CodingKeys: String, CodingKey {
        case code
        case message
        case retryable
        case requestId
        case origin
        case httpStatus
    }

    public init(
        code: AgentErrorCode,
        message: String,
        retryable: Bool = false,
        requestId: String? = nil,
        origin: AgentErrorOrigin = .unknown,
        httpStatus: Int? = nil
    ) {
        self.code = code
        self.message = message
        self.retryable = retryable
        self.requestId = requestId
        self.origin = origin
        self.httpStatus = httpStatus
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        code = try container.decode(AgentErrorCode.self, forKey: .code)
        message = try container.decode(String.self, forKey: .message)
        retryable = try container.decode(Bool.self, forKey: .retryable)
        requestId = try container.decodeIfPresent(String.self, forKey: .requestId)
        origin = try container.decodeIfPresent(AgentErrorOrigin.self, forKey: .origin) ?? .unknown
        httpStatus = try container.decodeIfPresent(Int.self, forKey: .httpStatus)
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(code, forKey: .code)
        try container.encode(message, forKey: .message)
        try container.encode(retryable, forKey: .retryable)
        try container.encodeIfPresent(requestId, forKey: .requestId)
        if origin != .unknown {
            try container.encode(origin, forKey: .origin)
        }
        try container.encodeIfPresent(httpStatus, forKey: .httpStatus)
    }

    public var errorDescription: String? {
        message
    }
}

public struct AgentDiagnostic: Codable, Equatable, Sendable {
    public enum Severity: String, Codable, Equatable, Sendable {
        case info
        case warning
        case error
    }

    public let code: String
    public let message: String
    public let severity: Severity
    public let path: String?

    public init(code: String, message: String, severity: Severity, path: String? = nil) {
        self.code = code
        self.message = message
        self.severity = severity
        self.path = path
    }
}

public enum AgentPatch: Codable, Equatable, Sendable {
    case rawText(path: String, content: String)
    case jsonSet(path: String, key: String, value: ContentValue)
    case frontmatterSet(path: String, key: String, value: ContentValue?)

    public var path: String {
        switch self {
        case .rawText(let path, _), .jsonSet(let path, _, _), .frontmatterSet(let path, _, _):
            path
        }
    }

    public var kindDescription: String {
        switch self {
        case .rawText: "raw-text"
        case .jsonSet(_, let key, _): "json-set:\(key)"
        case .frontmatterSet(_, let key, _): "frontmatter-set:\(key)"
        }
    }

    public var enginePatch: EnginePatchInput.Patch {
        switch self {
        case .rawText(let path, let content):
            EnginePatchInput.Patch.rawText(path: path, content: content)
        case .jsonSet(let path, let key, let value):
            EnginePatchInput.Patch.jsonSet(path: path, key: key, value: value)
        case .frontmatterSet(let path, let key, let value):
            EnginePatchInput.Patch.frontmatterSet(path: path, key: key, value: value)
        }
    }

    enum CodingKeys: String, CodingKey {
        case kind
        case path
        case content
        case key
        case value
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let kind = try container.decode(String.self, forKey: .kind)
        let path = try container.decode(String.self, forKey: .path)
        guard !path.isEmpty else {
            throw DecodingError.dataCorruptedError(forKey: .path, in: container, debugDescription: "Empty patch path")
        }
        switch kind {
        case "raw-text":
            let content = try container.decode(String.self, forKey: .content)
            self = .rawText(path: path, content: content)
        case "json-set":
            let key = try container.decode(String.self, forKey: .key)
            let value = try container.decode(ContentValue.self, forKey: .value)
            self = .jsonSet(path: path, key: key, value: value)
        case "frontmatter-set":
            let key = try container.decode(String.self, forKey: .key)
            let value = try container.decodeIfPresent(ContentValue.self, forKey: .value)
            self = .frontmatterSet(path: path, key: key, value: value)
        default:
            throw DecodingError.dataCorruptedError(forKey: .kind, in: container, debugDescription: "Unsupported patch kind: \(kind)")
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .rawText(let path, let content):
            try container.encode("raw-text", forKey: .kind)
            try container.encode(path, forKey: .path)
            try container.encode(content, forKey: .content)
        case .jsonSet(let path, let key, let value):
            try container.encode("json-set", forKey: .kind)
            try container.encode(path, forKey: .path)
            try container.encode(key, forKey: .key)
            try container.encode(value, forKey: .value)
        case .frontmatterSet(let path, let key, let value):
            try container.encode("frontmatter-set", forKey: .kind)
            try container.encode(path, forKey: .path)
            try container.encode(key, forKey: .key)
            try container.encodeIfPresent(value, forKey: .value)
        }
    }
}

public struct AgentProposal: Codable, Equatable, Sendable {
    public let summary: String
    public let projectRevision: String
    public let patches: [AgentPatch]
    public let diagnostics: [AgentDiagnostic]

    public init(summary: String, projectRevision: String, patches: [AgentPatch], diagnostics: [AgentDiagnostic] = []) {
        self.summary = summary
        self.projectRevision = projectRevision
        self.patches = patches
        self.diagnostics = diagnostics
    }
}

public struct AgentUsageSummary: Codable, Equatable, Sendable {
    public let inputTokens: Int
    public let outputTokens: Int
    public let cachedInputTokens: Int?
    public let reasoningTokens: Int?
    public let totalTokens: Int
    public let providerCostMicroCny: Int
    public let chargedMicroPoints: Int

    public init(
        inputTokens: Int,
        outputTokens: Int,
        cachedInputTokens: Int? = nil,
        reasoningTokens: Int? = nil,
        totalTokens: Int,
        providerCostMicroCny: Int,
        chargedMicroPoints: Int
    ) {
        self.inputTokens = inputTokens
        self.outputTokens = outputTokens
        self.cachedInputTokens = cachedInputTokens
        self.reasoningTokens = reasoningTokens
        self.totalTokens = totalTokens
        self.providerCostMicroCny = providerCostMicroCny
        self.chargedMicroPoints = chargedMicroPoints
    }
}

public struct AgentPointsSummary: Codable, Equatable, Sendable {
    public let reservedMicroPoints: Int
    public let chargedMicroPoints: Int

    public init(reservedMicroPoints: Int, chargedMicroPoints: Int) {
        self.reservedMicroPoints = reservedMicroPoints
        self.chargedMicroPoints = chargedMicroPoints
    }
}

public struct ManagedAgentPointsAccount: Codable, Equatable, Sendable {
    public let availableMicroPoints: Int
    public let reservedMicroPoints: Int
    public let chargedMicroPoints: Int
    public let activeTask: String?
    public let activeReservationCount: Int?

    public init(
        availableMicroPoints: Int,
        reservedMicroPoints: Int,
        chargedMicroPoints: Int,
        activeTask: String? = nil,
        activeReservationCount: Int? = nil
    ) {
        self.availableMicroPoints = availableMicroPoints
        self.reservedMicroPoints = reservedMicroPoints
        self.chargedMicroPoints = chargedMicroPoints
        self.activeTask = activeTask
        self.activeReservationCount = activeReservationCount
    }
}

public struct AgentTaskSnapshot: Codable, Equatable, Sendable, Identifiable {
    public let protocolVersion: Int
    public let applicationId: String?
    public let taskId: String
    public let capability: AgentCapability
    public let status: AgentTaskStatus
    public let billingStatus: AgentBillingStatus
    public let projectId: String
    public let projectRevision: String
    public let streamText: String
    public let streamRevision: Int
    public let reservedMicroPoints: Int
    public let proposal: AgentProposal?
    public let usage: AgentUsageSummary?
    public let points: AgentPointsSummary
    public let error: AgentError?
    public let createdAt: Int64
    public let updatedAt: Int64

    public var id: String { taskId }

    public init(
        protocolVersion: Int = 1,
        applicationId: String? = nil,
        taskId: String,
        capability: AgentCapability,
        status: AgentTaskStatus,
        billingStatus: AgentBillingStatus,
        projectId: String,
        projectRevision: String,
        streamText: String,
        streamRevision: Int,
        reservedMicroPoints: Int,
        proposal: AgentProposal? = nil,
        usage: AgentUsageSummary? = nil,
        points: AgentPointsSummary,
        error: AgentError? = nil,
        createdAt: Int64,
        updatedAt: Int64
    ) {
        self.protocolVersion = protocolVersion
        self.applicationId = applicationId
        self.taskId = taskId
        self.capability = capability
        self.status = status
        self.billingStatus = billingStatus
        self.projectId = projectId
        self.projectRevision = projectRevision
        self.streamText = streamText
        self.streamRevision = streamRevision
        self.reservedMicroPoints = reservedMicroPoints
        self.proposal = proposal
        self.usage = usage
        self.points = points
        self.error = error
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }
}

public struct AgentProjectContext: Codable, Equatable, Sendable {
    public let id: String
    public let revision: String
    public let files: [String: String]

    public init(id: String, revision: String, files: [String: String]) {
        self.id = id
        self.revision = revision
        self.files = files
    }

    public static func computeRevision(for files: [String: String]) -> String {
        var material = ""
        for key in files.keys.sorted() {
            material += key
            material += "\u{0}"
            material += files[key] ?? ""
            material += "\u{0}"
        }
        return SHA256.hash(data: Data(material.utf8))
            .map { String(format: "%02x", $0) }
            .joined()
    }
}

public struct CreateTaskRequest: Codable, Equatable, Sendable {
    public let capability: AgentCapability
    public let protocolVersion: Int
    public let locale: String
    public let input: [String: ContentValue]
    public let project: AgentProjectContext

    public init(
        capability: AgentCapability,
        protocolVersion: Int = 1,
        locale: String,
        input: [String: ContentValue],
        project: AgentProjectContext
    ) {
        self.capability = capability
        self.protocolVersion = protocolVersion
        self.locale = locale
        self.input = input
        self.project = project
    }
}

public struct CreateTaskResponse: Codable, Equatable, Sendable {
    public let taskId: String
    public let status: AgentTaskStatus
    public let reservedMicroPoints: Int
    public let eventsUrl: String

    public init(taskId: String, status: AgentTaskStatus, reservedMicroPoints: Int, eventsUrl: String) {
        self.taskId = taskId
        self.status = status
        self.reservedMicroPoints = reservedMicroPoints
        self.eventsUrl = eventsUrl
    }
}

public enum AgentEvent: Codable, Equatable, Sendable {
    case runStarted(taskId: String)
    /// `offset` is measured in UTF-16 code units (matching JS `String.prototype.length`).
    case textDelta(taskId: String, delta: String, offset: Int)
    case stateSnapshot(task: AgentTaskSnapshot)
    case proposalReady(taskId: String, proposal: AgentProposal)
    case resultText(taskId: String, streamText: String)
    case usageSettled(taskId: String, usage: AgentUsageSummary)
    case runFinished(taskId: String)
    case runFailed(taskId: String, error: AgentError)
    case heartbeat(at: Int64)

    enum CodingKeys: String, CodingKey {
        case type
        case taskId
        case delta
        case offset
        case task
        case proposal
        case streamText
        case usage
        case error
        case at
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let type = try container.decode(String.self, forKey: .type)
        switch type {
        case "run.started":
            self = .runStarted(taskId: try container.decode(String.self, forKey: .taskId))
        case "text.delta":
            self = .textDelta(
                taskId: try container.decode(String.self, forKey: .taskId),
                delta: try container.decode(String.self, forKey: .delta),
                offset: try container.decode(Int.self, forKey: .offset)
            )
        case "state.snapshot":
            self = .stateSnapshot(task: try container.decode(AgentTaskSnapshot.self, forKey: .task))
        case "proposal.ready":
            self = .proposalReady(
                taskId: try container.decode(String.self, forKey: .taskId),
                proposal: try container.decode(AgentProposal.self, forKey: .proposal)
            )
        case "result.text":
            self = .resultText(
                taskId: try container.decode(String.self, forKey: .taskId),
                streamText: try container.decode(String.self, forKey: .streamText)
            )
        case "usage.settled":
            self = .usageSettled(
                taskId: try container.decode(String.self, forKey: .taskId),
                usage: try container.decode(AgentUsageSummary.self, forKey: .usage)
            )
        case "run.finished":
            self = .runFinished(taskId: try container.decode(String.self, forKey: .taskId))
        case "run.failed":
            self = .runFailed(
                taskId: try container.decode(String.self, forKey: .taskId),
                error: try container.decode(AgentError.self, forKey: .error)
            )
        case "heartbeat":
            self = .heartbeat(at: try container.decode(Int64.self, forKey: .at))
        default:
            throw DecodingError.dataCorruptedError(forKey: .type, in: container, debugDescription: "Unknown event type: \(type)")
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .runStarted(let taskId):
            try container.encode("run.started", forKey: .type)
            try container.encode(taskId, forKey: .taskId)
        case .textDelta(let taskId, let delta, let offset):
            try container.encode("text.delta", forKey: .type)
            try container.encode(taskId, forKey: .taskId)
            try container.encode(delta, forKey: .delta)
            try container.encode(offset, forKey: .offset)
        case .stateSnapshot(let task):
            try container.encode("state.snapshot", forKey: .type)
            try container.encode(task, forKey: .task)
        case .proposalReady(let taskId, let proposal):
            try container.encode("proposal.ready", forKey: .type)
            try container.encode(taskId, forKey: .taskId)
            try container.encode(proposal, forKey: .proposal)
        case .resultText(let taskId, let streamText):
            try container.encode("result.text", forKey: .type)
            try container.encode(taskId, forKey: .taskId)
            try container.encode(streamText, forKey: .streamText)
        case .usageSettled(let taskId, let usage):
            try container.encode("usage.settled", forKey: .type)
            try container.encode(taskId, forKey: .taskId)
            try container.encode(usage, forKey: .usage)
        case .runFinished(let taskId):
            try container.encode("run.finished", forKey: .type)
            try container.encode(taskId, forKey: .taskId)
        case .runFailed(let taskId, let error):
            try container.encode("run.failed", forKey: .type)
            try container.encode(taskId, forKey: .taskId)
            try container.encode(error, forKey: .error)
        case .heartbeat(let at):
            try container.encode("heartbeat", forKey: .type)
            try container.encode(at, forKey: .at)
        }
    }
}

public struct AgentEventEnvelope: Codable, Equatable, Sendable {
    public let protocolVersion: Int
    public let id: String
    public let cursor: String
    public let event: AgentEvent
    /// Transport-level SSE `id:` frame header when present (used for `Last-Event-ID` reconnects on v2).
    public let sseEventID: String?

    enum CodingKeys: String, CodingKey {
        case protocolVersion
        case id
        case cursor
        case event
    }

    public init(
        protocolVersion: Int = 1,
        id: String,
        cursor: String,
        event: AgentEvent,
        sseEventID: String? = nil
    ) {
        self.protocolVersion = protocolVersion
        self.id = id
        self.cursor = cursor
        self.event = event
        self.sseEventID = sseEventID
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        protocolVersion = try container.decode(Int.self, forKey: .protocolVersion)
        id = try container.decode(String.self, forKey: .id)
        cursor = try container.decode(String.self, forKey: .cursor)
        event = try container.decode(AgentEvent.self, forKey: .event)
        sseEventID = nil
    }
}

// MARK: - Protocol v2 Projection

public enum AgentV2Projector {
    private struct V2CreateResponse: Decodable {
        let protocolVersion: Int
        let taskId: String
        let status: AgentTaskStatus
        let reservedMicroPoints: Int
        let eventsUrl: String
    }

    private struct V2ErrorPayload: Decodable {
        let code: String
        let category: String?
        let message: String
        let retryable: Bool?
        let requestId: String?

        func projected() -> AgentError {
            AgentError(
                code: AgentErrorCode.fromServerCode(code, category: category),
                message: message,
                retryable: retryable == true,
                requestId: requestId
            )
        }
    }

    private struct V2Context: Decodable {
        struct ProjectRef: Decodable {
            let id: String?
            let revision: String?
        }

        let projectId: String?
        let projectRevision: String?
        let project: ProjectRef?
    }

    private enum V2ResultPayload: Decodable {
        case proposal(AgentProposal)
        case streamText(String)

        private struct DynamicKey: CodingKey {
            let stringValue: String
            var intValue: Int? { nil }

            init?(stringValue: String) {
                self.stringValue = stringValue
            }

            init?(intValue: Int) {
                nil
            }
        }

        init(from decoder: Decoder) throws {
            let keyed = try decoder.container(keyedBy: DynamicKey.self)
            let hasProposalKeys = keyed.allKeys.contains {
                $0.stringValue == "patches"
                    || $0.stringValue == "diagnostics"
                    || $0.stringValue == "summary"
                    || $0.stringValue == "projectRevision"
            }
            if !hasProposalKeys,
               let streamKey = DynamicKey(stringValue: "streamText"),
               keyed.contains(streamKey),
               let text = try? keyed.decode(String.self, forKey: streamKey)
            {
                self = .streamText(text)
                return
            }
            self = .proposal(try AgentProposal(from: decoder))
        }
    }

    private struct V2TaskSnapshot: Decodable {
        let protocolVersion: Int
        let applicationId: String
        let taskId: String
        let capability: AgentCapability
        let status: AgentTaskStatus
        let billingStatus: AgentBillingStatus
        let context: V2Context
        let streamText: String
        let streamRevision: Int
        let reservedMicroPoints: Int
        let chargedMicroPoints: Int
        let result: V2ResultPayload?
        let usage: AgentUsageSummary?
        let error: V2ErrorPayload?
        let createdAt: Int64
        let updatedAt: Int64
    }

    private struct V2EventPayload: Decodable {
        let type: String
        let taskId: String?
        let delta: String?
        let offset: Int?
        let task: V2TaskSnapshot?
        let result: V2ResultPayload?
        let usage: AgentUsageSummary?
        let error: V2ErrorPayload?
        let at: Int64?
    }

    private struct V2EventEnvelope: Decodable {
        let protocolVersion: Int
        let id: String
        let cursor: String
        let event: V2EventPayload
    }

    public static func encodeCreateRequest(_ request: CreateTaskRequest) throws -> Data {
        struct V2Request: Encodable {
            struct Context: Encodable {
                let project: AgentProjectContext
            }

            let protocolVersion = 2
            let capability: AgentCapability
            let input: [String: ContentValue]
            let locale: String
            let context: Context
        }

        return try JSONEncoder().encode(
            V2Request(
                capability: request.capability,
                input: request.input,
                locale: request.locale,
                context: .init(project: request.project)
            )
        )
    }

    public static func projectCreateResponse(from data: Data, applicationId: String) throws -> CreateTaskResponse {
        let raw = try decode(V2CreateResponse.self, from: data)
        guard raw.protocolVersion == 2 else {
            throw AgentError(code: .protocolUnsupported, message: "Unsupported v2 task response", origin: .responseDecoding)
        }
        let encodedApp = applicationId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? applicationId
        let expectedPrefix = "/ai/v2/apps/\(encodedApp)/tasks/"
        guard raw.eventsUrl.hasPrefix(expectedPrefix), raw.eventsUrl.hasSuffix("/events") else {
            throw AgentError(code: .protocolUnsupported, message: "Event URL is outside the application boundary", origin: .responseDecoding)
        }
        return CreateTaskResponse(
            taskId: raw.taskId,
            status: raw.status,
            reservedMicroPoints: raw.reservedMicroPoints,
            eventsUrl: raw.eventsUrl
        )
    }

    public static func projectTaskSnapshot(from data: Data, applicationId: String) throws -> AgentTaskSnapshot {
        let raw = try decode(V2TaskSnapshot.self, from: data)
        return try projectTask(raw, applicationId: applicationId)
    }

    public static func projectEventEnvelope(from data: Data, applicationId: String, sseEventID: String? = nil) throws -> AgentEventEnvelope {
        let raw = try decode(V2EventEnvelope.self, from: data)
        guard raw.protocolVersion == 2 else {
            throw AgentError(code: .protocolUnsupported, message: "Unsupported v2 event envelope", origin: .responseDecoding)
        }

        let payload = raw.event
        let projectedEvent: AgentEvent
        switch payload.type {
        case "run.started":
            guard let taskId = payload.taskId else {
                throw AgentError(code: .protocolUnsupported, message: "Missing taskId on run.started", origin: .responseDecoding)
            }
            projectedEvent = .runStarted(taskId: taskId)
        case "text.delta":
            guard let taskId = payload.taskId, let delta = payload.delta, let offset = payload.offset else {
                throw AgentError(code: .protocolUnsupported, message: "Malformed text.delta", origin: .responseDecoding)
            }
            // Runtime v2 emits the ending UTF-16 offset (`nextOffset`); normalize to the internal starting offset.
            let deltaLength = delta.utf16.count
            guard offset >= deltaLength else {
                throw AgentError(code: .protocolUnsupported, message: "Malformed v2 text.delta offset", origin: .responseDecoding)
            }
            projectedEvent = .textDelta(taskId: taskId, delta: delta, offset: offset - deltaLength)
        case "state.snapshot":
            guard let task = payload.task else {
                throw AgentError(code: .protocolUnsupported, message: "Missing task on state.snapshot", origin: .responseDecoding)
            }
            projectedEvent = .stateSnapshot(task: try projectTask(task, applicationId: applicationId))
        case "result.ready", "proposal.ready":
            guard let taskId = payload.taskId, let result = payload.result else {
                throw AgentError(code: .protocolUnsupported, message: "Malformed result.ready", origin: .responseDecoding)
            }
            switch result {
            case .proposal(let proposal):
                projectedEvent = .proposalReady(taskId: taskId, proposal: proposal)
            case .streamText(let text):
                projectedEvent = .resultText(taskId: taskId, streamText: text)
            }
        case "usage.settled":
            guard let taskId = payload.taskId, let usage = payload.usage else {
                throw AgentError(code: .protocolUnsupported, message: "Malformed usage.settled", origin: .responseDecoding)
            }
            projectedEvent = .usageSettled(taskId: taskId, usage: usage)
        case "run.finished":
            guard let taskId = payload.taskId else {
                throw AgentError(code: .protocolUnsupported, message: "Missing taskId on run.finished", origin: .responseDecoding)
            }
            projectedEvent = .runFinished(taskId: taskId)
        case "run.failed":
            guard let taskId = payload.taskId, let error = payload.error else {
                throw AgentError(code: .protocolUnsupported, message: "Malformed run.failed", origin: .responseDecoding)
            }
            projectedEvent = .runFailed(taskId: taskId, error: error.projected())
        case "heartbeat":
            guard let at = payload.at else {
                throw AgentError(code: .protocolUnsupported, message: "Missing timestamp on heartbeat", origin: .responseDecoding)
            }
            projectedEvent = .heartbeat(at: at)
        default:
            throw AgentError(code: .protocolUnsupported, message: "Unknown v2 event type: \(payload.type)", origin: .responseDecoding)
        }

        let normalizedSSEID = sseEventID?.isEmpty == false ? sseEventID : nil
        return AgentEventEnvelope(
            protocolVersion: 1,
            id: raw.id,
            cursor: raw.cursor,
            event: projectedEvent,
            sseEventID: normalizedSSEID
        )
    }

    private static func projectTask(_ raw: V2TaskSnapshot, applicationId: String) throws -> AgentTaskSnapshot {
        guard raw.protocolVersion == 2 else {
            throw AgentError(code: .protocolUnsupported, message: "Unsupported v2 task snapshot", origin: .responseDecoding)
        }
        guard raw.applicationId == applicationId else {
            throw AgentError(code: .protocolUnsupported, message: "Managed AI application boundary mismatch", origin: .responseDecoding)
        }
        let projectId = raw.context.projectId ?? raw.context.project?.id ?? "project_unavailable"
        let projectRevision = raw.context.projectRevision ?? raw.context.project?.revision ?? "revision_unavailable"
        let proposal: AgentProposal?
        let resolvedStreamText: String
        switch raw.result {
        case .proposal(let decodedProposal):
            proposal = decodedProposal
            resolvedStreamText = raw.streamText
        case .streamText(let text):
            guard raw.capability == .suggestPlot || raw.capability == .simulateRoleplay else {
                throw AgentError(
                    code: .protocolUnsupported,
                    message: "Unexpected non-patch result for capability \(raw.capability.rawValue)",
                    origin: .responseDecoding
                )
            }
            proposal = nil
            resolvedStreamText = text.isEmpty ? raw.streamText : text
        case nil:
            proposal = nil
            resolvedStreamText = raw.streamText
        }
        return AgentTaskSnapshot(
            protocolVersion: 1,
            applicationId: raw.applicationId,
            taskId: raw.taskId,
            capability: raw.capability,
            status: raw.status,
            billingStatus: raw.billingStatus,
            projectId: projectId,
            projectRevision: projectRevision,
            streamText: resolvedStreamText,
            streamRevision: raw.streamRevision,
            reservedMicroPoints: raw.reservedMicroPoints,
            proposal: proposal,
            usage: raw.usage,
            points: AgentPointsSummary(
                reservedMicroPoints: raw.billingStatus == .reserved ? raw.reservedMicroPoints : 0,
                chargedMicroPoints: raw.chargedMicroPoints
            ),
            error: raw.error?.projected(),
            createdAt: raw.createdAt,
            updatedAt: raw.updatedAt
        )
    }

    private static func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        do {
            return try JSONDecoder().decode(type, from: data)
        }
        catch {
            throw AgentError(code: .protocolUnsupported, message: "Managed AI v2 payload failed validation", origin: .responseDecoding)
        }
    }
}

public struct ProposalFilePreview: Equatable, Hashable, Identifiable, Sendable {
    public var id: String { path }
    public let path: String
    public let before: String
    public let after: String
    public let diffLines: [AgentDiffLine]

    public init(path: String, before: String, after: String, diffLines: [AgentDiffLine]) {
        self.path = path
        self.before = before
        self.after = after
        self.diffLines = diffLines
    }
}

public struct ProjectPatchUndoRecord: Equatable, Sendable {
    public let summary: String
    public let changedPaths: [String]
    public let previousContents: [String: String?]
    public let appliedSHA256: [String: String]
    public let appliedAt: Date

    public init(
        summary: String,
        changedPaths: [String],
        previousContents: [String: String?],
        appliedSHA256: [String: String] = [:],
        appliedAt: Date
    ) {
        self.summary = summary
        self.changedPaths = changedPaths
        self.previousContents = previousContents
        self.appliedSHA256 = appliedSHA256
        self.appliedAt = appliedAt
    }
}
