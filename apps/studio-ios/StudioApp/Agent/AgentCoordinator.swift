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
        let capability: AgentCapability
        var status: AgentTaskStatus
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
    private(set) var activeTask: TaskState?
    private(set) var isCancelling = false

    @ObservationIgnored private var streamJob: Task<Void, Never>?
    @ObservationIgnored private var taskGeneration = 0

    init(account: AccountController) {
        self.account = account
        account.onBecameOnline = { [weak self] in
            Task { @MainActor [weak self] in
                await self?.reconcileActiveTask()
            }
        }
    }

    func startTask(
        session: ProjectSession,
        capability: AgentCapability,
        goal: String,
        chapterPath: String?,
        locale: Locale = .current
    ) async throws {
        guard account.isSignedIn else {
            throw IdentityError.unauthorized
        }
        guard activeTask?.status.isActive != true else {
            throw AgentError(code: .concurrencyLimit, message: String(localized: "Wait for the current AI task to finish or cancel it first."))
        }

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
        let created = try await account.agentTransport.createTask(request, idempotencyKey: idempotencyKey)
        taskGeneration += 1
        streamJob?.cancel()

        activeTask = TaskState(
            taskId: created.taskId,
            projectID: session.id,
            capability: capability,
            status: created.status,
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

    func reconcileActiveTask() async {
        guard var current = activeTask else { return }
        guard account.isSignedIn else { return }
        if current.isStreaming, !current.isRecovering {
            // Let active foreground stream run unless it dropped.
            if streamJob != nil { return }
        }

        let generation = taskGeneration
        current.isRecovering = true
        activeTask = current
        do {
            let snapshot = try await account.agentTransport.getTask(taskId: current.taskId)
            guard generation == taskGeneration else { return }
            applySnapshot(snapshot)
            if snapshot.status.isActive {
                attachStream(
                    for: snapshot.taskId,
                    eventsURL: current.eventsURL,
                    cursor: activeTask?.cursor,
                    lastEventID: activeTask?.lastEventID,
                    generation: generation
                )
            }
            else {
                activeTask?.isRecovering = false
                activeTask?.isStreaming = false
                await account.refreshPoints()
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

    func cancelActiveTask() async {
        guard let current = activeTask, !isCancelling else { return }
        isCancelling = true
        defer { isCancelling = false }

        let generation = taskGeneration
        streamJob?.cancel()
        streamJob = nil
        do {
            let snapshot = try await account.agentTransport.cancelTask(taskId: current.taskId)
            guard generation == taskGeneration else { return }
            applySnapshot(snapshot)
            activeTask?.isStreaming = false
            activeTask?.isRecovering = false
            await account.refreshPoints()
        }
        catch let agentError as AgentError {
            activeTask?.error = agentError
        }
        catch {
            activeTask?.error = AgentError(code: .upstreamError, message: error.localizedDescription, retryable: true)
        }
    }

    func clearFinishedTask() {
        guard activeTask?.status.isActive != true else { return }
        streamJob?.cancel()
        streamJob = nil
        activeTask = nil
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
                        self.applyEvent(envelope.event)
                    }
                    self.activeTask?.isStreaming = false
                    self.activeTask?.isRecovering = false
                    await self.account.refreshPoints()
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
                        if let snapshot = try? await transport.getTask(taskId: taskId) {
                            self.applySnapshot(snapshot)
                            if !snapshot.status.isActive {
                                self.activeTask?.isStreaming = false
                                self.activeTask?.isRecovering = false
                                await self.account.refreshPoints()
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

    private func applyEvent(_ event: AgentEvent) {
        guard var current = activeTask else { return }
        switch event {
        case .runStarted:
            current.status = .running
        case .textDelta(_, let delta, let offset):
            current.status = .running
            if offset == 0, current.streamText.isEmpty {
                current.streamText = delta
            }
            else if offset >= current.streamText.count {
                current.streamText += delta
            }
        case .stateSnapshot(let snapshot):
            activeTask = current
            applySnapshot(snapshot)
            return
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
            current.status = .failed
            current.error = error
            current.isStreaming = false
            current.isRecovering = false
        case .heartbeat:
            break
        }
        activeTask = current
    }

    private func applySnapshot(_ snapshot: AgentTaskSnapshot) {
        guard var current = activeTask else { return }
        current.status = snapshot.status
        if !snapshot.streamText.isEmpty {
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
