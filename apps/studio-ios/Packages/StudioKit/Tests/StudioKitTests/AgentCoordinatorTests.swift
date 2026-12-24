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
            eventsUrl: "/v2/ai/apps/advjs-studio-ios/tasks/task_default/events"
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
                eventsUrl: "/v2/ai/apps/advjs-studio-ios/tasks/task_recovered/events"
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
                    eventsUrl: "/v2/ai/apps/advjs-studio-ios/tasks/task_a/events"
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
        let enteredAStream = AsyncStream<Void>.makeStream()
        transportA.createHandler = { _, _ in
            CreateTaskResponse(
                taskId: "task_a_live",
                status: .queued,
                reservedMicroPoints: 100,
                eventsUrl: "/v2/ai/apps/advjs-studio-ios/tasks/task_a_live/events"
            )
        }
        transportA.getTaskHandler = { id in
            enteredAStream.continuation.yield()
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

        // Deterministically enter suspended getTask() before switching A -> B (#16).
        let inFlightFetch = Task { try? await coord.fetchTask(taskId: "task_a_live") }
        var enteredIterator = enteredAStream.stream.makeAsyncIterator()
        _ = await enteredIterator.next()

        // Switch account A -> B while A is live: state & history must clear immediately.
        let transportB = ScriptedAgentTransport()
        account.switchAccount(to: "acct-b", transport: transportB)
        #expect(coord.activeTask == nil)
        #expect(coord.taskHistory.isEmpty)
        releaseA.get()?.resume()
        _ = await inFlightFetch.value
        #expect(coord.activeTask == nil)
        #expect(coord.taskHistory.isEmpty)

        // Cancel test (#7): cancelled stream must NOT overwrite cancelled status or fetch trailing snapshot.
        let transportCancel = ScriptedAgentTransport()
        account.switchAccount(to: "acct-c", transport: transportCancel)
        let streamCont = LockedBox<AsyncThrowingStream<AgentEventEnvelope, Error>.Continuation?>(nil)
        transportCancel.createHandler = { _, _ in
            CreateTaskResponse(taskId: "task_c", status: .queued, reservedMicroPoints: 100, eventsUrl: "/v2/ai/apps/advjs-studio-ios/tasks/task_c/events")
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
            CreateTaskResponse(taskId: "task_d", status: .queued, reservedMicroPoints: 100, eventsUrl: "/v2/ai/apps/advjs-studio-ios/tasks/task_d/events")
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

    @Test("Failed replay never erases ambiguous intent, and late POST callback never regresses or resurrects storage (#1/#2/#3)")
    @MainActor
    func retryPreservesAmbiguityAndMonotonicPersistence() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let store = FileAgentPendingRequestStore(fileURL: studio.directories.support.appending(path: "pending-retry.json"))
        let projectID = UUID()
        let transport = ScriptedAgentTransport()
        let account = MockAgentAccountContext(transport: transport)
        let coord = ManagedAgentCoordinator(account: account, pendingStore: store)

        // 1. Initial malformed 2xx leaves ambiguous pending record with saved request payload.
        transport.createHandler = { _, _ in
            throw AgentError(code: .protocolUnsupported, message: "malformed 202", origin: .responseDecoding, httpStatus: 202)
        }
        await #expect(throws: AgentError.self) {
            try await coord.startTask(projectID: projectID, files: ["adv/world.md": "# W"], capability: .generateOutline, goal: "Retry me", chapterPath: nil)
        }
        let originalKey = try #require(coord.pendingRequest?.idempotencyKey)
        #expect(coord.pendingRequest?.hasAmbiguousOutcome == true)
        #expect(coord.pendingRequest?.request != nil)

        // 2. Retry fails with local auth/4xx -> MUST NOT delete original pending intent (#2).
        transport.createHandler = { _, _ in
            throw AgentError(code: .unauthenticated, message: "local token missing", origin: .localValidation)
        }
        await #expect(throws: AgentError.self) {
            try await coord.retryPendingRequest()
        }
        #expect(coord.pendingRequest?.idempotencyKey == originalKey)
        #expect(coord.pendingRequest?.hasAmbiguousOutcome == true)
        #expect(try store.load(accountID: "acct-a", applicationID: "advjs-studio-ios")?.idempotencyKey == originalKey)

        // 3. Monotonic persistence race (#3): A submits & suspends -> A->B->A -> retry succeeds -> late A times out.
        final class Gate<T>: @unchecked Sendable {
            private let lock = NSLock()
            private var value: T
            init(_ value: T) { self.value = value }
            func get() -> T { lock.withLock { value } }
            func set(_ next: T) { lock.withLock { value = next } }
        }
        let storeRace = FileAgentPendingRequestStore(fileURL: studio.directories.support.appending(path: "pending-race.json"))
        let transportRace = ScriptedAgentTransport()
        let firstEntered = AsyncStream<Void>.makeStream()
        let releaseFirst = Gate<CheckedContinuation<CreateTaskResponse, Error>?>(nil)
        let callCount = Gate(0)
        transportRace.createHandler = { _, _ in
            let n = callCount.get() + 1
            callCount.set(n)
            if n == 1 {
                firstEntered.continuation.yield()
                return try await withCheckedThrowingContinuation { cont in
                    releaseFirst.set(cont)
                }
            }
            return CreateTaskResponse(
                taskId: "task_default",
                status: .queued,
                reservedMicroPoints: 100,
                eventsUrl: "/v2/ai/apps/advjs-studio-ios/tasks/task_default/events"
            )
        }
        let accountRace = MockAgentAccountContext(accountID: "acct-a", transport: transportRace)
        let coordRace = ManagedAgentCoordinator(account: accountRace, pendingStore: storeRace)

        let firstTask = Task {
            try? await coordRace.startTask(projectID: projectID, files: ["adv/world.md": "# R"], capability: .generateOutline, goal: "Race", chapterPath: nil)
        }
        var iter = firstEntered.stream.makeAsyncIterator()
        _ = await iter.next()

        accountRace.switchAccount(to: "acct-b", transport: transportRace)
        accountRace.switchAccount(to: "acct-a", transport: transportRace)
        try await coordRace.retryPendingRequest()
        #expect(try storeRace.load(accountID: "acct-a", applicationID: "advjs-studio-ios")?.taskId == "task_default")

        releaseFirst.get()?.resume(throwing: AgentError(code: .upstreamError, message: "late timeout", retryable: true, origin: .clientTransport))
        await firstTask.value
        #expect(try storeRace.load(accountID: "acct-a", applicationID: "advjs-studio-ios")?.taskId == "task_default")
        #expect(coordRace.pendingRequest?.taskId == "task_default")
    }

    @Test("Unassociated active task, cached SSE points, project_unavailable, cancel race, nonterminal cancel, cursor gap, and compound store (#4/#5/#6/#7/#11/#13/#14/#15)")
    @MainActor
    func cycle2IdentityReconciliationAndOrderingGuards() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let projectP = UUID()
        let projectQ = UUID()

        // #13 Compound account + application keys do not overwrite each other; legacy JSON without new fields decodes.
        let compoundURL = studio.directories.support.appending(path: "compound.json")
        let compoundStore = FileAgentPendingRequestStore(fileURL: compoundURL)
        let app1Pending = AgentPendingRequest(idempotencyKey: "k-app1", requestFingerprint: "fp1", accountID: "acct-a", applicationID: "app-1", projectID: projectP, projectRevision: "r1", capability: .generateOutline)
        let app2Pending = AgentPendingRequest(idempotencyKey: "k-app2", requestFingerprint: "fp2", accountID: "acct-a", applicationID: "app-2", projectID: projectP, projectRevision: "r2", capability: .generateOutline)
        try compoundStore.save(app1Pending)
        try compoundStore.save(app2Pending)
        #expect(try compoundStore.load(accountID: "acct-a", applicationID: "app-1")?.idempotencyKey == "k-app1")
        #expect(try compoundStore.load(accountID: "acct-a", applicationID: "app-2")?.idempotencyKey == "k-app2")
        let legacyJSON = """
        {"acct-legacy":{"accountID":"acct-legacy","applicationID":"app-legacy","capability":"generate-outline","createdAt":0,"idempotencyKey":"k-old","projectID":"\(projectP.uuidString)","projectRevision":"r0","requestFingerprint":"fp0","status":"reconcile_required","updatedAt":0}}
        """
        try Data(legacyJSON.utf8).write(to: studio.directories.support.appending(path: "legacy.json"))
        let legacyStore = FileAgentPendingRequestStore(fileURL: studio.directories.support.appending(path: "legacy.json"))
        let decodedLegacy = try #require(try legacyStore.load(accountID: "acct-legacy", applicationID: "app-legacy"))
        #expect(decodedLegacy.hasAmbiguousOutcome == false)
        #expect(decodedLegacy.request == nil)

        // #13 Default initializer without pendingStore keeps in-memory pending key across identical ambiguous attempts.
        let memTransport = ScriptedAgentTransport()
        memTransport.createHandler = { _, _ in
            throw AgentError(code: .upstreamError, message: "drop", retryable: true, origin: .clientTransport)
        }
        let memCoord = ManagedAgentCoordinator(account: MockAgentAccountContext(transport: memTransport))
        await #expect(throws: AgentError.self) {
            try await memCoord.startTask(projectID: projectP, files: [:], capability: .generateOutline, goal: "Same", chapterPath: nil)
        }
        await #expect(throws: AgentError.self) {
            try await memCoord.startTask(projectID: projectP, files: [:], capability: .generateOutline, goal: "Same", chapterPath: nil)
        }
        let memKeys = memTransport.snapshotKeys()
        #expect(memKeys.count == 2)
        #expect(memKeys[0] == memKeys[1])

        // #4 Unassociated active task never binds unidentified pending request.
        let store4 = FileAgentPendingRequestStore(fileURL: studio.directories.support.appending(path: "store4.json"))
        let transport4 = ScriptedAgentTransport()
        let pending4 = AgentPendingRequest(
            idempotencyKey: "k-unid",
            requestFingerprint: "fp-unid",
            accountID: "acct-a",
            applicationID: "advjs-studio-ios",
            projectID: projectP,
            projectRevision: "rev-original",
            capability: .generateOutline,
            status: .reconcileRequired,
            hasAmbiguousOutcome: true
        )
        try store4.save(pending4)
        transport4.getPointsHandler = {
            ManagedAgentPointsAccount(availableMicroPoints: 500, reservedMicroPoints: 100, chargedMicroPoints: 0, activeTask: "task_other_rev", activeReservationCount: 1)
        }
        transport4.getTaskHandler = { id in
            AgentTaskSnapshot(
                protocolVersion: 1,
                applicationId: "advjs-studio-ios",
                taskId: id,
                capability: .generateOutline,
                status: .running,
                billingStatus: .reserved,
                projectId: projectP.uuidString,
                projectRevision: "rev-different",
                streamText: "other",
                streamRevision: 1,
                reservedMicroPoints: 100,
                points: AgentPointsSummary(reservedMicroPoints: 100, chargedMicroPoints: 0),
                createdAt: 1,
                updatedAt: 2
            )
        }
        let coord4 = ManagedAgentCoordinator(account: MockAgentAccountContext(transport: transport4), pendingStore: store4)
        await coord4.reconcileActiveTask()
        #expect(coord4.pendingRequest?.taskId == nil)
        #expect(coord4.pendingRequest?.idempotencyKey == "k-unid")
        #expect(coord4.activeTask?.taskId == "task_other_rev")

        // #5 SSE terminal settled snapshot does NOT clear pending using cached account.points when fresh refresh fails.
        let store5 = FileAgentPendingRequestStore(fileURL: studio.directories.support.appending(path: "store5.json"))
        let transport5 = ScriptedAgentTransport()
        let account5 = MockAgentAccountContext(
            points: ManagedAgentPointsAccount(availableMicroPoints: 1000, reservedMicroPoints: 0, chargedMicroPoints: 0, activeTask: nil, activeReservationCount: 0),
            transport: transport5
        )
        account5.refreshHandler = { nil }
        transport5.createHandler = { _, _ in
            CreateTaskResponse(taskId: "task_sse_term", status: .queued, reservedMicroPoints: 100, eventsUrl: "/v2/ai/apps/advjs-studio-ios/tasks/task_sse_term/events")
        }
        transport5.getTaskHandler = { id in
            makeSnapshot(taskId: id, projectId: projectP.uuidString, status: .completed, billingStatus: .settled, streamText: "done", streamRevision: 2)
        }
        transport5.streamHandler = { _, _, _ in
            AsyncThrowingStream { continuation in
                continuation.yield(AgentEventEnvelope(
                    id: "evt:term",
                    cursor: "v2:1:4",
                    event: .stateSnapshot(task: makeSnapshot(taskId: "task_sse_term", projectId: projectP.uuidString, status: .completed, billingStatus: .settled, streamText: "done", streamRevision: 2)),
                    sseEventID: "v2:1:4"
                ))
                continuation.finish()
            }
        }
        let coord5 = ManagedAgentCoordinator(account: account5, pendingStore: store5)
        try await coord5.startTask(projectID: projectP, files: [:], capability: .generateOutline, goal: "SSE term", chapterPath: nil)
        try await Task.sleep(for: .milliseconds(50))
        #expect(coord5.pendingRequest?.taskId == "task_sse_term")

        // #6 Immutable expectedProjectID rejects project Q after project_unavailable + invalid ID.
        // #11 Same-revision recovery snapshot with insufficient UTF-16 length preserves prior cursor.
        // #15 Same-revision reconcile_required does not replace settled; rejected snapshots do not pollute history.
        let store6 = FileAgentPendingRequestStore(fileURL: studio.directories.support.appending(path: "store6.json"))
        let transport6 = ScriptedAgentTransport()
        transport6.createHandler = { _, _ in
            CreateTaskResponse(taskId: "task_p", status: .queued, reservedMicroPoints: 100, eventsUrl: "/v2/ai/apps/advjs-studio-ios/tasks/task_p/events")
        }
        transport6.getTaskHandler = { id in
            makeSnapshot(taskId: id, projectId: "project_unavailable", status: .running, billingStatus: .reserved, streamText: "abc", streamRevision: 3)
        }
        transport6.streamHandler = { _, _, _ in
            AsyncThrowingStream { continuation in
                continuation.yield(AgentEventEnvelope(id: "e1", cursor: "v2:3:3", event: .stateSnapshot(task: makeSnapshot(taskId: "task_p", projectId: projectP.uuidString, status: .running, billingStatus: .reserved, streamText: "abc", streamRevision: 3)), sseEventID: "v2:3:3"))
                continuation.yield(AgentEventEnvelope(id: "e2", cursor: "v2:3:3", event: .stateSnapshot(task: makeSnapshot(taskId: "task_p", projectId: "project_unavailable", status: .running, billingStatus: .reserved, streamText: "abc", streamRevision: 3)), sseEventID: "v2:3:3"))
                continuation.yield(AgentEventEnvelope(id: "e3", cursor: "v2:3:3", event: .stateSnapshot(task: makeSnapshot(taskId: "task_p", projectId: "invalid-id", status: .running, billingStatus: .reserved, streamText: "abc", streamRevision: 4)), sseEventID: "v2:3:3"))
                continuation.yield(AgentEventEnvelope(id: "e4", cursor: "v2:4:3", event: .stateSnapshot(task: makeSnapshot(taskId: "task_p", projectId: projectQ.uuidString, status: .running, billingStatus: .reserved, streamText: "abc", streamRevision: 5)), sseEventID: "v2:4:3"))
                continuation.yield(AgentEventEnvelope(id: "e5", cursor: "v2:4:9", event: .textDelta(taskId: "task_p", delta: "z", offset: 9), sseEventID: "v2:4:9"))
                // Keep open briefly
            }
        }
        let coord6 = ManagedAgentCoordinator(account: MockAgentAccountContext(transport: transport6), pendingStore: store6)
        try await coord6.startTask(projectID: projectP, files: [:], capability: .generateOutline, goal: "Proj P", chapterPath: nil)
        try await Task.sleep(for: .milliseconds(60))
        #expect(coord6.activeTask?.expectedProjectID == projectP)
        #expect(coord6.activeTask?.projectID == nil)
        #expect(coord6.activeTask?.cursor == "v2:3:3")
        #expect(coord6.taskHistory.allSatisfy { $0.projectId != projectQ.uuidString })

        // #15 Same-revision reconcile_required must not replace settled snapshot.
        let transport15 = ScriptedAgentTransport()
        transport15.createHandler = { _, _ in
            CreateTaskResponse(taskId: "task_15", status: .queued, reservedMicroPoints: 100, eventsUrl: "/v2/ai/apps/advjs-studio-ios/tasks/task_15/events")
        }
        transport15.getTaskHandler = { id in
            makeSnapshot(taskId: id, projectId: projectP.uuidString, status: .reconcileRequired, billingStatus: .reconcileRequired, streamText: "done", streamRevision: 3)
        }
        transport15.streamHandler = { _, _, _ in
            AsyncThrowingStream { continuation in
                continuation.yield(AgentEventEnvelope(id: "e1", cursor: "v2:3:4", event: .stateSnapshot(task: makeSnapshot(taskId: "task_15", projectId: projectP.uuidString, status: .completed, billingStatus: .settled, streamText: "done", streamRevision: 3)), sseEventID: "v2:3:4"))
                continuation.yield(AgentEventEnvelope(id: "e2", cursor: "v2:3:5", event: .stateSnapshot(task: makeSnapshot(taskId: "task_15", projectId: projectP.uuidString, status: .reconcileRequired, billingStatus: .reconcileRequired, streamText: "done", streamRevision: 3)), sseEventID: "v2:3:5"))
                continuation.finish()
            }
        }
        let coord15 = ManagedAgentCoordinator(account: MockAgentAccountContext(transport: transport15))
        try await coord15.startTask(projectID: projectP, files: [:], capability: .generateOutline, goal: "Order", chapterPath: nil)
        try await Task.sleep(for: .milliseconds(50))
        #expect(coord15.activeTask?.status == .completed)
        #expect(coord15.activeTask?.billingStatus == .settled)
        #expect(coord15.activeTask?.cursor == "v2:3:4")
        #expect(coord15.taskHistory.allSatisfy { $0.billingStatus != .reconcileRequired })

        // #14 Nonterminal cancel ack keeps observing until terminal state.
        let transport14 = ScriptedAgentTransport()
        final class PollState: @unchecked Sendable {
            private let lock = NSLock()
            var gets = 0
            func next() -> Int { lock.withLock { gets += 1; return gets } }
            func count() -> Int { lock.withLock { gets } }
        }
        let pollState = PollState()
        transport14.createHandler = { _, _ in
            CreateTaskResponse(taskId: "task_nc", status: .queued, reservedMicroPoints: 100, eventsUrl: "/v2/ai/apps/advjs-studio-ios/tasks/task_nc/events")
        }
        transport14.cancelHandler = { id in
            makeSnapshot(taskId: id, projectId: projectP.uuidString, status: .running, billingStatus: .reserved, streamText: "cancelling", streamRevision: 1)
        }
        transport14.getTaskHandler = { id in
            let n = pollState.next()
            return makeSnapshot(taskId: id, projectId: projectP.uuidString, status: n >= 1 ? .cancelled : .running, billingStatus: n >= 1 ? .released : .reserved, streamText: "done", streamRevision: 2)
        }
        transport14.streamHandler = { _, _, _ in
            AsyncThrowingStream { $0.finish() }
        }
        let coord14 = ManagedAgentCoordinator(account: MockAgentAccountContext(transport: transport14))
        try await coord14.startTask(projectID: projectP, files: [:], capability: .generateOutline, goal: "Nonterm cancel", chapterPath: nil)
        try await Task.sleep(for: .milliseconds(20))
        await coord14.cancelActiveTask()
        try await Task.sleep(for: .milliseconds(80))
        #expect(pollState.count() >= 1)
        #expect(coord14.activeTask?.status == .cancelled)
        #expect(coord14.activeTask?.billingStatus == .released)

        // #7 Cancel invalidates overlapping recovery and blocks reattaching stream on rejected snapshot.
        final class CancelGate<T>: @unchecked Sendable {
            private let lock = NSLock()
            private var value: T
            init(_ value: T) { self.value = value }
            func get() -> T { lock.withLock { value } }
            func set(_ next: T) { lock.withLock { value = next } }
        }
        let transport7 = ScriptedAgentTransport()
        let cancelEntered = AsyncStream<Void>.makeStream()
        let releaseCancel = CancelGate<CheckedContinuation<AgentTaskSnapshot, Error>?>(nil)
        transport7.createHandler = { _, _ in
            CreateTaskResponse(taskId: "task_7", status: .queued, reservedMicroPoints: 100, eventsUrl: "/v2/ai/apps/advjs-studio-ios/tasks/task_7/events")
        }
        transport7.cancelHandler = { id in
            cancelEntered.continuation.yield()
            return try await withCheckedThrowingContinuation { cont in
                releaseCancel.set(cont)
            }
        }
        transport7.getTaskHandler = { id in
            makeSnapshot(taskId: id, projectId: projectP.uuidString, status: .running, billingStatus: .reserved, streamText: "stale running", streamRevision: 1)
        }
        transport7.streamHandler = { _, _, _ in
            AsyncThrowingStream { _ in }
        }
        let coord7 = ManagedAgentCoordinator(account: MockAgentAccountContext(transport: transport7))
        try await coord7.startTask(projectID: projectP, files: [:], capability: .generateOutline, goal: "Cancel race", chapterPath: nil)
        try await Task.sleep(for: .milliseconds(20))
        let cancelOp = Task { await coord7.cancelActiveTask() }
        var cancelIter = cancelEntered.stream.makeAsyncIterator()
        _ = await cancelIter.next()
        // Attempt overlapping reconciliation while cancel RPC is suspended.
        await coord7.reconcileActiveTask()
        releaseCancel.get()?.resume(returning: makeSnapshot(taskId: "task_7", projectId: projectP.uuidString, status: .cancelled, billingStatus: .released, streamText: "", streamRevision: 2))
        await cancelOp.value
        #expect(coord7.activeTask?.status == .cancelled)
        #expect(coord7.activeTask?.isStreaming == false)
        #expect(transport7.snapshotStreamCalls().count == 1)
    }
}
