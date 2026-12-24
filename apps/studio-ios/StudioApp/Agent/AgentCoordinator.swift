import Foundation
import Observation
import StudioKit

@MainActor
@Observable
final class AgentCoordinator {
    struct TaskState: Equatable, Identifiable {
        var id: String { taskId }
        let taskId: String
        let projectID: UUID
        let accountID: String?
        let capability: AgentCapability
        var status: AgentTaskStatus
        var billingStatus: AgentBillingStatus
        var streamText: String
        var cursor: String?
        var lastEventID: String?
        var eventsURL: String
        var reservedMicroPoints: Int
        var chargedMicroPoints: Int
        var proposal: AgentProposal?
        var usage: AgentUsageSummary?
        var error: AgentError?
        var isStreaming: Bool
        var isRecovering: Bool
    }

    private let account: AccountController
    private let pendingStore: (any AgentPendingRequestPersisting)?
    private(set) var activeTask: TaskState?
    private(set) var pendingRequest: AgentPendingRequest?
    private(set) var taskHistory: [AgentTaskSnapshot] = []
    private(set) var isCancelling = false
    /// Turning this off blocks new task dispatches only; querying history, recovering, and cancelling remain allowed.
    var isGenerationEnabled = true

    @ObservationIgnored private var streamJob: Task<Void, Never>?
    @ObservationIgnored private var taskGeneration = 0

    init(
        account: AccountController,
        directories: StudioDirectories? = nil,
        pendingStore: (any AgentPendingRequestPersisting)? = nil
    ) {
        self.account = account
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
        self.pendingRequest = try? self.pendingStore?.load(accountID: account.profile?.uid)
        account.onBecameOnline = { [weak self] in
            Task { @MainActor [weak self] in
                await self?.reconcileActiveTask()
            }
        }
    }

    var dispatchBlockReason: AgentDispatchBlockReason? {
        let currentAccountID = account.profile?.uid
        let scopedTask = activeTask?.accountID == currentAccountID ? activeTask : nil
        let scopedPending = pendingRequest?.accountID == currentAccountID ? pendingRequest : nil
        return AgentDispatchAdmission.evaluate(
            isSignedIn: account.isSignedIn,
            isGenerationEnabled: isGenerationEnabled,
            activeTaskStatus: scopedTask?.status,
            activeTaskId: scopedTask?.taskId,
            activeBillingStatus: scopedTask?.billingStatus,
            pendingRequest: scopedPending,
            points: account.points
        )
    }

    func restorePendingRequest() async {
        loadPendingRequestForCurrentAccount()
        guard account.isSignedIn else { return }
        if activeTask != nil || pendingRequest != nil || account.points?.activeTask != nil {
            await reconcileActiveTask()
        }
    }

    func startTask(
        session: ProjectSession,
        capability: AgentCapability,
        goal: String,
        chapterPath: String?,
        locale: Locale = .current
    ) async throws {
        loadPendingRequestForCurrentAccount()
        if let reason = dispatchBlockReason {
            throw error(for: reason)
        }

        let currentAccountID = account.profile?.uid
        let applicationID = account.account.configuration.aiApplicationID
        let files = session.snapshot?.files ?? [:]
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
            let charIDs = (session.index?.characters ?? []).prefix(3).map { ContentValue.string($0.id) }
            input["characterIds"] = .array(charIDs)
            input["goal"] = .string(trimmedGoal.isEmpty ? "Continue the current scene" : trimmedGoal)
        case .checkConsistency:
            input["chapterPath"] = .string(chapterPath ?? "")
        }

        let request = CreateTaskRequest(
            capability: capability,
            protocolVersion: 1,
            locale: locale.identifier,
            input: input,
            project: AgentProjectContext(id: session.id.uuidString, revision: revision, files: files)
        )

        let idempotencyKey = UUID().uuidString
        let fingerprint = try AgentRequestFingerprint.compute(
            for: request,
            applicationID: applicationID,
            accountID: currentAccountID
        )
        let now = Date.now
        var pending = AgentPendingRequest(
            idempotencyKey: idempotencyKey,
            requestFingerprint: fingerprint,
            accountID: currentAccountID,
            applicationID: applicationID,
            projectID: session.id,
            projectRevision: revision,
            capability: capability,
            createdAt: now,
            status: .submitting,
            updatedAt: now
        )
        // Persist idempotency key and fingerprint strictly BEFORE the first POST (M6).
        try pendingStore?.save(pending)
        pendingRequest = pending

        let created: CreateTaskResponse
        do {
            created = try await account.agentTransport.createTask(request, idempotencyKey: idempotencyKey)
        }
        catch {
            if AgentPendingRequestRecovery.isDefinitivePreAcceptanceRejection(error) {
                try? pendingStore?.clear(accountID: currentAccountID)
                pendingRequest = nil
                if (error as? AgentError)?.code == .concurrencyLimit {
                    await account.refreshPoints()
                }
            }
            else {
                pending.status = .reconcileRequired
                pending.lastErrorCode = (error as? AgentError)?.code
                pending.updatedAt = .now
                try? pendingStore?.save(pending)
                pendingRequest = pending
            }
            throw error
        }

        pending.taskId = created.taskId
        pending.eventsURL = created.eventsUrl
        pending.status = .accepted
        pending.lastErrorCode = nil
        pending.updatedAt = .now
        try? pendingStore?.save(pending)
        pendingRequest = pending

        taskGeneration += 1
        streamJob?.cancel()

        activeTask = TaskState(
            taskId: created.taskId,
            projectID: session.id,
            accountID: currentAccountID,
            capability: capability,
            status: created.status,
            billingStatus: .reserved,
            streamText: "",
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

        await account.refreshPoints()
        attachStream(for: created.taskId, eventsURL: created.eventsUrl, cursor: nil, lastEventID: nil, generation: taskGeneration)
    }

    /// Queries a historical or active task snapshot even when new generation is disabled.
    @discardableResult
    func fetchTask(taskId: String) async throws -> AgentTaskSnapshot {
        let snapshot = try await account.agentTransport.getTask(taskId: taskId)
        recordHistory(snapshot)
        if activeTask?.taskId == taskId {
            applySnapshot(snapshot)
            await account.refreshPoints()
            syncPendingState(with: snapshot)
        }
        return snapshot
    }

    func reconcileActiveTask() async {
        guard account.isSignedIn else { return }
        loadPendingRequestForCurrentAccount()
        let currentAccountID = account.profile?.uid

        if var current = activeTask, current.accountID == currentAccountID {
            if current.isStreaming, !current.isRecovering, streamJob != nil {
                return
            }
            let generation = taskGeneration
            current.isRecovering = true
            activeTask = current
            await recoverSnapshot(taskId: current.taskId, eventsURL: current.eventsURL, generation: generation)
            return
        }

        if let pending = pendingRequest, pending.accountID == currentAccountID {
            if let taskId = pending.taskId {
                let generation = taskGeneration
                await recoverSnapshot(
                    taskId: taskId,
                    eventsURL: pending.eventsURL ?? defaultEventsURL(for: taskId),
                    generation: generation,
                    fallbackProjectID: pending.projectID
                )
                return
            }
            // App terminated before receiving the initial POST response: inspect points first.
            await account.refreshPoints()
            if let serverTaskId = account.points?.activeTask, !serverTaskId.isEmpty {
                var updated = pending
                updated.taskId = serverTaskId
                updated.eventsURL = defaultEventsURL(for: serverTaskId)
                updated.status = .accepted
                updated.updatedAt = .now
                try? pendingStore?.save(updated)
                pendingRequest = updated
                await recoverSnapshot(
                    taskId: serverTaskId,
                    eventsURL: updated.eventsURL ?? defaultEventsURL(for: serverTaskId),
                    generation: taskGeneration,
                    fallbackProjectID: updated.projectID
                )
            }
            else {
                var unresolved = pending
                unresolved.status = .reconcileRequired
                unresolved.lastErrorCode = .reconcileRequired
                unresolved.updatedAt = .now
                try? pendingStore?.save(unresolved)
                pendingRequest = unresolved
            }
            return
        }

        await account.refreshPoints()
        if let serverTaskId = account.points?.activeTask, !serverTaskId.isEmpty {
            await recoverSnapshot(
                taskId: serverTaskId,
                eventsURL: defaultEventsURL(for: serverTaskId),
                generation: taskGeneration
            )
        }
    }

    func cancelActiveTask() async {
        guard let current = activeTask else { return }
        await cancelTask(taskId: current.taskId)
    }

    /// Cancels an active task even when new generation is disabled.
    func cancelTask(taskId: String) async {
        guard !isCancelling else { return }
        isCancelling = true
        defer { isCancelling = false }

        let generation = taskGeneration
        if activeTask?.taskId == taskId {
            streamJob?.cancel()
            streamJob = nil
        }
        do {
            let snapshot = try await account.agentTransport.cancelTask(taskId: taskId)
            recordHistory(snapshot)
            guard generation == taskGeneration else { return }
            if activeTask?.taskId == taskId {
                applySnapshot(snapshot)
                activeTask?.isStreaming = false
                activeTask?.isRecovering = false
            }
            await account.refreshPoints()
            syncPendingState(with: snapshot)
        }
        catch let agentError as AgentError {
            if activeTask?.taskId == taskId {
                activeTask?.error = agentError
            }
        }
        catch {
            if activeTask?.taskId == taskId {
                activeTask?.error = AgentError(code: .upstreamError, message: error.localizedDescription, retryable: true)
            }
        }
    }

    /// Clears a persisted unreconciled marker only after the server confirms no active task or reservation remains.
    func dismissUnreconciledPendingRequest() async throws {
        loadPendingRequestForCurrentAccount()
        guard let pending = pendingRequest else { return }
        if activeTask?.status.isActive == true {
            throw error(for: .activeTask(status: activeTask!.status))
        }
        if activeTask?.status == .reconcileRequired || activeTask?.billingStatus == .reconcileRequired {
            throw error(for: .reconcileRequired(taskId: activeTask?.taskId))
        }
        let points = try await account.agentTransport.getPoints()
        let activeTaskID = points.activeTask?.isEmpty == false ? points.activeTask : nil
        if activeTaskID != nil || (points.activeReservationCount ?? 0) > 0 || points.reservedMicroPoints > 0 {
            throw error(for: .serverReservationPending(
                activeTask: activeTaskID,
                activeReservationCount: points.activeReservationCount ?? 0,
                reservedMicroPoints: points.reservedMicroPoints
            ))
        }
        try pendingStore?.clear(accountID: pending.accountID)
        pendingRequest = nil
    }

    func clearFinishedTask() {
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
        streamJob?.cancel()
        streamJob = nil
        activeTask = nil
    }

    // MARK: - Private helpers

    private func loadPendingRequestForCurrentAccount() {
        pendingRequest = try? pendingStore?.load(accountID: account.profile?.uid)
    }

    private func defaultEventsURL(for taskId: String) -> String {
        let encodedApp = account.account.configuration.aiApplicationID
            .addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? account.account.configuration.aiApplicationID
        let encodedTask = taskId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? taskId
        return "/ai/v2/apps/\(encodedApp)/tasks/\(encodedTask)/events"
    }

    private func error(for reason: AgentDispatchBlockReason) -> AgentError {
        switch reason {
        case .unauthenticated:
            return AgentError(code: .unauthenticated, message: String(localized: "Sign in to use managed AI."))
        case .generationDisabled:
            return AgentError(
                code: .capabilityDisabled,
                message: String(localized: "AI generation is currently disabled. You can still view, recover, or cancel existing tasks.")
            )
        case .reconcileRequired:
            return AgentError(
                code: .reconcileRequired,
                message: String(localized: "Billing reconciliation is required before starting a new AI task.")
            )
        case .activeTask:
            return AgentError(
                code: .concurrencyLimit,
                message: String(localized: "Wait for the current AI task to finish or cancel it first.")
            )
        case .pendingRequestUnreconciled:
            return AgentError(
                code: .reconcileRequired,
                message: String(localized: "The previous AI request has an unconfirmed status. Check its status before starting a new task.")
            )
        case .serverReservationPending:
            return AgentError(
                code: .concurrencyLimit,
                message: String(localized: "Your account still has an unsettled AI point reservation. Wait for it to clear before starting a new task.")
            )
        }
    }

    private func recordHistory(_ snapshot: AgentTaskSnapshot) {
        taskHistory.removeAll { $0.taskId == snapshot.taskId }
        taskHistory.insert(snapshot, at: 0)
        if taskHistory.count > 50 {
            taskHistory.removeLast(taskHistory.count - 50)
        }
    }

    private func syncPendingState(with snapshot: AgentTaskSnapshot) {
        guard var pending = pendingRequest else { return }
        if let existingTaskId = pending.taskId, existingTaskId != snapshot.taskId {
            return
        }
        pending.taskId = snapshot.taskId
        pending.updatedAt = .now
        if snapshot.status == .reconcileRequired || snapshot.billingStatus == .reconcileRequired {
            pending.status = .reconcileRequired
            pending.lastErrorCode = snapshot.error?.code ?? .reconcileRequired
            try? pendingStore?.save(pending)
            pendingRequest = pending
            return
        }
        if AgentPendingRequestRecovery.canClearPendingRequest(snapshot: snapshot, points: account.points) {
            try? pendingStore?.clear(accountID: pending.accountID)
            pendingRequest = nil
        }
        else {
            pending.status = .accepted
            try? pendingStore?.save(pending)
            pendingRequest = pending
        }
    }

    private func recoverSnapshot(
        taskId: String,
        eventsURL: String,
        generation: Int,
        fallbackProjectID: UUID? = nil
    ) async {
        do {
            let snapshot = try await account.agentTransport.getTask(taskId: taskId)
            recordHistory(snapshot)
            guard generation == taskGeneration else { return }
            if activeTask?.taskId != snapshot.taskId {
                activeTask = makeTaskState(from: snapshot, eventsURL: eventsURL, fallbackProjectID: fallbackProjectID)
            }
            else {
                applySnapshot(snapshot)
            }
            await account.refreshPoints()
            syncPendingState(with: snapshot)
            if snapshot.status.isActive {
                attachStream(
                    for: snapshot.taskId,
                    eventsURL: activeTask?.eventsURL ?? eventsURL,
                    cursor: activeTask?.cursor,
                    lastEventID: activeTask?.lastEventID,
                    generation: generation
                )
            }
            else {
                activeTask?.isRecovering = false
                activeTask?.isStreaming = false
            }
        }
        catch let agentError as AgentError {
            guard generation == taskGeneration else { return }
            activeTask?.isRecovering = false
            activeTask?.isStreaming = false
            activeTask?.error = agentError
            if agentError.code == .unauthenticated {
                account.markExpired(agentError.message)
            }
        }
        catch {
            guard generation == taskGeneration else { return }
            activeTask?.isRecovering = false
            activeTask?.isStreaming = false
            activeTask?.error = AgentError(code: .upstreamError, message: error.localizedDescription, retryable: true)
        }
    }

    private func makeTaskState(
        from snapshot: AgentTaskSnapshot,
        eventsURL: String,
        fallbackProjectID: UUID?
    ) -> TaskState {
        TaskState(
            taskId: snapshot.taskId,
            projectID: UUID(uuidString: snapshot.projectId) ?? fallbackProjectID ?? UUID(),
            accountID: account.profile?.uid,
            capability: snapshot.capability,
            status: snapshot.status,
            billingStatus: snapshot.billingStatus,
            streamText: snapshot.streamText,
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
        generation: Int
    ) {
        streamJob?.cancel()
        let transport = account.agentTransport
        streamJob = Task { @MainActor [weak self] in
            var currentCursor = cursor
            var currentEventID = lastEventID
            var retries = 0

            while let self, !Task.isCancelled, generation == self.taskGeneration {
                self.activeTask?.isStreaming = true
                self.activeTask?.error = nil
                do {
                    let stream = transport.streamEvents(
                        eventsURL: eventsURL,
                        cursor: currentCursor,
                        lastEventID: currentEventID
                    )
                    for try await envelope in stream {
                        guard !Task.isCancelled, generation == self.taskGeneration else { return }
                        currentCursor = envelope.cursor
                        currentEventID = envelope.id
                        self.activeTask?.cursor = envelope.cursor
                        self.activeTask?.lastEventID = envelope.id
                        self.activeTask?.isRecovering = false
                        let needsSnapshotRecovery = self.applyEvent(envelope.event)
                        if needsSnapshotRecovery {
                            self.activeTask?.isRecovering = true
                            if let snapshot = try? await transport.getTask(taskId: taskId),
                               generation == self.taskGeneration
                            {
                                self.recordHistory(snapshot)
                                self.applySnapshot(snapshot)
                                await self.account.refreshPoints()
                                self.syncPendingState(with: snapshot)
                                if !snapshot.status.isActive {
                                    self.activeTask?.isStreaming = false
                                    self.activeTask?.isRecovering = false
                                    return
                                }
                            }
                            self.activeTask?.isRecovering = false
                        }
                    }
                    self.activeTask?.isStreaming = false
                    self.activeTask?.isRecovering = false
                    if let snapshot = try? await transport.getTask(taskId: taskId),
                       generation == self.taskGeneration
                    {
                        self.recordHistory(snapshot)
                        self.applySnapshot(snapshot)
                        await self.account.refreshPoints()
                        self.syncPendingState(with: snapshot)
                    }
                    else {
                        await self.account.refreshPoints()
                    }
                    return
                }
                catch is CancellationError {
                    return
                }
                catch {
                    guard !Task.isCancelled, generation == self.taskGeneration else { return }
                    let retryable = (error as? AgentError)?.retryable ?? true
                    if retryable, retries < 2 {
                        retries += 1
                        self.activeTask?.isRecovering = true
                        try? await Task.sleep(for: .milliseconds(350))
                        if let snapshot = try? await transport.getTask(taskId: taskId),
                           generation == self.taskGeneration
                        {
                            self.recordHistory(snapshot)
                            self.applySnapshot(snapshot)
                            await self.account.refreshPoints()
                            self.syncPendingState(with: snapshot)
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
                        self.activeTask?.error = AgentError(code: .upstreamError, message: error.localizedDescription, retryable: true)
                    }
                    return
                }
            }
        }
    }

    /// Returns `true` when an event requires an authoritative snapshot fetch (e.g. UTF-16 delta offset mismatch).
    private func applyEvent(_ event: AgentEvent) -> Bool {
        guard var current = activeTask else { return false }
        switch event {
        case .runStarted:
            current.status = .running
        case .textDelta(_, let delta, let offset):
            current.status = .running
            switch AgentSSEParser.applyTextDelta(current: current.streamText, delta: delta, offset: offset) {
            case .applied(let nextText):
                current.streamText = nextText
            case .offsetMismatch:
                activeTask = current
                return true
            }
        case .stateSnapshot(let snapshot):
            recordHistory(snapshot)
            activeTask = current
            applySnapshot(snapshot)
            syncPendingState(with: snapshot)
            return false
        case .proposalReady(_, let proposal):
            current.proposal = proposal
        case .usageSettled(_, let usage):
            current.usage = usage
            current.chargedMicroPoints = usage.chargedMicroPoints
            current.reservedMicroPoints = 0
        case .runFinished:
            current.status = .completed
            current.isStreaming = false
            current.isRecovering = false
        case .runFailed(_, let error):
            current.status = error.code == .reconcileRequired ? .reconcileRequired : .failed
            current.error = error
            current.isStreaming = false
            current.isRecovering = false
        case .heartbeat:
            break
        }
        activeTask = current
        return false
    }

    private func applySnapshot(_ snapshot: AgentTaskSnapshot) {
        guard var current = activeTask else { return }
        current.status = snapshot.status
        current.billingStatus = snapshot.billingStatus
        if !snapshot.streamText.isEmpty || snapshot.status == .queued {
            current.streamText = snapshot.streamText
        }
        current.reservedMicroPoints = snapshot.points.reservedMicroPoints
        current.chargedMicroPoints = snapshot.points.chargedMicroPoints
        if let proposal = snapshot.proposal {
            current.proposal = proposal
        }
        if let usage = snapshot.usage {
            current.usage = usage
        }
        if let error = snapshot.error {
            current.error = error
        }
        activeTask = current
    }
}
