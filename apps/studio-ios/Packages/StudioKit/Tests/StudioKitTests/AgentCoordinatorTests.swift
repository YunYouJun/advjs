import Foundation
@testable import StudioKit
import Testing

@MainActor
private final class MockAgentAccountContext: AgentAccountContext {
    var isSignedIn: Bool
    var accountID: String?
    var applicationID: String
    var points: ManagedAgentPointsAccount?
    var agentTransport: any AgentTransport
    var onBecameOnline: (() -> Void)?
    var onAccountChanged: (() -> Void)?
    var refreshHandler: (@MainActor () async -> ManagedAgentPointsAccount?)?

    init(
        isSignedIn: Bool = true,
        accountID: String? = "acct-a",
        applicationID: String = "advjs-studio-ios",
        points: ManagedAgentPointsAccount? = ManagedAgentPointsAccount(
            availableMicroPoints: 1_000_000,
            reservedMicroPoints: 0,
            chargedMicroPoints: 0,
            activeTask: nil,
            activeReservationCount: 0
        ),
        transport: any AgentTransport
    ) {
        self.isSignedIn = isSignedIn
        self.accountID = accountID
        self.applicationID = applicationID
        self.points = points
        self.agentTransport = transport
    }

    @discardableResult
    func refreshPoints() async -> ManagedAgentPointsAccount? {
        if let refreshHandler {
            let result = await refreshHandler()
            if let result {
                points = result
            }
            return result
        }
        let fetched = try? await agentTransport.getPoints()
        if let fetched {
            points = fetched
        }
        return fetched
    }

    func markExpired(_ message: String?) {
        isSignedIn = false
        points = nil
        onAccountChanged?()
    }

    func switchAccount(to nextID: String?, transport: (any AgentTransport)? = nil) {
        accountID = nextID
        isSignedIn = nextID != nil
        points = nil
        if let transport {
            agentTransport = transport
        }
        onAccountChanged?()
    }
}

private nonisolated final class ScriptedAgentTransport: AgentTransport, @unchecked Sendable {
    struct StreamCall: Sendable {
        let eventsURL: String
        let cursor: String?
        let lastEventID: String?
    }

    private let lock = NSLock()
    var recordedIdempotencyKeys: [String] = []
    var getTaskCalls: [String] = []
    var streamCalls: [StreamCall] = []

    var createHandler: (@Sendable (CreateTaskRequest, String) async throws -> CreateTaskResponse)?
    var getTaskHandler: (@Sendable (String) async throws -> AgentTaskSnapshot)?
    var cancelHandler: (@Sendable (String) async throws -> AgentTaskSnapshot)?
    var getPointsHandler: (@Sendable () async throws -> ManagedAgentPointsAccount)?
    var streamHandler: (@Sendable (String, String?, String?) -> AsyncThrowingStream<AgentEventEnvelope, Error>)?

    func createTask(_ request: CreateTaskRequest, idempotencyKey: String) async throws -> CreateTaskResponse {
        lock.withLock { recordedIdempotencyKeys.append(idempotencyKey) }
        if let createHandler {
            return try await createHandler(request, idempotencyKey)
        }
        return CreateTaskResponse(
            taskId: "task_default",
            status: .queued,
            reservedMicroPoints: 100,
            eventsUrl: "/ai/v2/apps/advjs-studio-ios/tasks/task_default/events"
        )
    }

    func getTask(taskId: String) async throws -> AgentTaskSnapshot {
        lock.withLock { getTaskCalls.append(taskId) }
        if let getTaskHandler {
            return try await getTaskHandler(taskId)
        }
        throw AgentError(code: .upstreamError, message: "missing getTask handler", retryable: true, origin: .clientTransport)
    }

    func cancelTask(taskId: String) async throws -> AgentTaskSnapshot {
        if let cancelHandler {
            return try await cancelHandler(taskId)
        }
        throw AgentError(code: .upstreamError, message: "missing cancel handler", retryable: true, origin: .clientTransport)
    }

    func getPoints() async throws -> ManagedAgentPointsAccount {
        if let getPointsHandler {
            return try await getPointsHandler()
        }
        return ManagedAgentPointsAccount(
            availableMicroPoints: 1_000_000,
            reservedMicroPoints: 0,
            chargedMicroPoints: 0,
            activeTask: nil,
            activeReservationCount: 0
        )
    }

    func streamEvents(
        eventsURL: String,
        cursor: String?,
        lastEventID: String?
    ) -> AsyncThrowingStream<AgentEventEnvelope, Error> {
        lock.withLock {
            streamCalls.append(StreamCall(eventsURL: eventsURL, cursor: cursor, lastEventID: lastEventID))
        }
        if let streamHandler {
            return streamHandler(eventsURL, cursor, lastEventID)
        }
        return AsyncThrowingStream { $0.finish() }
    }

    func snapshotKeys() -> [String] { lock.withLock { recordedIdempotencyKeys } }
    func snapshotGetTaskCalls() -> [String] { lock.withLock { getTaskCalls } }
    func snapshotStreamCalls() -> [StreamCall] { lock.withLock { streamCalls } }
}

private func makeSnapshot(
    taskId: String,
    projectId: String,
    applicationId: String? = "advjs-studio-ios",
    capability: AgentCapability = .generateOutline,
    status: AgentTaskStatus = .completed,
    billingStatus: AgentBillingStatus = .settled,
    streamText: String = "ok",
    streamRevision: Int = 1,
    reservedMicroPoints: Int = 0
) -> AgentTaskSnapshot {
    AgentTaskSnapshot(
        protocolVersion: 1,
        applicationId: applicationId,
        taskId: taskId,
        capability: capability,
        status: status,
        billingStatus: billingStatus,
        projectId: projectId,
        projectRevision: "rev-1",
        streamText: streamText,
        streamRevision: streamRevision,
        reservedMicroPoints: 100,
        proposal: nil,
        usage: nil,
        points: AgentPointsSummary(reservedMicroPoints: reservedMicroPoints, chargedMicroPoints: billingStatus == .settled ? 50 : 0),
        error: nil,
        createdAt: 1,
        updatedAt: 2
    )
}

@Suite("Managed Agent Coordinator Lifecycle", .serialized)
struct AgentCoordinatorTests {
    @Test("Reuses persisted idempotency key on restart for identical fingerprint and rejects mismatches (#1)")
    @MainActor
    func reusesKeyAfterInterruptedPostAndRejectsMismatch() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let store = FileAgentPendingRequestStore(fileURL: studio.directories.support.appending(path: "pending.json"))
        let projectID = UUID()
        let files = ["adv/world.md": "# Station"]

        let transport1 = ScriptedAgentTransport()
        transport1.createHandler = { _, _ in
            throw AgentError(code: .upstreamError, message: "timeout", retryable: true, origin: .clientTransport)
        }
        let account1 = MockAgentAccountContext(transport: transport1)
        let coord1 = ManagedAgentCoordinator(account: account1, pendingStore: store)

        await #expect(throws: AgentError.self) {
            try await coord1.startTask(projectID: projectID, files: files, capability: .generateOutline, goal: "Rainy", chapterPath: nil, locale: Locale(identifier: "zh_CN"))
        }
        let savedKey = try #require(transport1.snapshotKeys().first)
        #expect(coord1.pendingRequest?.idempotencyKey == savedKey)
        #expect(coord1.pendingRequest?.status == .reconcileRequired)

        // Simulate app restart with zero reservation balance on server: pending must STAY unreconciled.
        let transport2 = ScriptedAgentTransport()
        transport2.createHandler = { _, key in
            CreateTaskResponse(
                taskId: "task_recovered",
                status: .queued,
                reservedMicroPoints: 100,
                eventsUrl: "/ai/v2/apps/advjs-studio-ios/tasks/task_recovered/events"
            )
        }
        transport2.getTaskHandler = { _ in
            makeSnapshot(taskId: "task_recovered", projectId: projectID.uuidString, status: .completed, billingStatus: .settled)
        }
        let account2 = MockAgentAccountContext(transport: transport2)
        let coord2 = ManagedAgentCoordinator(account: account2, pendingStore: store)
        await coord2.restorePendingRequest()
        #expect(coord2.pendingRequest?.status == .reconcileRequired)
        #expect(coord2.pendingRequest?.idempotencyKey == savedKey)

        // Different fingerprint must be rejected without sending a POST.
        await #expect(throws: AgentError.self) {
            try await coord2.startTask(projectID: projectID, files: files, capability: .generateOutline, goal: "Different Goal", chapterPath: nil, locale: Locale(identifier: "zh_CN"))
        }
        #expect(transport2.snapshotKeys().isEmpty)

        // Identical fingerprint must reuse the persisted idempotency key.
        try await coord2.startTask(projectID: projectID, files: files, capability: .generateOutline, goal: "Rainy", chapterPath: nil, locale: Locale(identifier: "zh_CN"))
        #expect(transport2.snapshotKeys() == [savedKey])
    }

    @Test("Completed Task A never erases newer unidentified Task B pending request (#2)")
    @MainActor
    func completedTaskDoesNotEraseNewerUnidentifiedPending() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let store = FileAgentPendingRequestStore(fileURL: studio.directories.support.appending(path: "pending.json"))
        let projectID = UUID()
        let files = ["adv/world.md": "# Station"]

        let transport = ScriptedAgentTransport()
        transport.createHandler = { _, key in
            if key == transport.snapshotKeys().first && transport.snapshotKeys().count == 1 {
                return CreateTaskResponse(
                    taskId: "task_a",
                    status: .queued,
                    reservedMicroPoints: 100,
                    eventsUrl: "/ai/v2/apps/advjs-studio-ios/tasks/task_a/events"
                )
            }
            throw AgentError(code: .upstreamError, message: "timeout", retryable: true, origin: .clientTransport)
        }
        transport.getTaskHandler = { id in
            makeSnapshot(taskId: id, projectId: projectID.uuidString, status: .completed, billingStatus: .settled)
        }
        transport.streamHandler = { _, _, _ in
            AsyncThrowingStream { continuation in
                continuation.yield(AgentEventEnvelope(id: "e1", cursor: "v2:1:1", event: .runFinished(taskId: "task_a")))
                continuation.finish()
            }
        }

        let account = MockAgentAccountContext(transport: transport)
        let coord = ManagedAgentCoordinator(account: account, pendingStore: store)
        try await coord.startTask(projectID: projectID, files: files, capability: .generateOutline, goal: "A", chapterPath: nil)
        try await Task.sleep(for: .milliseconds(50))
        #expect(coord.activeTask?.status == .completed)
        #expect(coord.pendingRequest == nil)

        await #expect(throws: AgentError.self) {
            try await coord.startTask(projectID: projectID, files: files, capability: .generateOutline, goal: "B", chapterPath: nil)
        }
        let taskBKey = try #require(coord.pendingRequest?.idempotencyKey)
        #expect(coord.pendingRequest?.taskId == nil)

        // Foreground reconcile must NOT let completed Task A wipe Task B.
        await coord.reconcileActiveTask()
        #expect(coord.pendingRequest?.idempotencyKey == taskBKey)
        #expect(coord.pendingRequest?.status == .reconcileRequired)

        // Manual dismissal of unidentified pending request must be rejected.
        await #expect(throws: AgentError.self) {
            try await coord.dismissUnreconciledPendingRequest()
        }
        #expect(coord.pendingRequest?.idempotencyKey == taskBKey)
    }

    @Test("Post-2xx decode failure keeps pending while explicit 4xx rejection clears it (#3)")
    @MainActor
    func postResponseProvenanceHandling() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let store = FileAgentPendingRequestStore(fileURL: studio.directories.support.appending(path: "pending.json"))
        let projectID = UUID()

        let transport = ScriptedAgentTransport()
        let account = MockAgentAccountContext(transport: transport)
        let coord = ManagedAgentCoordinator(account: account, pendingStore: store)

        transport.createHandler = { _, _ in
            throw AgentError(code: .protocolUnsupported, message: "malformed 200 json", origin: .responseDecoding, httpStatus: 200)
        }
        await #expect(throws: AgentError.self) {
            try await coord.startTask(projectID: projectID, files: [:], capability: .generateOutline, goal: "Decode fail", chapterPath: nil)
        }
        #expect(coord.pendingRequest?.status == .reconcileRequired)

        // Clear for next check using a fresh store.
        let store2 = FileAgentPendingRequestStore(fileURL: studio.directories.support.appending(path: "pending2.json"))
        let transport2 = ScriptedAgentTransport()
        transport2.createHandler = { _, _ in
            throw AgentError(code: .balanceInsufficient, message: "not enough points", origin: .serverRejection, httpStatus: 402)
        }
        let account2 = MockAgentAccountContext(transport: transport2)
        let coord2 = ManagedAgentCoordinator(account: account2, pendingStore: store2)
        await #expect(throws: AgentError.self) {
            try await coord2.startTask(projectID: projectID, files: [:], capability: .generateOutline, goal: "No points", chapterPath: nil)
        }
        #expect(coord2.pendingRequest == nil)
        #expect(try store2.load(accountID: "acct-a") == nil)
    }

    @Test("Manual dismissal requires verified terminal snapshot, fresh explicit zero reservations, and unchanged key (#4)")
    @MainActor
    func dismissRequiresStrongReconciliation() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let store = FileAgentPendingRequestStore(fileURL: studio.directories.support.appending(path: "pending.json"))
        let projectID = UUID()
        let pending = AgentPendingRequest(
            idempotencyKey: "key-known",
            requestFingerprint: "sha256:abc",
            accountID: "acct-a",
            applicationID: "advjs-studio-ios",
            projectID: projectID,
            projectRevision: "rev-1",
            capability: .generateOutline,
            taskId: "task_known",
            status: .reconcileRequired
        )
        try store.save(pending)

        let transport = ScriptedAgentTransport()
        let account = MockAgentAccountContext(transport: transport)
        let coord = ManagedAgentCoordinator(account: account, pendingStore: store)

        // 1. Failing getTask() must block dismissal even when points report 0 reservations.
        transport.getTaskHandler = { _ in throw AgentError(code: .upstreamError, message: "offline", retryable: true, origin: .clientTransport) }
        await #expect(throws: AgentError.self) {
            try await coord.dismissUnreconciledPendingRequest()
        }
        #expect(coord.pendingRequest?.idempotencyKey == "key-known")

        // 2. Omitted activeReservationCount (nil) must block manual dismissal.
        transport.getTaskHandler = { _ in
            makeSnapshot(taskId: "task_known", projectId: projectID.uuidString, status: .completed, billingStatus: .settled)
        }
        transport.getPointsHandler = {
            ManagedAgentPointsAccount(availableMicroPoints: 1000, reservedMicroPoints: 0, chargedMicroPoints: 50, activeTask: nil, activeReservationCount: nil)
        }
        await #expect(throws: AgentError.self) {
            try await coord.dismissUnreconciledPendingRequest()
        }
        #expect(coord.pendingRequest?.idempotencyKey == "key-known")

        // 3. Pending key replaced during await must NOT clear the newer pending request.
        transport.getPointsHandler = {
            var replacement = pending
            replacement = AgentPendingRequest(
                idempotencyKey: "key-newer",
                requestFingerprint: "sha256:def",
                accountID: "acct-a",
                applicationID: "advjs-studio-ios",
                projectID: projectID,
                projectRevision: "rev-2",
                capability: .generateOutline,
                taskId: "task_newer",
                status: .reconcileRequired
            )
            try store.save(replacement)
            return ManagedAgentPointsAccount(availableMicroPoints: 1000, reservedMicroPoints: 0, chargedMicroPoints: 50, activeTask: nil, activeReservationCount: 0)
        }
        try await coord.dismissUnreconciledPendingRequest()
        #expect(try store.load(accountID: "acct-a")?.idempotencyKey == "key-newer")

        // 4. Clean match with explicit activeReservationCount == 0 succeeds.
        transport.getTaskHandler = { _ in
            makeSnapshot(taskId: "task_newer", projectId: projectID.uuidString, status: .cancelled, billingStatus: .released)
        }
        transport.getPointsHandler = {
            ManagedAgentPointsAccount(availableMicroPoints: 1000, reservedMicroPoints: 0, chargedMicroPoints: 0, activeTask: nil, activeReservationCount: 0)
        }
        try await coord.dismissUnreconciledPendingRequest()
        #expect(coord.pendingRequest == nil)
        #expect(try store.load(accountID: "acct-a") == nil)
    }

    @Test("Account switching isolates state, cancels streams, and blocks cross-app / project_unavailable adoption (#5/#6/#7/#9/#17)")
    @MainActor
    func accountSwitchIdentityCancelAndStreamGuards() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let store = FileAgentPendingRequestStore(fileURL: studio.directories.support.appending(path: "pending.json"))
        let projectID = UUID()

        // Cross-application pending intent must not load into this app.
        try store.save(AgentPendingRequest(
            idempotencyKey: "other-app-key",
            requestFingerprint: "sha256:other",
            accountID: "acct-a",
            applicationID: "other-app",
            projectID: projectID,
            projectRevision: "rev-1",
            capability: .generateOutline,
            taskId: "task_other_app",
            status: .reconcileRequired
        ))
        let transportA = ScriptedAgentTransport()
        let account = MockAgentAccountContext(accountID: "acct-a", applicationID: "advjs-studio-ios", transport: transportA)
        let coord = ManagedAgentCoordinator(account: account, pendingStore: store)
        #expect(coord.pendingRequest == nil)

        // Start a task for account A, emit mismatched taskId + v2 SSE id header + stale streamRevision check.
        final class LockedBox<T>: @unchecked Sendable {
            private let lock = NSLock()
            private var storage: T
            init(_ value: T) { self.storage = value }
            func get() -> T { lock.withLock { storage } }
            func set(_ value: T) { lock.withLock { storage = value } }
            func update<R>(_ body: (inout T) -> R) -> R { lock.withLock { body(&storage) } }
        }
        let releaseA = LockedBox<CheckedContinuation<Void, Never>?>(nil)
        transportA.createHandler = { _, _ in
            CreateTaskResponse(
                taskId: "task_a_live",
                status: .queued,
                reservedMicroPoints: 100,
                eventsUrl: "/ai/v2/apps/advjs-studio-ios/tasks/task_a_live/events"
            )
        }
        transportA.getTaskHandler = { id in
            await withCheckedContinuation { continuation in
                releaseA.set(continuation)
            }
            return makeSnapshot(taskId: id, projectId: "project_unavailable", status: .running, billingStatus: .reserved, streamText: "late A", streamRevision: 1)
        }
        transportA.streamHandler = { _, _, _ in
            AsyncThrowingStream { continuation in
                // Foreign taskId must be ignored.
                continuation.yield(AgentEventEnvelope(id: "foreign:1", cursor: "v2:9:9", event: .textDelta(taskId: "foreign_task", delta: "bad", offset: 0), sseEventID: "v2:9:9"))
                // Valid delta with distinct JSON id vs SSE id.
                continuation.yield(AgentEventEnvelope(id: "job:text.delta:1", cursor: "v2:1:2", event: .textDelta(taskId: "task_a_live", delta: "hi", offset: 0), sseEventID: "v2:1:2"))
                // Stale/newer snapshots to test streamRevision guard.
                continuation.yield(AgentEventEnvelope(id: "job:snap:2", cursor: "v2:1:3", event: .stateSnapshot(task: makeSnapshot(taskId: "task_a_live", projectId: "project_unavailable", status: .running, billingStatus: .reserved, streamText: "hi world", streamRevision: 3)), sseEventID: "v2:1:3"))
                continuation.yield(AgentEventEnvelope(id: "job:snap:1", cursor: "v2:1:4", event: .stateSnapshot(task: makeSnapshot(taskId: "task_a_live", projectId: projectID.uuidString, status: .running, billingStatus: .reserved, streamText: "older", streamRevision: 2)), sseEventID: "v2:1:4"))
                // Keep stream open until cancelled or account switches.
            }
        }

        try await coord.startTask(projectID: projectID, files: [:], capability: .generateOutline, goal: "Stream", chapterPath: nil)
        try await Task.sleep(for: .milliseconds(50))
        #expect(coord.activeTask?.streamText == "hi world")
        #expect(coord.activeTask?.lastEventID == "v2:1:3") // NOT "job:snap:2" or "job:text.delta:1"!
        #expect(coord.activeTask?.projectID == nil) // project_unavailable disabled adoption!

        // Switch account A -> B while A is live: state & history must clear immediately.
        let transportB = ScriptedAgentTransport()
        account.switchAccount(to: "acct-b", transport: transportB)
        #expect(coord.activeTask == nil)
        #expect(coord.taskHistory.isEmpty)
        releaseA.get()?.resume()
        try await Task.sleep(for: .milliseconds(30))
        #expect(coord.activeTask == nil)
        #expect(coord.taskHistory.isEmpty)

        // Cancel test (#7): cancelled stream must NOT overwrite cancelled status or fetch trailing snapshot.
        let transportCancel = ScriptedAgentTransport()
        account.switchAccount(to: "acct-c", transport: transportCancel)
        let streamCont = LockedBox<AsyncThrowingStream<AgentEventEnvelope, Error>.Continuation?>(nil)
        transportCancel.createHandler = { _, _ in
            CreateTaskResponse(taskId: "task_c", status: .queued, reservedMicroPoints: 100, eventsUrl: "/ai/v2/apps/advjs-studio-ios/tasks/task_c/events")
        }
        transportCancel.streamHandler = { _, _, _ in
            AsyncThrowingStream { continuation in
                streamCont.set(continuation)
            }
        }
        transportCancel.cancelHandler = { id in
            makeSnapshot(taskId: id, projectId: projectID.uuidString, status: .cancelled, billingStatus: .released, streamText: "", streamRevision: 2)
        }
        try await coord.startTask(projectID: projectID, files: [:], capability: .generateOutline, goal: "Cancel me", chapterPath: nil)
        try await Task.sleep(for: .milliseconds(20))
        await coord.cancelActiveTask()
        streamCont.get()?.finish()
        try await Task.sleep(for: .milliseconds(30))
        #expect(coord.activeTask?.status == .cancelled)
        #expect(transportCancel.snapshotGetTaskCalls().isEmpty)

        // Reconnect Last-Event-ID check (#9): first stream drops after emitting `sseEventID: v2:1:3` / `id: job:text.delta:1`.
        let transportReconnect = ScriptedAgentTransport()
        account.switchAccount(to: "acct-d", transport: transportReconnect)
        let attempts = LockedBox(0)
        transportReconnect.createHandler = { _, _ in
            CreateTaskResponse(taskId: "task_d", status: .queued, reservedMicroPoints: 100, eventsUrl: "/ai/v2/apps/advjs-studio-ios/tasks/task_d/events")
        }
        transportReconnect.getTaskHandler = { id in
            makeSnapshot(taskId: id, projectId: projectID.uuidString, status: .running, billingStatus: .reserved, streamText: "雨🚂", streamRevision: 1)
        }
        transportReconnect.streamHandler = { _, _, _ in
            let current = attempts.update { count in
                count += 1
                return count
            }
            return AsyncThrowingStream { continuation in
                if current == 1 {
                    continuation.yield(AgentEventEnvelope(
                        id: "job:text.delta:1",
                        cursor: "v2:1:3",
                        event: .textDelta(taskId: "task_d", delta: "雨🚂", offset: 0),
                        sseEventID: "v2:1:3"
                    ))
                    continuation.finish(throwing: AgentError(code: .upstreamError, message: "drop", retryable: true, origin: .clientTransport))
                }
                else {
                    continuation.finish()
                }
            }
        }
        try await coord.startTask(projectID: projectID, files: [:], capability: .generateOutline, goal: "Reconnect", chapterPath: nil)
        try await Task.sleep(for: .milliseconds(500))
        let calls = transportReconnect.snapshotStreamCalls()
        #expect(calls.count >= 2)
        #expect(calls[1].lastEventID == "v2:1:3")
        #expect(calls[1].cursor == "v2:1:3")
    }
}
