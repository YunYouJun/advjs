import Foundation
import Observation
import StudioKit

@MainActor
@Observable
final class AgentCoordinator {
    typealias TaskState = ManagedAgentCoordinator.TaskState

    private let core: ManagedAgentCoordinator

    init(
        account: AccountController,
        directories: StudioDirectories? = nil,
        pendingStore: (any AgentPendingRequestPersisting)? = nil
    ) {
        self.core = ManagedAgentCoordinator(
            account: account,
            directories: directories,
            pendingStore: pendingStore
        )
    }

    var activeTask: TaskState? { core.activeTask }
    var pendingRequest: AgentPendingRequest? { core.pendingRequest }
    var taskHistory: [AgentTaskSnapshot] { core.taskHistory }
    var isCancelling: Bool { core.isCancelling }
    var isGenerationEnabled: Bool {
        get { core.isGenerationEnabled }
        set { core.isGenerationEnabled = newValue }
    }

    var dispatchBlockReason: AgentDispatchBlockReason? { core.dispatchBlockReason }

    func handleAccountChanged() {
        core.handleAccountChanged()
    }

    func restorePendingRequest() async {
        await core.restorePendingRequest()
    }

    func startTask(
        session: ProjectSession,
        capability: AgentCapability,
        goal: String,
        chapterPath: String?,
        locale: Locale = .current
    ) async throws {
        let characterIDs = (session.index?.characters ?? []).prefix(3).map(\.id)
        try await core.startTask(
            projectID: session.id,
            files: session.snapshot?.files ?? [:],
            capability: capability,
            goal: goal,
            chapterPath: chapterPath,
            characterIDs: characterIDs,
            locale: locale
        )
    }

    func retryPendingRequest() async throws {
        try await core.retryPendingRequest()
    }

    func matchesPendingRequest(
        _ pending: AgentPendingRequest,
        session: ProjectSession,
        capability: AgentCapability,
        goal: String,
        chapterPath: String?,
        locale: Locale = .current
    ) -> Bool {
        let characterIDs = (session.index?.characters ?? []).prefix(3).map(\.id)
        return core.matchesPendingRequest(
            pending,
            projectID: session.id,
            files: session.snapshot?.files ?? [:],
            capability: capability,
            goal: goal,
            chapterPath: chapterPath,
            characterIDs: characterIDs,
            locale: locale
        )
    }

    @discardableResult
    func fetchTask(taskId: String) async throws -> AgentTaskSnapshot {
        try await core.fetchTask(taskId: taskId)
    }

    func reconcileActiveTask() async {
        await core.reconcileActiveTask()
    }

    func cancelActiveTask() async {
        await core.cancelActiveTask()
    }

    func cancelTask(taskId: String) async {
        await core.cancelTask(taskId: taskId)
    }

    func dismissUnreconciledPendingRequest() async throws {
        try await core.dismissUnreconciledPendingRequest()
    }

    func clearFinishedTask() {
        core.clearFinishedTask()
    }
}
