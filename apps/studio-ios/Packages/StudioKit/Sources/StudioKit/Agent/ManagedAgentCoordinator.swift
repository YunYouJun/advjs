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
        /// Immutable ownership constraint captured from submission or initial trusted identity; never cleared by `project_unavailable`.
        public let expectedProjectID: UUID?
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
            expectedProjectID: UUID? = nil,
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
            self.expectedProjectID = expectedProjectID ?? projectID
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
    private let pendingStore: any AgentPendingRequestPersisting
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
    @ObservationIgnored private var attemptSequence = 0
    @ObservationIgnored private var latestAttemptIDByKey: [String: Int] = [:]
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
            self.pendingStore = InMemoryAgentPendingRequestStore()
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

    public func matchesPendingRequest(
        _ pending: AgentPendingRequest,
        projectID: UUID,
        files: [String: String],
        capability: AgentCapability,
        goal: String,
        chapterPath: String?,
        characterIDs: [String] = [],
        locale: Locale = .current
    ) -> Bool {
        guard account.isSignedIn else { return false }
        let request = makeCreateTaskRequest(
            projectID: projectID,
            files: files,
            capability: capability,
            goal: goal,
            chapterPath: chapterPath,
            characterIDs: characterIDs,
            locale: locale
        )
        guard let fingerprint = try? AgentRequestFingerprint.compute(
            for: request,
            applicationID: account.applicationID,
            accountID: account.accountID
        ) else {
            return false
        }
        return AgentPendingRequestRecovery.canReuseIdempotencyKey(
            for: pending,
            requestFingerprint: fingerprint,
            accountID: account.accountID,
            applicationID: account.applicationID
        )
    }

    public func retryPendingRequest(request explicitRequest: CreateTaskRequest? = nil) async throws {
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
        guard let existingPending = pendingRequest else { return }
        guard existingPending.taskId == nil else {
            throw error(for: .reconcileRequired(taskId: existingPending.taskId))
        }
        guard let targetRequest = explicitRequest ?? existingPending.request else {
            throw AgentError(
                code: .reconcileRequired,
                message: String(localized: "Restore the original request inputs to retry with the same idempotency key, or check status first."),
                origin: .localValidation
            )
        }
        let fingerprint = try AgentRequestFingerprint.compute(
            for: targetRequest,
            applicationID: account.applicationID,
            accountID: account.accountID
        )
        guard AgentPendingRequestRecovery.canReuseIdempotencyKey(
            for: existingPending,
            requestFingerprint: fingerprint,
            accountID: account.accountID,
            applicationID: account.applicationID
        ) else {
            throw AgentError(
                code: .reconcileRequired,
                message: String(localized: "The pending request parameters do not match the current form. Restore the original request or verify it on the server."),
                origin: .localValidation
            )
        }
        try await submitTask(
            request: targetRequest,
            fingerprint: fingerprint,
            projectID: existingPending.projectID,
            revision: existingPending.projectRevision,
            capability: existingPending.capability,
            reusing: existingPending
        )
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
        let request = makeCreateTaskRequest(
            projectID: projectID,
            files: files,
            capability: capability,
            goal: goal,
            chapterPath: chapterPath,
            characterIDs: characterIDs,
            locale: locale
        )
        let fingerprint = try AgentRequestFingerprint.compute(
            for: request,
            applicationID: applicationID,
            accountID: currentAccountID
        )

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
            try await submitTask(
                request: request,
                fingerprint: fingerprint,
                projectID: projectID,
                revision: request.project.revision,
                capability: capability,
                reusing: existingPending
            )
            return
        }

        if let reason = dispatchBlockReason {
            throw error(for: reason)
        }
        try await submitTask(
            request: request,
            fingerprint: fingerprint,
            projectID: projectID,
            revision: request.project.revision,
            capability: capability,
            reusing: nil
        )
    }

    private func makeCreateTaskRequest(
        projectID: UUID,
        files: [String: String],
        capability: AgentCapability,
        goal: String,
        chapterPath: String?,
        characterIDs: [String],
        locale: Locale
    ) -> CreateTaskRequest {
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

        return CreateTaskRequest(
            capability: capability,
            protocolVersion: 1,
            locale: locale.identifier,
            input: input,
            project: AgentProjectContext(id: projectID.uuidString, revision: revision, files: files)
        )
    }

    private func submitTask(
        request: CreateTaskRequest,
        fingerprint: String,
        projectID: UUID,
        revision: String,
        capability: AgentCapability,
        reusing existingPending: AgentPendingRequest?
    ) async throws {
        let currentAccountID = account.accountID
        let applicationID = account.applicationID
        let isRetry = existingPending != nil

        if let existingPending {
            guard existingPending.taskId == nil else {
                throw error(for: .reconcileRequired(taskId: existingPending.taskId))
            }
            if let current = activeTask, current.accountID == currentAccountID, current.applicationID == applicationID {
                if current.status.isActive {
                    throw error(for: .activeTask(status: current.status))
                }
                if current.status == .reconcileRequired || current.billingStatus == .reconcileRequired {
                    throw error(for: .reconcileRequired(taskId: current.taskId))
                }
            }
        }

        let idempotencyKey = existingPending?.idempotencyKey ?? UUID().uuidString
        let createdAt = existingPending?.createdAt ?? .now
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
            // Replaying an unresolved intent permanently marks it ambiguous until authoritatively resolved (#2).
            hasAmbiguousOutcome: isRetry || (existingPending?.hasAmbiguousOutcome ?? false),
            request: existingPending?.request ?? request,
            updatedAt: now
        )
        // Persist idempotency key and fingerprint strictly BEFORE the first POST (M6).
        try pendingStore.save(pending)
        pendingRequest = pending

        attemptSequence += 1
        let myAttemptID = attemptSequence
        latestAttemptIDByKey[idempotencyKey] = myAttemptID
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
            let canDeleteOnRejection = !isRetry
                && !pending.hasAmbiguousOutcome
                && AgentPendingRequestRecovery.isDefinitivePreAcceptanceRejection(error)
            if canDeleteOnRejection {
                if mySessionGen == sessionGeneration,
                   account.accountID == currentAccountID,
                   account.applicationID == applicationID,
                   latestAttemptIDByKey[idempotencyKey] == myAttemptID
                {
                    clearStoredPendingIfMatching(
                        accountID: currentAccountID,
                        applicationID: applicationID,
                        idempotencyKey: idempotencyKey,
                        requireUnambiguousUnidentified: true
                    )
                    if pendingRequest?.idempotencyKey == idempotencyKey,
                       pendingRequest?.taskId == nil,
                       pendingRequest?.hasAmbiguousOutcome != true
                    {
                        pendingRequest = nil
                    }
                }
                if (error as? AgentError)?.code == .concurrencyLimit,
                   mySessionGen == sessionGeneration,
                   account.accountID == currentAccountID
                {
                    await account.refreshPoints()
                }
            }
            else {
                pending.hasAmbiguousOutcome = true
                pending.status = .reconcileRequired
                pending.lastErrorCode = (error as? AgentError)?.code
                pending.updatedAt = .now
                // Late/superseded failure callbacks must never regress an accepted record or resurrect a cleared one (#3).
                if mySessionGen == sessionGeneration,
                   account.accountID == currentAccountID,
                   account.applicationID == applicationID,
                   latestAttemptIDByKey[idempotencyKey] == myAttemptID
                {
                    saveStoredPendingIfMatching(pending, attemptID: myAttemptID, isFailureUpdate: true)
                    if pendingRequest?.idempotencyKey == idempotencyKey,
                       pendingRequest?.taskId == nil
                    {
                        pendingRequest = pending
                    }
                }
            }
            throw error
        }

        pending.taskId = created.taskId
        pending.eventsURL = created.eventsUrl
        pending.status = .accepted
        pending.lastErrorCode = nil
        pending.updatedAt = .now
        // Monotonic upgrade (taskId nil -> non-nil) only when the exact stored record still exists unidentified (#3).
        saveStoredPendingIfMatching(pending, attemptID: myAttemptID, isFailureUpdate: false)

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
            expectedProjectID: projectID,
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
        let expectedProjectID = activeTask?.taskId == taskId
            ? activeTask?.expectedProjectID
            : (pendingRequest?.taskId == taskId ? pendingRequest?.projectID : nil)
        let expectedCapability = activeTask?.taskId == taskId
            ? activeTask?.capability
            : (pendingRequest?.taskId == taskId ? pendingRequest?.capability : nil)
        guard isSessionContextCurrent(context),
              isSnapshotAllowed(
                  snapshot,
                  expectedTaskId: taskId,
                  context: context,
                  expectedCapability: expectedCapability,
                  expectedProjectID: expectedProjectID
              )
        else {
            throw AgentError(
                code: .conflict,
                message: String(localized: "Task snapshot did not match the current account session."),
                origin: .localValidation
            )
        }
        if isTaskContextCurrent(context), activeTask?.taskId == taskId {
            guard applySnapshot(snapshot, expectedTaskId: taskId, context: context) else {
                return snapshot
            }
            recordHistory(snapshot, context: context)
            let freshPoints = await account.refreshPoints()
            guard isTaskContextCurrent(context), activeTask?.taskId == taskId else {
                return snapshot
            }
            syncPendingState(with: snapshot, freshPoints: freshPoints, context: context)
        }
        else {
            recordHistory(snapshot, context: context)
        }
        return snapshot
    }

    public func reconcileActiveTask() async {
        syncAccountScopeIfNeeded()
        guard account.isSignedIn else { return }
        guard !isCancelling else { return }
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
            await recoverSnapshot(
                taskId: current.taskId,
                eventsURL: current.eventsURL,
                context: context,
                expectedCapability: current.capability,
                expectedProjectID: current.expectedProjectID
            )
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
            // A zero reservation balance or unassociated active task never proves this request's identity (#1/#4).
            let freshPoints = await account.refreshPoints()
            guard !Task.isCancelled, !isCancelling, isRecoveryContextCurrent(context) else { return }
            if let serverTaskId = freshPoints?.activeTask, !serverTaskId.isEmpty {
                await displayUnassociatedActiveTask(
                    pending: pending,
                    candidateTaskId: serverTaskId,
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
            await recoverSnapshot(
                taskId: current.taskId,
                eventsURL: current.eventsURL,
                context: context,
                expectedCapability: current.capability,
                expectedProjectID: current.expectedProjectID
            )
            return
        }

        // 4. Discover an active server task when no local state exists.
        let freshPoints = await account.refreshPoints()
        guard !Task.isCancelled, !isCancelling, isRecoveryContextCurrent(context) else { return }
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
            let expectedProjectID = activeTask?.taskId == taskId
                ? activeTask?.expectedProjectID
                : (pendingRequest?.taskId == taskId ? pendingRequest?.projectID : nil)
            let expectedCapability = activeTask?.taskId == taskId
                ? activeTask?.capability
                : (pendingRequest?.taskId == taskId ? pendingRequest?.capability : nil)
            guard !Task.isCancelled,
                  isTaskContextCurrent(context),
                  isSnapshotAllowed(
                      snapshot,
                      expectedTaskId: taskId,
                      context: context,
                      expectedCapability: expectedCapability,
                      expectedProjectID: expectedProjectID
                  )
            else {
                return
            }
            if activeTask?.taskId == taskId {
                guard applySnapshot(snapshot, expectedTaskId: taskId, context: context) else {
                    if !snapshot.status.isActive {
                        recoveryGeneration += 1
                    }
                    return
                }
                recordHistory(snapshot, context: context)
            }
            else {
                recordHistory(snapshot, context: context)
            }
            let freshPoints = await account.refreshPoints()
            guard !Task.isCancelled, isTaskContextCurrent(context) else { return }
            syncPendingState(with: snapshot, freshPoints: freshPoints, context: context)
            if snapshot.status.isActive {
                // Nonterminal cancel ack (running/settling): continue observing until terminal settlement (#14).
                recoveryGeneration += 1
                let observeContext = currentContext()
                let eventsURL = activeTask?.taskId == taskId
                    ? activeTask?.eventsURL ?? defaultEventsURL(for: taskId, applicationID: context.applicationID)
                    : defaultEventsURL(for: taskId, applicationID: context.applicationID)
                if activeTask?.taskId == taskId {
                    activeTask?.isRecovering = true
                    attachStream(
                        for: taskId,
                        eventsURL: eventsURL,
                        cursor: activeTask?.cursor,
                        lastEventID: activeTask?.lastEventID,
                        context: observeContext,
                        pollWhileActive: true
                    )
                }
            }
            else {
                // Invalidate any overlapping recovery operations started while cancel was suspended (#7).
                recoveryGeneration += 1
                streamJob?.cancel()
                streamJob = nil
                if activeTask?.taskId == taskId {
                    activeTask?.isStreaming = false
                    activeTask?.isRecovering = false
                }
            }
        }
        catch let agentError as AgentError {
            guard isTaskContextCurrent(context) else { return }
            recoveryGeneration += 1
            if activeTask?.taskId == taskId {
                activeTask?.error = agentError
            }
            if agentError.code == .unauthenticated {
                account.markExpired(agentError.message)
            }
        }
        catch {
            guard isTaskContextCurrent(context) else { return }
            recoveryGeneration += 1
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
        guard isSnapshotAllowed(
            snapshot,
            expectedTaskId: taskId,
            context: context,
            expectedCapability: pending.capability,
            expectedProjectID: pending.projectID
        ),
            snapshot.capability == pending.capability,
            snapshot.projectId == pending.projectID.uuidString
        else {
            throw error(for: .reconcileRequired(taskId: taskId))
        }
        if activeTask?.taskId == taskId {
            if applySnapshot(snapshot, expectedTaskId: taskId, context: context) {
                recordHistory(snapshot, context: context)
            }
        }
        else {
            recordHistory(snapshot, context: context)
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
        guard let stored = try pendingStore.load(accountID: pending.accountID, applicationID: context.applicationID),
              stored.idempotencyKey == originalKey,
              stored.taskId == taskId,
              stored.applicationID == context.applicationID
        else {
            return
        }
        try pendingStore.clear(accountID: pending.accountID, applicationID: context.applicationID)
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
        if let loaded = try? pendingStore.load(accountID: accountID, applicationID: appID),
           loaded.accountID == accountID,
           loaded.applicationID == appID
        {
            pendingRequest = loaded
        }
        else {
            pendingRequest = nil
        }
    }

    private func saveStoredPendingIfMatching(
        _ request: AgentPendingRequest,
        attemptID: Int? = nil,
        isFailureUpdate: Bool = false
    ) {
        // Never resurrect a cleared record, regress accepted taskId -> nil, or let obsolete attempts write failures (#3).
        guard let existing = try? pendingStore.load(accountID: request.accountID, applicationID: request.applicationID) else {
            return
        }
        guard existing.idempotencyKey == request.idempotencyKey,
              existing.accountID == request.accountID,
              existing.applicationID == request.applicationID
        else {
            return
        }
        if isFailureUpdate,
           let attemptID,
           latestAttemptIDByKey[request.idempotencyKey] != attemptID
        {
            return
        }
        if existing.taskId != nil, request.taskId == nil {
            return
        }
        if let existingTaskId = existing.taskId,
           let incomingTaskId = request.taskId,
           existingTaskId != incomingTaskId
        {
            return
        }
        var next = request
        next.hasAmbiguousOutcome = existing.hasAmbiguousOutcome || request.hasAmbiguousOutcome
        if next.request == nil {
            next.request = existing.request
        }
        try? pendingStore.save(next)
    }

    private func clearStoredPendingIfMatching(
        accountID: String?,
        applicationID: String?,
        idempotencyKey: String,
        expectedTaskId: String? = nil,
        requireUnambiguousUnidentified: Bool = false
    ) {
        guard let existing = try? pendingStore.load(accountID: accountID, applicationID: applicationID),
              existing.idempotencyKey == idempotencyKey,
              existing.accountID == accountID,
              existing.applicationID == applicationID
        else {
            return
        }
        if requireUnambiguousUnidentified {
            guard existing.taskId == nil, !existing.hasAmbiguousOutcome else { return }
        }
        if let expectedTaskId, existing.taskId != expectedTaskId {
            return
        }
        try? pendingStore.clear(accountID: accountID, applicationID: applicationID)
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
        if pending.status == .reconcileRequired && pending.lastErrorCode == errorCode && pending.hasAmbiguousOutcome {
            return
        }
        var unresolved = pending
        unresolved.status = .reconcileRequired
        unresolved.lastErrorCode = errorCode
        unresolved.hasAmbiguousOutcome = true
        unresolved.updatedAt = .now
        saveStoredPendingIfMatching(unresolved)
        if pendingRequest?.idempotencyKey == unresolved.idempotencyKey,
           pendingRequest?.taskId == unresolved.taskId
        {
            pendingRequest = unresolved
        }
    }

    /// Runtime v2 snapshots do not include `idempotencyKey`/`requestFingerprint`, so account-level task discovery
    /// never binds or clears an unidentified pending request (#4). It only displays the active task independently.
    private func displayUnassociatedActiveTask(
        pending: AgentPendingRequest,
        candidateTaskId: String,
        context: OperationContext
    ) async {
        markPendingReconcileRequiredIfChanged(pending, errorCode: .reconcileRequired, context: context)
        do {
            let snapshot = try await account.agentTransport.getTask(taskId: candidateTaskId)
            guard !Task.isCancelled, !isCancelling, isRecoveryContextCurrent(context) else {
                return
            }
            guard isSnapshotAllowed(snapshot, expectedTaskId: candidateTaskId, context: context) else {
                return
            }
            if activeTask?.taskId != snapshot.taskId {
                activeTask = makeTaskState(
                    from: snapshot,
                    eventsURL: defaultEventsURL(for: snapshot.taskId, applicationID: context.applicationID),
                    accountID: context.accountID,
                    applicationID: context.applicationID,
                    expectedProjectID: nil
                )
                recordHistory(snapshot, context: context)
            }
            else {
                guard applySnapshot(snapshot, expectedTaskId: snapshot.taskId, context: context) else {
                    return
                }
                recordHistory(snapshot, context: context)
            }
            if snapshot.status.isActive {
                attachStream(
                    for: snapshot.taskId,
                    eventsURL: activeTask?.eventsURL ?? defaultEventsURL(for: snapshot.taskId, applicationID: context.applicationID),
                    cursor: activeTask?.cursor,
                    lastEventID: activeTask?.lastEventID,
                    context: context
                )
            }
        }
        catch {
            guard !Task.isCancelled, isRecoveryContextCurrent(context) else { return }
            markPendingReconcileRequiredIfChanged(pending, errorCode: .reconcileRequired, context: context)
        }
    }

    private func defaultEventsURL(for taskId: String, applicationID: String) -> String {
        let encodedApp = applicationID.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? applicationID
        let encodedTask = taskId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? taskId
        return "/v2/ai/apps/\(encodedApp)/tasks/\(encodedTask)/events"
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
               requireExplicitZeroReservations: true
           )
        {
            clearStoredPendingIfMatching(
                accountID: pending.accountID,
                applicationID: pending.applicationID,
                idempotencyKey: pending.idempotencyKey,
                expectedTaskId: existingTaskId
            )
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
            guard !Task.isCancelled, !isCancelling, isRecoveryContextCurrent(context) else { return }
            if let expectedPendingKey, pendingRequest?.idempotencyKey != expectedPendingKey {
                return
            }
            let effectiveExpectedProjectID = expectedProjectID
                ?? (activeTask?.taskId == taskId ? activeTask?.expectedProjectID : nil)
                ?? (pendingRequest?.taskId == taskId ? pendingRequest?.projectID : nil)
            let effectiveExpectedCapability = expectedCapability
                ?? (activeTask?.taskId == taskId ? activeTask?.capability : nil)
                ?? (pendingRequest?.taskId == taskId ? pendingRequest?.capability : nil)
            guard isSnapshotAllowed(
                snapshot,
                expectedTaskId: taskId,
                context: context,
                expectedCapability: effectiveExpectedCapability,
                expectedProjectID: effectiveExpectedProjectID
            ) else {
                activeTask?.isRecovering = false
                activeTask?.isStreaming = false
                activeTask?.error = AgentError(
                    code: .conflict,
                    message: String(localized: "Recovered task identity did not match the pending request."),
                    origin: .responseDecoding
                )
                return
            }
            if activeTask?.taskId != snapshot.taskId {
                activeTask = makeTaskState(
                    from: snapshot,
                    eventsURL: eventsURL,
                    accountID: context.accountID,
                    applicationID: context.applicationID,
                    expectedProjectID: effectiveExpectedProjectID
                )
                recordHistory(snapshot, context: context)
            }
            else {
                // Reject stale/mismatched snapshots before updating history, pending, or stream ownership (#7/#15).
                guard applySnapshot(snapshot, expectedTaskId: taskId, context: context) else {
                    activeTask?.isRecovering = false
                    activeTask?.isStreaming = false
                    return
                }
                recordHistory(snapshot, context: context)
            }
            let freshPoints = await account.refreshPoints()
            guard !Task.isCancelled, !isCancelling, isRecoveryContextCurrent(context) else { return }
            if let expectedPendingKey, pendingRequest?.idempotencyKey != expectedPendingKey {
                return
            }
            syncPendingState(with: snapshot, freshPoints: freshPoints, context: context)
            if snapshot.status.isActive, activeTask?.status.isActive == true {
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
        applicationID: String,
        expectedProjectID: UUID? = nil
    ) -> TaskState {
        // Never manufacture a trusted project UUID from a fallback when the server reports unavailable (#6).
        let trustedProjectID = snapshot.projectId == "project_unavailable"
            ? nil
            : UUID(uuidString: snapshot.projectId)
        return TaskState(
            taskId: snapshot.taskId,
            projectID: trustedProjectID,
            expectedProjectID: expectedProjectID ?? trustedProjectID,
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
        context: OperationContext,
        pollWhileActive: Bool = false
    ) {
        streamJob?.cancel()
        let transport = account.agentTransport
        streamJob = Task { @MainActor [weak self] in
            var currentCursor = cursor
            var currentEventID = lastEventID
            var retries = 0
            var activePolls = 0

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
                                if !snap.status.isActive || snap.billingStatus == .reconcileRequired {
                                    // Never clear pending from cached account.points; always require a fresh ledger fetch (#5).
                                    let freshPoints = await self.account.refreshPoints()
                                    guard !Task.isCancelled,
                                          self.isTaskContextCurrent(context),
                                          self.activeTask?.taskId == taskId
                                    else {
                                        return
                                    }
                                    self.syncPendingState(with: snap, freshPoints: freshPoints, context: context)
                                }
                                else {
                                    self.syncPendingState(with: snap, freshPoints: nil, context: context)
                                }
                            }
                        case .ignored:
                            continue
                        case .needsSnapshotRecovery(let expectedOffset, let priorRevision, let priorLength):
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
                                expectedCapability: self.activeTask?.capability,
                                expectedProjectID: self.activeTask?.expectedProjectID
                            ) else {
                                self.activeTask?.isRecovering = false
                                throw AgentError(
                                    code: .conflict,
                                    message: String(localized: "Snapshot recovery identity mismatch."),
                                    origin: .responseDecoding
                                )
                            }
                            let applied = self.applySnapshot(snapshot, expectedTaskId: taskId, context: context)
                            if applied {
                                self.recordHistory(snapshot, context: context)
                            }
                            // Advance resume cursor only when the recovered snapshot covers the missing offset (#11).
                            let coversGap = applied && (
                                !snapshot.status.isActive
                                    || (
                                        snapshot.streamText.utf16.count >= expectedOffset
                                            && (
                                                priorRevision == nil
                                                    || snapshot.streamRevision > priorRevision!
                                                    || snapshot.streamText.utf16.count > priorLength
                                            )
                                    )
                            )
                            if coversGap {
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
                            if applied {
                                self.syncPendingState(with: snapshot, freshPoints: freshPoints, context: context)
                            }
                            self.activeTask?.isRecovering = false
                            if !snapshot.status.isActive {
                                self.activeTask?.isStreaming = false
                                return
                            }
                            if !applied {
                                throw AgentError(
                                    code: .upstreamError,
                                    message: String(localized: "Snapshot recovery returned a stale revision."),
                                    retryable: true,
                                    origin: .responseDecoding
                                )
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
                    if let snapshot = try? await transport.getTask(taskId: taskId),
                       !Task.isCancelled,
                       self.isTaskContextCurrent(context),
                       self.activeTask?.taskId == taskId,
                       self.isSnapshotAllowed(
                           snapshot,
                           expectedTaskId: taskId,
                           context: context,
                           expectedCapability: self.activeTask?.capability,
                           expectedProjectID: self.activeTask?.expectedProjectID
                       )
                    {
                        let applied = self.applySnapshot(snapshot, expectedTaskId: taskId, context: context)
                        if applied {
                            self.recordHistory(snapshot, context: context)
                        }
                        let freshPoints = await self.account.refreshPoints()
                        guard !Task.isCancelled, self.isTaskContextCurrent(context) else { return }
                        if applied {
                            self.syncPendingState(with: snapshot, freshPoints: freshPoints, context: context)
                        }
                        if pollWhileActive && snapshot.status.isActive && activePolls < 5 {
                            activePolls += 1
                            self.activeTask?.isRecovering = true
                            try? await Task.sleep(for: .milliseconds(200))
                            continue
                        }
                    }
                    else {
                        guard !Task.isCancelled, self.isTaskContextCurrent(context) else { return }
                        _ = await self.account.refreshPoints()
                    }
                    self.activeTask?.isStreaming = false
                    self.activeTask?.isRecovering = false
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
                           self.isSnapshotAllowed(
                               snapshot,
                               expectedTaskId: taskId,
                               context: context,
                               expectedCapability: self.activeTask?.capability,
                               expectedProjectID: self.activeTask?.expectedProjectID
                           )
                        {
                            let applied = self.applySnapshot(snapshot, expectedTaskId: taskId, context: context)
                            if applied {
                                self.recordHistory(snapshot, context: context)
                            }
                            let freshPoints = await self.account.refreshPoints()
                            guard !Task.isCancelled, self.isTaskContextCurrent(context) else { return }
                            if applied {
                                self.syncPendingState(with: snapshot, freshPoints: freshPoints, context: context)
                            }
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
        case needsSnapshotRecovery(expectedOffset: Int, priorRevision: Int?, priorLength: Int)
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
                let priorRevision = current.streamRevision
                let priorLength = current.streamText.utf16.count
                activeTask = current
                return .needsSnapshotRecovery(expectedOffset: offset, priorRevision: priorRevision, priorLength: priorLength)
            }
        case .stateSnapshot(let snapshot):
            guard isSnapshotAllowed(
                snapshot,
                expectedTaskId: expectedTaskId,
                context: context,
                expectedCapability: current.capability,
                expectedProjectID: current.expectedProjectID
            ) else {
                return .ignored
            }
            guard applySnapshot(snapshot, expectedTaskId: expectedTaskId, context: context) else {
                return .ignored
            }
            recordHistory(snapshot, context: context)
            return .applied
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

    private static func billingStatusRank(_ status: AgentBillingStatus) -> Int {
        switch status {
        case .none: 0
        case .reserved: 1
        case .reconcileRequired: 2
        case .released, .settled: 3
        }
    }

    @discardableResult
    private func applySnapshot(
        _ snapshot: AgentTaskSnapshot,
        expectedTaskId: String,
        context: OperationContext
    ) -> Bool {
        guard var current = activeTask, current.taskId == expectedTaskId else { return false }
        guard isSnapshotAllowed(
            snapshot,
            expectedTaskId: expectedTaskId,
            context: context,
            expectedCapability: current.capability,
            expectedProjectID: current.expectedProjectID
        ) else {
            return false
        }
        // Reject stale snapshots whose streamRevision regresses, reverts terminal state, or regresses billing (#15/#17).
        let isTerminalTransition = current.status.isActive && !snapshot.status.isActive
        if let existingRevision = current.streamRevision {
            if snapshot.streamRevision < existingRevision && !isTerminalTransition {
                return false
            }
            if snapshot.streamRevision == existingRevision {
                if !current.status.isActive && snapshot.status.isActive {
                    return false
                }
                if !current.status.isActive && !snapshot.status.isActive,
                   Self.billingStatusRank(snapshot.billingStatus) < Self.billingStatusRank(current.billingStatus)
                {
                    return false
                }
            }
        }
        if snapshot.projectId == "project_unavailable" {
            current.projectID = nil
        }
        else if let parsedID = UUID(uuidString: snapshot.projectId) {
            if let expectedID = current.expectedProjectID, expectedID != parsedID {
                return false
            }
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
