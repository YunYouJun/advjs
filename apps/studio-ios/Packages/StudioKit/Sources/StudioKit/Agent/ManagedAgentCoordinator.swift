import Foundation
import Observation

@MainActor
public protocol AgentAccountContext: AnyObject {
    var isSignedIn: Bool { get }
    var accountID: String? { get }
    var applicationID: String { get }
    var points: ManagedAgentPointsAccount? { get }
    var agentTransport: any AgentTransport { get }
    var onBecameOnline: (() -> Void)? { get set }
    var onAccountChanged: (() -> Void)? { get set }
    @discardableResult
    func refreshPoints() async -> ManagedAgentPointsAccount?
    func markExpired(_ message: String?)
}

/// Account-scoped, reentrancy-safe coordinator for single-task managed AI runs (M3/M6/S3).
@MainActor
@Observable
public final class ManagedAgentCoordinator {
    public struct TaskState: Equatable, Identifiable, Sendable {
        public var id: String { taskId }
        public let taskId: String
        /// `nil` when the server omitted or returned an invalid project ID (`project_unavailable`); adoption stays disabled.
        public var projectID: UUID?
        public let accountID: String?
        public let applicationID: String
        public let capability: AgentCapability
        public var status: AgentTaskStatus
        public var billingStatus: AgentBillingStatus
        public var streamText: String
        public var streamRevision: Int?
        public var cursor: String?
        public var lastEventID: String?
        public var eventsURL: String
        public var reservedMicroPoints: Int
        public var chargedMicroPoints: Int
        public var proposal: AgentProposal?
        public var usage: AgentUsageSummary?
        public var error: AgentError?
        public var isStreaming: Bool
        public var isRecovering: Bool

        public init(
            taskId: String,
            projectID: UUID?,
            accountID: String?,
            applicationID: String,
            capability: AgentCapability,
            status: AgentTaskStatus,
            billingStatus: AgentBillingStatus,
            streamText: String,
            streamRevision: Int? = nil,
            cursor: String? = nil,
            lastEventID: String? = nil,
            eventsURL: String,
            reservedMicroPoints: Int,
            chargedMicroPoints: Int,
            proposal: AgentProposal? = nil,
            usage: AgentUsageSummary? = nil,
            error: AgentError? = nil,
            isStreaming: Bool,
            isRecovering: Bool
        ) {
            self.taskId = taskId
            self.projectID = projectID
            self.accountID = accountID
            self.applicationID = applicationID
            self.capability = capability
            self.status = status
            self.billingStatus = billingStatus
            self.streamText = streamText
            self.streamRevision = streamRevision
            self.cursor = cursor
            self.lastEventID = lastEventID
            self.eventsURL = eventsURL
            self.reservedMicroPoints = reservedMicroPoints
            self.chargedMicroPoints = chargedMicroPoints
            self.proposal = proposal
            self.usage = usage
            self.error = error
            self.isStreaming = isStreaming
            self.isRecovering = isRecovering
        }
    }

    private struct OperationContext: Equatable {
        let accountID: String?
        let applicationID: String
        let sessionGeneration: Int
        let taskGeneration: Int
        let recoveryGeneration: Int
    }

    private let account: any AgentAccountContext
    private let pendingStore: (any AgentPendingRequestPersisting)?
    public private(set) var activeTask: TaskState?
    public private(set) var pendingRequest: AgentPendingRequest?
    public private(set) var taskHistory: [AgentTaskSnapshot] = []
    public private(set) var isCancelling = false
    /// Turning this off blocks new task dispatches only; querying history, recovering, and cancelling remain allowed.
    public var isGenerationEnabled = true

    @ObservationIgnored private var streamJob: Task<Void, Never>?
    @ObservationIgnored private var sessionGeneration = 0
    @ObservationIgnored private var taskGeneration = 0
    @ObservationIgnored private var recoveryGeneration = 0
    @ObservationIgnored private var isSubmitting = false
    @ObservationIgnored private var boundAccountID: String?
    @ObservationIgnored private var boundApplicationID: String

    public init(
        account: any AgentAccountContext,
        directories: StudioDirectories? = nil,
        pendingStore: (any AgentPendingRequestPersisting)? = nil
    ) {
        self.account = account
        self.boundAccountID = account.accountID
        self.boundApplicationID = account.applicationID
        if let pendingStore {
            self.pendingStore = pendingStore
        }
        else if let directories {
            self.pendingStore = FileAgentPendingRequestStore(
                fileURL: directories.support.appending(path: "agent-pending-requests.json")
            )
        }
        else {
            self.pendingStore = nil
        }
        if account.isSignedIn {
            loadPendingRequestForCurrentAccount()
        }
        account.onBecameOnline = { [weak self] in
            Task { @MainActor [weak self] in
                await self?.reconcileActiveTask()
            }
        }
        account.onAccountChanged = { [weak self] in
            self?.handleAccountChanged()
        }
    }

    public var dispatchBlockReason: AgentDispatchBlockReason? {
        guard account.isSignedIn else {
            return .unauthenticated
        }
        let currentAccountID = account.accountID
        let currentAppID = account.applicationID
        let matchesScope = boundAccountID == currentAccountID && boundApplicationID == currentAppID
        let scopedTask = matchesScope && activeTask?.accountID == currentAccountID && activeTask?.applicationID == currentAppID
            ? activeTask
            : nil
        let scopedPending = matchesScope && pendingRequest?.accountID == currentAccountID && pendingRequest?.applicationID == currentAppID
            ? pendingRequest
            : nil
        return AgentDispatchAdmission.evaluate(
            isSignedIn: account.isSignedIn,
            isGenerationEnabled: isGenerationEnabled,
            activeTaskStatus: scopedTask?.status,
            activeTaskId: scopedTask?.taskId,
            activeBillingStatus: scopedTask?.billingStatus,
            pendingRequest: scopedPending,
            points: matchesScope ? account.points : nil
        )
    }

    /// Cancels in-flight work and clears all visible state immediately when the account or app changes (M3).
    public func handleAccountChanged() {
        sessionGeneration += 1
        taskGeneration += 1
        recoveryGeneration += 1
        streamJob?.cancel()
        streamJob = nil
        activeTask = nil
        taskHistory = []
        isCancelling = false
        isSubmitting = false
        boundAccountID = account.accountID
        boundApplicationID = account.applicationID
        if account.isSignedIn {
            loadPendingRequestForCurrentAccount()
        }
        else {
            pendingRequest = nil
        }
    }

    public func restorePendingRequest() async {
        syncAccountScopeIfNeeded()
        guard account.isSignedIn else { return }
        loadPendingRequestForCurrentAccount()
        if activeTask != nil || pendingRequest != nil || account.points?.activeTask != nil {
            await reconcileActiveTask()
        }
    }

    public func startTask(
        projectID: UUID,
        files: [String: String],
        capability: AgentCapability,
        goal: String,
        chapterPath: String?,
        characterIDs: [String] = [],
        locale: Locale = .current
    ) async throws {
        syncAccountScopeIfNeeded()
        guard account.isSignedIn else {
            throw error(for: .unauthenticated)
        }
        guard isGenerationEnabled else {
            throw error(for: .generationDisabled)
        }
        guard !isSubmitting else {
            throw error(for: .activeTask(status: .authorizing))
        }

        loadPendingRequestForCurrentAccount()
        let currentAccountID = account.accountID
        let applicationID = account.applicationID
        let revision = AgentProjectContext.computeRevision(for: files)
        var input: [String: ContentValue] = [:]
        let trimmedGoal = goal.trimmingCharacters(in: .whitespacesAndNewlines)

        switch capability {
        case .generateOutline:
            if !trimmedGoal.isEmpty {
                input["hint"] = .string(trimmedGoal)
                input["premise"] = .string(trimmedGoal)
            }
        case .generateChapterDraft:
            input["chapterPath"] = .string(chapterPath ?? "")
            if !trimmedGoal.isEmpty { input["hint"] = .string(trimmedGoal) }
        case .suggestPlot:
            input["chapterPath"] = .string(chapterPath ?? "")
            if !trimmedGoal.isEmpty { input["hint"] = .string(trimmedGoal) }
        case .simulateRoleplay:
            input["characterIds"] = .array(characterIDs.prefix(3).map(ContentValue.string))
            input["goal"] = .string(trimmedGoal.isEmpty ? "Continue the current scene" : trimmedGoal)
        case .checkConsistency:
            input["chapterPath"] = .string(chapterPath ?? "")
        }

        let request = CreateTaskRequest(
            capability: capability,
            protocolVersion: 1,
            locale: locale.identifier,
            input: input,
            project: AgentProjectContext(id: projectID.uuidString, revision: revision, files: files)
        )
        let fingerprint = try AgentRequestFingerprint.compute(
            for: request,
            applicationID: applicationID,
            accountID: currentAccountID
        )

        let idempotencyKey: String
        let createdAt: Date
        if let existingPending = pendingRequest {
            guard AgentPendingRequestRecovery.canReuseIdempotencyKey(
                for: existingPending,
                requestFingerprint: fingerprint,
                accountID: currentAccountID,
                applicationID: applicationID
            ) else {
                let reason: AgentDispatchBlockReason = existingPending.status == .reconcileRequired
                    ? .reconcileRequired(taskId: existingPending.taskId)
                    : .pendingRequestUnreconciled(idempotencyKey: existingPending.idempotencyKey, status: existingPending.status)
                throw error(for: reason)
            }
            if let current = activeTask, current.accountID == currentAccountID, current.applicationID == applicationID {
                if current.status.isActive {
                    throw error(for: .activeTask(status: current.status))
                }
                if current.status == .reconcileRequired || current.billingStatus == .reconcileRequired {
                    throw error(for: .reconcileRequired(taskId: current.taskId))
                }
            }
            idempotencyKey = existingPending.idempotencyKey
            createdAt = existingPending.createdAt
        }
        else {
            if let reason = dispatchBlockReason {
                throw error(for: reason)
            }
            idempotencyKey = UUID().uuidString
            createdAt = .now
        }

        let now = Date.now
        var pending = AgentPendingRequest(
            idempotencyKey: idempotencyKey,
            requestFingerprint: fingerprint,
            accountID: currentAccountID,
            applicationID: applicationID,
            projectID: projectID,
            projectRevision: revision,
            capability: capability,
            createdAt: createdAt,
            status: .submitting,
            updatedAt: now
        )
        // Persist idempotency key and fingerprint strictly BEFORE the first POST (M6).
        try pendingStore?.save(pending)
        pendingRequest = pending

        let mySessionGen = sessionGeneration
        isSubmitting = true
        defer {
            if mySessionGen == sessionGeneration {
                isSubmitting = false
            }
        }

        let transport = account.agentTransport
        let created: CreateTaskResponse
        do {
            created = try await transport.createTask(request, idempotencyKey: idempotencyKey)
        }
        catch {
            if AgentPendingRequestRecovery.isDefinitivePreAcceptanceRejection(error) {
                clearStoredPendingIfMatching(accountID: currentAccountID, idempotencyKey: idempotencyKey)
                if mySessionGen == sessionGeneration,
                   account.accountID == currentAccountID,
                   account.applicationID == applicationID,
                   pendingRequest?.idempotencyKey == idempotencyKey
                {
                    pendingRequest = nil
                }
                if (error as? AgentError)?.code == .concurrencyLimit,
                   mySessionGen == sessionGeneration,
                   account.accountID == currentAccountID
                {
                    await account.refreshPoints()
                }
            }
            else {
                pending.status = .reconcileRequired
                pending.lastErrorCode = (error as? AgentError)?.code
                pending.updatedAt = .now
                saveStoredPendingIfMatching(pending)
                if mySessionGen == sessionGeneration,
                   account.accountID == currentAccountID,
                   account.applicationID == applicationID,
                   pendingRequest?.idempotencyKey == idempotencyKey
                {
                    pendingRequest = pending
                }
            }
            throw error
        }

        pending.taskId = created.taskId
        pending.eventsURL = created.eventsUrl
        pending.status = .accepted
        pending.lastErrorCode = nil
        pending.updatedAt = .now
        saveStoredPendingIfMatching(pending)

        guard !Task.isCancelled,
              mySessionGen == sessionGeneration,
              account.accountID == currentAccountID,
              account.applicationID == applicationID
        else {
            return
        }

        pendingRequest = pending
        taskGeneration += 1
        recoveryGeneration += 1
        let myTaskGen = taskGeneration
        let myRecoveryGen = recoveryGeneration
        streamJob?.cancel()
        streamJob = nil

        activeTask = TaskState(
            taskId: created.taskId,
            projectID: projectID,
            accountID: currentAccountID,
            applicationID: applicationID,
            capability: capability,
            status: created.status,
            billingStatus: .reserved,
            streamText: "",
            streamRevision: nil,
            cursor: nil,
            lastEventID: nil,
            eventsURL: created.eventsUrl,
            reservedMicroPoints: created.reservedMicroPoints,
            chargedMicroPoints: 0,
            proposal: nil,
            usage: nil,
            error: nil,
            isStreaming: true,
            isRecovering: false
        )

        let streamContext = OperationContext(
            accountID: currentAccountID,
            applicationID: applicationID,
            sessionGeneration: mySessionGen,
            taskGeneration: myTaskGen,
            recoveryGeneration: myRecoveryGen
        )
        _ = await account.refreshPoints()
        guard !Task.isCancelled,
              isTaskContextCurrent(streamContext),
              activeTask?.taskId == created.taskId
        else {
            return
        }
        attachStream(for: created.taskId, eventsURL: created.eventsUrl, cursor: nil, lastEventID: nil, context: streamContext)
    }

    /// Queries a historical or active task snapshot even when new generation is disabled.
    @discardableResult
    public func fetchTask(taskId: String) async throws -> AgentTaskSnapshot {
        syncAccountScopeIfNeeded()
        guard account.isSignedIn else {
            throw error(for: .unauthenticated)
        }
        let context = currentContext()
        let snapshot = try await account.agentTransport.getTask(taskId: taskId)
        guard isSessionContextCurrent(context),
              isSnapshotAllowed(snapshot, expectedTaskId: taskId, context: context)
        else {
            throw AgentError(code: .conflict, message: "Task snapshot did not match the current account session.", origin: .localValidation)
        }
        recordHistory(snapshot, context: context)
        if isTaskContextCurrent(context), activeTask?.taskId == taskId {
            _ = applySnapshot(snapshot, expectedTaskId: taskId, context: context)
            let freshPoints = await account.refreshPoints()
            guard isTaskContextCurrent(context), activeTask?.taskId == taskId else {
                return snapshot
            }
            syncPendingState(with: snapshot, freshPoints: freshPoints, context: context)
        }
        return snapshot
    }

    public func reconcileActiveTask() async {
        syncAccountScopeIfNeeded()
        guard account.isSignedIn else { return }
        loadPendingRequestForCurrentAccount()
        let context = makeRecoveryContext()

        // 1. An active task for the current account/app keeps streaming or recovers directly.
        if var current = activeTask,
           current.accountID == context.accountID,
           current.applicationID == context.applicationID,
           current.status.isActive
        {
            if current.isStreaming, !current.isRecovering, streamJob != nil {
                return
            }
            current.isRecovering = true
            activeTask = current
            await recoverSnapshot(taskId: current.taskId, eventsURL: current.eventsURL, context: context)
            return
        }

        // 2. Unresolved pending requests ALWAYS take precedence over an older terminal task (#2).
        if let pending = pendingRequest,
           pending.accountID == context.accountID,
           pending.applicationID == context.applicationID
        {
            if let taskId = pending.taskId, !taskId.isEmpty {
                await recoverSnapshot(
                    taskId: taskId,
                    eventsURL: pending.eventsURL ?? defaultEventsURL(for: taskId, applicationID: context.applicationID),
                    context: context,
                    expectedPendingKey: pending.idempotencyKey,
                    expectedCapability: pending.capability,
                    expectedProjectID: pending.projectID
                )
                return
            }
            // App terminated before receiving the initial POST response.
            // A zero reservation balance alone never proves the original request did not execute (#1).
            let freshPoints = await account.refreshPoints()
            guard !Task.isCancelled, isRecoveryContextCurrent(context) else { return }
            if let serverTaskId = freshPoints?.activeTask, !serverTaskId.isEmpty {
                await tryBindUnidentifiedPending(
                    pending: pending,
                    candidateTaskId: serverTaskId,
                    freshPoints: freshPoints,
                    context: context
                )
            }
            else {
                markPendingReconcileRequiredIfChanged(pending, errorCode: .reconcileRequired, context: context)
            }
            return
        }

        // 3. No pending request conflicts: reconcile existing terminal/non-active task if present.
        if var current = activeTask,
           current.accountID == context.accountID,
           current.applicationID == context.applicationID
        {
            if current.isStreaming, !current.isRecovering, streamJob != nil {
                return
            }
            current.isRecovering = true
            activeTask = current
            await recoverSnapshot(taskId: current.taskId, eventsURL: current.eventsURL, context: context)
            return
        }

        // 4. Discover an active server task when no local state exists.
        let freshPoints = await account.refreshPoints()
        guard !Task.isCancelled, isRecoveryContextCurrent(context) else { return }
        if let serverTaskId = freshPoints?.activeTask, !serverTaskId.isEmpty {
            await recoverSnapshot(
                taskId: serverTaskId,
                eventsURL: defaultEventsURL(for: serverTaskId, applicationID: context.applicationID),
                context: context
            )
        }
    }

    public func cancelActiveTask() async {
        syncAccountScopeIfNeeded()
        guard let current = activeTask else { return }
        await cancelTask(taskId: current.taskId)
    }

    /// Cancels an active task even when new generation is disabled.
    public func cancelTask(taskId: String) async {
        syncAccountScopeIfNeeded()
        guard account.isSignedIn else { return }
        guard !isCancelling else { return }
        isCancelling = true

        // Immediately invalidate any in-flight stream or recovery so late snapshots cannot overwrite cancel (#7).
        taskGeneration += 1
        recoveryGeneration += 1
        let context = currentContext()
        streamJob?.cancel()
        streamJob = nil
        if activeTask?.taskId == taskId {
            activeTask?.isStreaming = false
            activeTask?.isRecovering = false
        }
        defer {
            if isSessionContextCurrent(context) {
                isCancelling = false
            }
        }

        do {
            let snapshot = try await account.agentTransport.cancelTask(taskId: taskId)
            guard !Task.isCancelled,
                  isTaskContextCurrent(context),
                  isSnapshotAllowed(snapshot, expectedTaskId: taskId, context: context)
            else {
                return
            }
            recordHistory(snapshot, context: context)
            if activeTask?.taskId == taskId {
                _ = applySnapshot(snapshot, expectedTaskId: taskId, context: context)
                activeTask?.isStreaming = false
                activeTask?.isRecovering = false
            }
            let freshPoints = await account.refreshPoints()
            guard !Task.isCancelled, isTaskContextCurrent(context) else { return }
            syncPendingState(with: snapshot, freshPoints: freshPoints, context: context)
        }
        catch let agentError as AgentError {
            guard isTaskContextCurrent(context) else { return }
            if activeTask?.taskId == taskId {
                activeTask?.error = agentError
            }
            if agentError.code == .unauthenticated {
                account.markExpired(agentError.message)
            }
        }
        catch {
            guard isTaskContextCurrent(context) else { return }
            if activeTask?.taskId == taskId {
                activeTask?.error = AgentError(code: .upstreamError, message: error.localizedDescription, retryable: true, origin: .clientTransport)
            }
        }
    }

    /// Clears a persisted unreconciled marker only after authoritative `getTask()` confirms terminal + finalized
    /// billing for the known `taskId` AND fresh non-nil points confirm `activeReservationCount == 0` (#4).
    public func dismissUnreconciledPendingRequest() async throws {
        syncAccountScopeIfNeeded()
        guard account.isSignedIn else {
            throw error(for: .unauthenticated)
        }
        loadPendingRequestForCurrentAccount()
        guard let pending = pendingRequest else { return }
        let originalKey = pending.idempotencyKey
        guard let taskId = pending.taskId, !taskId.isEmpty else {
            throw error(for: .reconcileRequired(taskId: nil))
        }
        let context = currentContext()

        if let current = activeTask, current.taskId == taskId {
            if current.status.isActive {
                throw error(for: .activeTask(status: current.status))
            }
            if current.status == .reconcileRequired || current.billingStatus == .reconcileRequired {
                throw error(for: .reconcileRequired(taskId: taskId))
            }
        }

        let transport = account.agentTransport
        let snapshot = try await transport.getTask(taskId: taskId)
        guard isSessionContextCurrent(context),
              pendingRequest?.idempotencyKey == originalKey,
              pendingRequest?.taskId == taskId
        else {
            throw error(for: .reconcileRequired(taskId: taskId))
        }
        guard isSnapshotAllowed(snapshot, expectedTaskId: taskId, context: context),
              snapshot.capability == pending.capability,
              snapshot.projectId == pending.projectID.uuidString
        else {
            throw error(for: .reconcileRequired(taskId: taskId))
        }
        recordHistory(snapshot, context: context)
        if activeTask?.taskId == taskId {
            _ = applySnapshot(snapshot, expectedTaskId: taskId, context: context)
        }

        let freshPoints = try await transport.getPoints()
        guard isSessionContextCurrent(context),
              pendingRequest?.idempotencyKey == originalKey,
              pendingRequest?.taskId == taskId
        else {
            throw error(for: .reconcileRequired(taskId: taskId))
        }

        let activeTaskID = freshPoints.activeTask?.isEmpty == false ? freshPoints.activeTask : nil
        if activeTaskID != nil || (freshPoints.activeReservationCount ?? 0) > 0 || freshPoints.reservedMicroPoints > 0 {
            throw error(for: .serverReservationPending(
                activeTask: activeTaskID,
                activeReservationCount: freshPoints.activeReservationCount ?? 0,
                reservedMicroPoints: freshPoints.reservedMicroPoints
            ))
        }
        guard AgentPendingRequestRecovery.canClearPendingRequest(
            snapshot: snapshot,
            points: freshPoints,
            requireExplicitZeroReservations: true
        ) else {
            throw error(for: .reconcileRequired(taskId: taskId))
        }
        guard let stored = try pendingStore?.load(accountID: pending.accountID),
              stored.idempotencyKey == originalKey,
              stored.applicationID == context.applicationID
        else {
            if pendingStore == nil {
                pendingRequest = nil
            }
            return
        }
        try pendingStore?.clear(accountID: pending.accountID)
        pendingRequest = nil
    }

    public func clearFinishedTask() {
        syncAccountScopeIfNeeded()
        guard let current = activeTask else { return }
        guard !current.status.isActive,
              current.status != .reconcileRequired,
              current.billingStatus != .reconcileRequired
        else {
            return
        }
        if let pending = pendingRequest, pending.taskId == current.taskId, pending.status == .reconcileRequired {
            return
        }
        taskGeneration += 1
        recoveryGeneration += 1
        streamJob?.cancel()
        streamJob = nil
        activeTask = nil
    }

    // MARK: - Scope and context helpers

    private func syncAccountScopeIfNeeded() {
        let currentAccountID = account.accountID
        let currentAppID = account.applicationID
        if boundAccountID != currentAccountID
            || boundApplicationID != currentAppID
            || (!account.isSignedIn && (activeTask != nil || !taskHistory.isEmpty || pendingRequest != nil))
        {
            handleAccountChanged()
        }
    }

    private func currentContext() -> OperationContext {
        OperationContext(
            accountID: account.accountID,
            applicationID: account.applicationID,
            sessionGeneration: sessionGeneration,
            taskGeneration: taskGeneration,
            recoveryGeneration: recoveryGeneration
        )
    }

    private func makeRecoveryContext() -> OperationContext {
        recoveryGeneration += 1
        return currentContext()
    }

    private func isSessionContextCurrent(_ context: OperationContext) -> Bool {
        context.sessionGeneration == sessionGeneration
            && account.isSignedIn
            && account.accountID == context.accountID
            && account.applicationID == context.applicationID
    }

    private func isTaskContextCurrent(_ context: OperationContext) -> Bool {
        isSessionContextCurrent(context) && context.taskGeneration == taskGeneration
    }

    private func isRecoveryContextCurrent(_ context: OperationContext) -> Bool {
        isTaskContextCurrent(context) && context.recoveryGeneration == recoveryGeneration
    }

    private func loadPendingRequestForCurrentAccount() {
        guard account.isSignedIn else {
            pendingRequest = nil
            return
        }
        let accountID = account.accountID
        let appID = account.applicationID
        if let loaded = try? pendingStore?.load(accountID: accountID),
           loaded.accountID == accountID,
           loaded.applicationID == appID
        {
            pendingRequest = loaded
        }
        else {
            pendingRequest = nil
        }
    }

    private func saveStoredPendingIfMatching(_ request: AgentPendingRequest) {
        guard let pendingStore else { return }
        if let existing = try? pendingStore.load(accountID: request.accountID),
           existing.idempotencyKey != request.idempotencyKey
        {
            return
        }
        try? pendingStore.save(request)
    }

    private func clearStoredPendingIfMatching(accountID: String?, idempotencyKey: String) {
        guard let pendingStore else { return }
        if let existing = try? pendingStore.load(accountID: accountID),
           existing.idempotencyKey == idempotencyKey
        {
            try? pendingStore.clear(accountID: accountID)
        }
    }

    private func markPendingReconcileRequiredIfChanged(
        _ pending: AgentPendingRequest,
        errorCode: AgentErrorCode,
        context: OperationContext
    ) {
        guard isSessionContextCurrent(context),
              pendingRequest?.idempotencyKey == pending.idempotencyKey
        else {
            return
        }
        if pending.status == .reconcileRequired && pending.lastErrorCode == errorCode {
            return
        }
        var unresolved = pending
        unresolved.status = .reconcileRequired
        unresolved.lastErrorCode = errorCode
        unresolved.updatedAt = .now
        saveStoredPendingIfMatching(unresolved)
        pendingRequest = unresolved
    }

    private func tryBindUnidentifiedPending(
        pending: AgentPendingRequest,
        candidateTaskId: String,
        freshPoints: ManagedAgentPointsAccount?,
        context: OperationContext
    ) async {
        do {
            let snapshot = try await account.agentTransport.getTask(taskId: candidateTaskId)
            guard !Task.isCancelled,
                  isRecoveryContextCurrent(context),
                  pendingRequest?.idempotencyKey == pending.idempotencyKey,
                  pendingRequest?.taskId == nil
            else {
                return
            }
            // Only bind an account-level active task if app, capability, exact project UUID, and active status all match (#6).
            guard isSnapshotAllowed(snapshot, expectedTaskId: candidateTaskId, context: context),
                  snapshot.capability == pending.capability,
                  snapshot.projectId == pending.projectID.uuidString,
                  snapshot.status.isActive
            else {
                markPendingReconcileRequiredIfChanged(pending, errorCode: .reconcileRequired, context: context)
                return
            }
            var bound = pending
            bound.taskId = snapshot.taskId
            bound.eventsURL = defaultEventsURL(for: snapshot.taskId, applicationID: context.applicationID)
            bound.status = .accepted
            bound.lastErrorCode = nil
            bound.updatedAt = .now
            saveStoredPendingIfMatching(bound)
            pendingRequest = bound

            recordHistory(snapshot, context: context)
            if activeTask?.taskId != snapshot.taskId {
                activeTask = makeTaskState(
                    from: snapshot,
                    eventsURL: bound.eventsURL ?? defaultEventsURL(for: snapshot.taskId, applicationID: context.applicationID),
                    accountID: context.accountID,
                    applicationID: context.applicationID
                )
            }
            else {
                _ = applySnapshot(snapshot, expectedTaskId: snapshot.taskId, context: context)
            }
            syncPendingState(with: snapshot, freshPoints: freshPoints, context: context)
            attachStream(
                for: snapshot.taskId,
                eventsURL: activeTask?.eventsURL ?? defaultEventsURL(for: snapshot.taskId, applicationID: context.applicationID),
                cursor: activeTask?.cursor,
                lastEventID: activeTask?.lastEventID,
                context: context
            )
        }
        catch {
            guard !Task.isCancelled, isRecoveryContextCurrent(context) else { return }
            markPendingReconcileRequiredIfChanged(pending, errorCode: .reconcileRequired, context: context)
        }
    }

    private func defaultEventsURL(for taskId: String, applicationID: String) -> String {
        let encodedApp = applicationID.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? applicationID
        let encodedTask = taskId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? taskId
        return "/ai/v2/apps/\(encodedApp)/tasks/\(encodedTask)/events"
    }

    private func isSnapshotAllowed(
        _ snapshot: AgentTaskSnapshot,
        expectedTaskId: String,
        context: OperationContext,
        expectedCapability: AgentCapability? = nil,
        expectedProjectID: UUID? = nil
    ) -> Bool {
        guard snapshot.taskId == expectedTaskId else { return false }
        if let snapshotApp = snapshot.applicationId, snapshotApp != context.applicationID {
            return false
        }
        if let expectedCapability, snapshot.capability != expectedCapability {
            return false
        }
        if let expectedProjectID,
           snapshot.projectId != "project_unavailable",
           UUID(uuidString: snapshot.projectId) != expectedProjectID
        {
            return false
        }
        return true
    }

    private func eventTaskID(_ event: AgentEvent) -> String? {
        switch event {
        case .runStarted(let taskId),
             .textDelta(let taskId, _, _),
             .proposalReady(let taskId, _),
             .resultText(let taskId, _),
             .usageSettled(let taskId, _),
             .runFinished(let taskId),
             .runFailed(let taskId, _):
            return taskId
        case .stateSnapshot(let task):
            return task.taskId
        case .heartbeat:
            return nil
        }
    }

    private func error(for reason: AgentDispatchBlockReason) -> AgentError {
        switch reason {
        case .unauthenticated:
            return AgentError(code: .unauthenticated, message: String(localized: "Sign in to use managed AI."), origin: .localValidation)
        case .generationDisabled:
            return AgentError(
                code: .capabilityDisabled,
                message: String(localized: "AI generation is currently disabled. You can still view, recover, or cancel existing tasks."),
                origin: .localValidation
            )
        case .reconcileRequired:
            return AgentError(
                code: .reconcileRequired,
                message: String(localized: "Billing reconciliation is required before starting a new AI task."),
                origin: .localValidation
            )
        case .activeTask:
            return AgentError(
                code: .concurrencyLimit,
                message: String(localized: "Wait for the current AI task to finish or cancel it first."),
                origin: .localValidation
            )
        case .pendingRequestUnreconciled:
            return AgentError(
                code: .reconcileRequired,
                message: String(localized: "The previous AI request has an unconfirmed status. Check its status before starting a new task."),
                origin: .localValidation
            )
        case .serverReservationPending:
            return AgentError(
                code: .concurrencyLimit,
                message: String(localized: "Your account still has an unsettled AI point reservation. Wait for it to clear before starting a new task."),
                origin: .localValidation
            )
        }
    }

    private func recordHistory(_ snapshot: AgentTaskSnapshot, context: OperationContext) {
        guard isSessionContextCurrent(context) else { return }
        if let snapshotApp = snapshot.applicationId, snapshotApp != context.applicationID {
            return
        }
        taskHistory.removeAll { $0.taskId == snapshot.taskId }
        taskHistory.insert(snapshot, at: 0)
        if taskHistory.count > 50 {
            taskHistory.removeLast(taskHistory.count - 50)
        }
    }

    private func syncPendingState(
        with snapshot: AgentTaskSnapshot,
        freshPoints: ManagedAgentPointsAccount?,
        context: OperationContext
    ) {
        guard isSessionContextCurrent(context) else { return }
        guard var pending = pendingRequest,
              pending.accountID == context.accountID,
              pending.applicationID == context.applicationID
        else {
            return
        }
        // Strictly match by known taskId; NEVER bind or clear an unidentified pending request (#2).
        guard let existingTaskId = pending.taskId, existingTaskId == snapshot.taskId else {
            return
        }
        if let snapshotApp = snapshot.applicationId, snapshotApp != context.applicationID {
            return
        }
        guard snapshot.capability == pending.capability else { return }
        if snapshot.projectId != "project_unavailable",
           UUID(uuidString: snapshot.projectId) != pending.projectID
        {
            return
        }

        if snapshot.status == .reconcileRequired || snapshot.billingStatus == .reconcileRequired {
            let nextErrorCode = snapshot.error?.code ?? .reconcileRequired
            if pending.status != .reconcileRequired || pending.lastErrorCode != nextErrorCode {
                pending.status = .reconcileRequired
                pending.lastErrorCode = nextErrorCode
                pending.updatedAt = .now
                saveStoredPendingIfMatching(pending)
                pendingRequest = pending
            }
            return
        }

        let trustedProjectMatch = snapshot.projectId == pending.projectID.uuidString
        if trustedProjectMatch,
           AgentPendingRequestRecovery.canClearPendingRequest(
               snapshot: snapshot,
               points: freshPoints,
               requireExplicitZeroReservations: false
           )
        {
            clearStoredPendingIfMatching(accountID: pending.accountID, idempotencyKey: pending.idempotencyKey)
            pendingRequest = nil
            return
        }

        // Avoid redundant synchronous disk writes when pending status did not change (#19).
        if (snapshot.status.isActive || snapshot.billingStatus == .reserved) && pending.status != .accepted {
            pending.status = .accepted
            pending.lastErrorCode = nil
            pending.updatedAt = .now
            saveStoredPendingIfMatching(pending)
            pendingRequest = pending
        }
    }

    private func recoverSnapshot(
        taskId: String,
        eventsURL: String,
        context: OperationContext,
        expectedPendingKey: String? = nil,
        expectedCapability: AgentCapability? = nil,
        expectedProjectID: UUID? = nil
    ) async {
        do {
            let snapshot = try await account.agentTransport.getTask(taskId: taskId)
            guard !Task.isCancelled, isRecoveryContextCurrent(context) else { return }
            if let expectedPendingKey, pendingRequest?.idempotencyKey != expectedPendingKey {
                return
            }
            guard isSnapshotAllowed(
                snapshot,
                expectedTaskId: taskId,
                context: context,
                expectedCapability: expectedCapability,
                expectedProjectID: expectedProjectID
            ) else {
                activeTask?.isRecovering = false
                activeTask?.isStreaming = false
                activeTask?.error = AgentError(
                    code: .conflict,
                    message: "Recovered task identity did not match the pending request.",
                    origin: .responseDecoding
                )
                return
            }
            recordHistory(snapshot, context: context)
            if activeTask?.taskId != snapshot.taskId {
                activeTask = makeTaskState(
                    from: snapshot,
                    eventsURL: eventsURL,
                    accountID: context.accountID,
                    applicationID: context.applicationID
                )
            }
            else {
                _ = applySnapshot(snapshot, expectedTaskId: taskId, context: context)
            }
            let freshPoints = await account.refreshPoints()
            guard !Task.isCancelled, isRecoveryContextCurrent(context) else { return }
            if let expectedPendingKey, pendingRequest?.idempotencyKey != expectedPendingKey {
                return
            }
            syncPendingState(with: snapshot, freshPoints: freshPoints, context: context)
            if snapshot.status.isActive {
                attachStream(
                    for: snapshot.taskId,
                    eventsURL: activeTask?.eventsURL ?? eventsURL,
                    cursor: activeTask?.cursor,
                    lastEventID: activeTask?.lastEventID,
                    context: context
                )
            }
            else {
                activeTask?.isRecovering = false
                activeTask?.isStreaming = false
            }
        }
        catch let agentError as AgentError {
            guard !Task.isCancelled, isRecoveryContextCurrent(context) else { return }
            activeTask?.isRecovering = false
            activeTask?.isStreaming = false
            activeTask?.error = agentError
            if agentError.code == .unauthenticated {
                account.markExpired(agentError.message)
            }
        }
        catch {
            guard !Task.isCancelled, isRecoveryContextCurrent(context) else { return }
            activeTask?.isRecovering = false
            activeTask?.isStreaming = false
            activeTask?.error = AgentError(code: .upstreamError, message: error.localizedDescription, retryable: true, origin: .clientTransport)
        }
    }

    private func makeTaskState(
        from snapshot: AgentTaskSnapshot,
        eventsURL: String,
        accountID: String?,
        applicationID: String
    ) -> TaskState {
        // Never manufacture a trusted project UUID from a fallback when the server reports unavailable (#6).
        let trustedProjectID = snapshot.projectId == "project_unavailable"
            ? nil
            : UUID(uuidString: snapshot.projectId)
        return TaskState(
            taskId: snapshot.taskId,
            projectID: trustedProjectID,
            accountID: accountID,
            applicationID: applicationID,
            capability: snapshot.capability,
            status: snapshot.status,
            billingStatus: snapshot.billingStatus,
            streamText: snapshot.streamText,
            streamRevision: snapshot.streamRevision,
            cursor: nil,
            lastEventID: nil,
            eventsURL: eventsURL,
            reservedMicroPoints: snapshot.points.reservedMicroPoints,
            chargedMicroPoints: snapshot.points.chargedMicroPoints,
            proposal: snapshot.proposal,
            usage: snapshot.usage,
            error: snapshot.error,
            isStreaming: false,
            isRecovering: false
        )
    }

    // MARK: - Private SSE loop with automatic reconnect

    private func attachStream(
        for taskId: String,
        eventsURL: String,
        cursor: String?,
        lastEventID: String?,
        context: OperationContext
    ) {
        streamJob?.cancel()
        let transport = account.agentTransport
        streamJob = Task { @MainActor [weak self] in
            var currentCursor = cursor
            var currentEventID = lastEventID
            var retries = 0

            while let self,
                  !Task.isCancelled,
                  self.isTaskContextCurrent(context),
                  self.activeTask?.taskId == taskId
            {
                self.activeTask?.isStreaming = true
                self.activeTask?.error = nil
                do {
                    let stream = transport.streamEvents(
                        eventsURL: eventsURL,
                        cursor: currentCursor,
                        lastEventID: currentEventID
                    )
                    for try await envelope in stream {
                        guard !Task.isCancelled,
                              self.isTaskContextCurrent(context),
                              self.activeTask?.taskId == taskId
                        else {
                            return
                        }
                        if let eventTask = self.eventTaskID(envelope.event), eventTask != taskId {
                            continue
                        }
                        self.activeTask?.isRecovering = false
                        // Use SSE `id:` frame header when present, otherwise envelope cursor; never JSON `envelope.id` (#9).
                        let nextEventID = envelope.sseEventID ?? envelope.cursor
                        let outcome = self.applyEvent(envelope.event, expectedTaskId: taskId, context: context)
                        switch outcome {
                        case .applied:
                            currentCursor = envelope.cursor
                            currentEventID = nextEventID
                            self.activeTask?.cursor = envelope.cursor
                            self.activeTask?.lastEventID = nextEventID
                            if case .stateSnapshot(let snap) = envelope.event {
                                self.syncPendingState(with: snap, freshPoints: self.account.points, context: context)
                            }
                        case .ignored:
                            continue
                        case .needsSnapshotRecovery:
                            self.activeTask?.isRecovering = true
                            let snapshot = try await transport.getTask(taskId: taskId)
                            guard !Task.isCancelled,
                                  self.isTaskContextCurrent(context),
                                  self.activeTask?.taskId == taskId
                            else {
                                return
                            }
                            guard self.isSnapshotAllowed(
                                snapshot,
                                expectedTaskId: taskId,
                                context: context,
                                expectedCapability: self.activeTask?.capability
                            ) else {
                                self.activeTask?.isRecovering = false
                                throw AgentError(code: .conflict, message: "Snapshot recovery identity mismatch.", origin: .responseDecoding)
                            }
                            self.recordHistory(snapshot, context: context)
                            let applied = self.applySnapshot(snapshot, expectedTaskId: taskId, context: context)
                            if applied {
                                currentCursor = envelope.cursor
                                currentEventID = nextEventID
                                self.activeTask?.cursor = envelope.cursor
                                self.activeTask?.lastEventID = nextEventID
                            }
                            let freshPoints = await self.account.refreshPoints()
                            guard !Task.isCancelled,
                                  self.isTaskContextCurrent(context),
                                  self.activeTask?.taskId == taskId
                            else {
                                return
                            }
                            self.syncPendingState(with: snapshot, freshPoints: freshPoints, context: context)
                            self.activeTask?.isRecovering = false
                            if !snapshot.status.isActive {
                                self.activeTask?.isStreaming = false
                                return
                            }
                            if !applied {
                                throw AgentError(code: .upstreamError, message: "Snapshot recovery returned a stale revision.", retryable: true, origin: .responseDecoding)
                            }
                        }
                    }

                    // Never trigger a follow-up snapshot fetch when cancelled or superseded (#7).
                    guard !Task.isCancelled,
                          self.isTaskContextCurrent(context),
                          self.activeTask?.taskId == taskId
                    else {
                        return
                    }
                    self.activeTask?.isStreaming = false
                    self.activeTask?.isRecovering = false
                    if let snapshot = try? await transport.getTask(taskId: taskId),
                       !Task.isCancelled,
                       self.isTaskContextCurrent(context),
                       self.activeTask?.taskId == taskId,
                       self.isSnapshotAllowed(snapshot, expectedTaskId: taskId, context: context, expectedCapability: self.activeTask?.capability)
                    {
                        self.recordHistory(snapshot, context: context)
                        _ = self.applySnapshot(snapshot, expectedTaskId: taskId, context: context)
                        let freshPoints = await self.account.refreshPoints()
                        guard !Task.isCancelled, self.isTaskContextCurrent(context) else { return }
                        self.syncPendingState(with: snapshot, freshPoints: freshPoints, context: context)
                    }
                    else {
                        guard !Task.isCancelled, self.isTaskContextCurrent(context) else { return }
                        _ = await self.account.refreshPoints()
                    }
                    return
                }
                catch is CancellationError {
                    return
                }
                catch {
                    guard !Task.isCancelled,
                          self.isTaskContextCurrent(context),
                          self.activeTask?.taskId == taskId
                    else {
                        return
                    }
                    let retryable = (error as? AgentError)?.retryable ?? true
                    if retryable, retries < 2 {
                        retries += 1
                        self.activeTask?.isRecovering = true
                        try? await Task.sleep(for: .milliseconds(350))
                        guard !Task.isCancelled,
                              self.isTaskContextCurrent(context),
                              self.activeTask?.taskId == taskId
                        else {
                            return
                        }
                        if let snapshot = try? await transport.getTask(taskId: taskId),
                           !Task.isCancelled,
                           self.isTaskContextCurrent(context),
                           self.activeTask?.taskId == taskId,
                           self.isSnapshotAllowed(snapshot, expectedTaskId: taskId, context: context, expectedCapability: self.activeTask?.capability)
                        {
                            self.recordHistory(snapshot, context: context)
                            _ = self.applySnapshot(snapshot, expectedTaskId: taskId, context: context)
                            let freshPoints = await self.account.refreshPoints()
                            guard !Task.isCancelled, self.isTaskContextCurrent(context) else { return }
                            self.syncPendingState(with: snapshot, freshPoints: freshPoints, context: context)
                            if !snapshot.status.isActive {
                                self.activeTask?.isStreaming = false
                                self.activeTask?.isRecovering = false
                                return
                            }
                        }
                        continue
                    }

                    self.activeTask?.isStreaming = false
                    self.activeTask?.isRecovering = false
                    if let agentError = error as? AgentError {
                        self.activeTask?.error = agentError
                        if agentError.code == .unauthenticated {
                            self.account.markExpired(agentError.message)
                        }
                    }
                    else {
                        self.activeTask?.error = AgentError(code: .upstreamError, message: error.localizedDescription, retryable: true, origin: .clientTransport)
                    }
                    return
                }
            }
        }
    }

    private enum EventApplyOutcome {
        case applied
        case ignored
        case needsSnapshotRecovery
    }

    private func applyEvent(
        _ event: AgentEvent,
        expectedTaskId: String,
        context: OperationContext
    ) -> EventApplyOutcome {
        guard var current = activeTask, current.taskId == expectedTaskId else { return .ignored }
        switch event {
        case .runStarted(let taskId):
            guard taskId == expectedTaskId else { return .ignored }
            current.status = .running
        case .textDelta(let taskId, let delta, let offset):
            guard taskId == expectedTaskId else { return .ignored }
            current.status = .running
            switch AgentSSEParser.applyTextDelta(current: current.streamText, delta: delta, offset: offset) {
            case .applied(let nextText):
                current.streamText = nextText
            case .offsetMismatch:
                activeTask = current
                return .needsSnapshotRecovery
            }
        case .stateSnapshot(let snapshot):
            guard isSnapshotAllowed(snapshot, expectedTaskId: expectedTaskId, context: context, expectedCapability: current.capability) else {
                return .ignored
            }
            recordHistory(snapshot, context: context)
            return applySnapshot(snapshot, expectedTaskId: expectedTaskId, context: context) ? .applied : .ignored
        case .proposalReady(let taskId, let proposal):
            guard taskId == expectedTaskId else { return .ignored }
            current.proposal = proposal
        case .resultText(let taskId, let streamText):
            guard taskId == expectedTaskId else { return .ignored }
            current.streamText = streamText
        case .usageSettled(let taskId, let usage):
            guard taskId == expectedTaskId else { return .ignored }
            current.usage = usage
            current.chargedMicroPoints = usage.chargedMicroPoints
            current.reservedMicroPoints = 0
        case .runFinished(let taskId):
            guard taskId == expectedTaskId else { return .ignored }
            current.status = .completed
            current.isStreaming = false
            current.isRecovering = false
        case .runFailed(let taskId, let error):
            guard taskId == expectedTaskId else { return .ignored }
            current.status = error.code == .reconcileRequired ? .reconcileRequired : .failed
            current.error = error
            current.isStreaming = false
            current.isRecovering = false
        case .heartbeat:
            break
        }
        activeTask = current
        return .applied
    }

    @discardableResult
    private func applySnapshot(
        _ snapshot: AgentTaskSnapshot,
        expectedTaskId: String,
        context: OperationContext
    ) -> Bool {
        guard var current = activeTask, current.taskId == expectedTaskId else { return false }
        guard isSnapshotAllowed(snapshot, expectedTaskId: expectedTaskId, context: context, expectedCapability: current.capability) else {
            return false
        }
        // Reject stale snapshots whose streamRevision regresses or reverts terminal state (#17).
        let isTerminalTransition = current.status.isActive && !snapshot.status.isActive
        if let existingRevision = current.streamRevision {
            if snapshot.streamRevision < existingRevision && !isTerminalTransition {
                return false
            }
            if snapshot.streamRevision == existingRevision && !current.status.isActive && snapshot.status.isActive {
                return false
            }
        }
        if snapshot.projectId == "project_unavailable" {
            current.projectID = nil
        }
        else if let parsedID = UUID(uuidString: snapshot.projectId) {
            if let existingID = current.projectID, existingID != parsedID {
                return false
            }
            current.projectID = parsedID
        }
        else {
            current.projectID = nil
        }
        let existingRevision = current.streamRevision ?? 0
        let preserveDeltas = snapshot.streamRevision <= existingRevision
            && (snapshot.status.isActive || snapshot.streamRevision < existingRevision)
            && snapshot.streamText.utf16.count < current.streamText.utf16.count
        current.status = snapshot.status
        current.billingStatus = snapshot.billingStatus
        if !preserveDeltas {
            current.streamText = snapshot.streamText
        }
        current.streamRevision = max(existingRevision, snapshot.streamRevision)
        current.reservedMicroPoints = snapshot.points.reservedMicroPoints
        current.chargedMicroPoints = snapshot.points.chargedMicroPoints
        if let proposal = snapshot.proposal {
            current.proposal = proposal
        }
        if let usage = snapshot.usage {
            current.usage = usage
        }
        current.error = snapshot.error
        activeTask = current
        return true
    }
}
