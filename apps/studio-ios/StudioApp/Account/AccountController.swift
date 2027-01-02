import Foundation
import Network
import Observation
import os
import StudioKit
import UIKit
import YunleAuth

private let accountAuthLog = Logger(subsystem: "org.advjs.studio", category: "auth")

@MainActor
@Observable
final class AccountController: AgentAccountContext {
    let account: YunleAccount
    let agentTransport: any AgentTransport
    let cloudAssets: any CloudAssetsService
    let studioLibrary: StudioLibraryClient?
    let cloudSync: CloudSyncEngine
    let community: any CommunityService
    let isUITestMode: Bool

    private(set) var state: AccountState = .signedOut
    private(set) var points: ManagedAgentPointsAccount?
    private(set) var isRefreshingPoints = false
    private(set) var isOnline = true

    @ObservationIgnored var onBecameOnline: (() -> Void)?
    @ObservationIgnored var onAccountChanged: (() -> Void)?
    @ObservationIgnored private var accountGeneration = 0
    @ObservationIgnored private let webAuth = YunleWebAuthentication()
    @ObservationIgnored private let monitor = NWPathMonitor()
    @ObservationIgnored private var monitorStarted = false

    init(directories: StudioDirectories, arguments: [String] = ProcessInfo.processInfo.arguments) {
        let config = SSOConfiguration.studioProduction()
        let isUITesting = arguments.contains("-studioUITesting")
        let useMocks = isUITesting && arguments.contains("-studioMockAccount")
        self.isUITestMode = useMocks
        let library: StudioLibraryClient?
        if useMocks {
            library = nil
        }
        else {
            #if DEBUG
            if let override = ProcessInfo.processInfo.environment["ADVJS_STUDIO_API_ORIGIN"] {
                // A malformed local setting must never send test data to production.
                library = StudioLibraryClient(localOrigin: override, ephemeral: isUITesting)
            }
            else {
                library = .production(ephemeral: isUITesting)
            }
            #else
            library = .production()
            #endif
        }
        self.studioLibrary = library

        if useMocks {
            let mockSession = IdentitySession(
                accessToken: "mock-access-token",
                refreshToken: "mock-refresh-token",
                expiresAt: .now.addingTimeInterval(3600),
                subject: "uid_mock_creator",
                profile: AccountProfile(
                    uid: "uid_mock_creator",
                    displayName: "Yunle Creator",
                    phoneNumber: "+86 138****0000",
                    accountStatus: "active"
                )
            )
            let vault = InMemorySessionVault(initialSession: mockSession)
            let mockAccount = YunleAccount(configuration: config, vault: vault)
            let mockAgent = UITestMockAgentTransport(
                simulateTransientDisconnect: arguments.contains("-studioMockAgentDisconnect")
            )
            let mockAssets = UITestMockCloudAssetsService(
                simulateConflict: arguments.contains("-studioMockCloudConflict")
            )
            self.account = mockAccount
            self.agentTransport = mockAgent
            self.cloudAssets = mockAssets
            self.cloudSync = CloudSyncEngine(assets: mockAssets, directories: directories)
            self.community = UITestMockCommunityService(isSignedIn: true)
        }
        else {
            // The private Studio library grant cannot be used for AI or community requests.
            let vault: any SessionVault = isUITesting || library != nil ? InMemorySessionVault() : KeychainVault(configuration: config)
            let realAccount = YunleAccount(configuration: config, vault: vault)
            let client = ManagedAgentClient(
                baseURL: config.aiBaseURL,
                protocolMode: .v2(applicationId: config.aiApplicationID),
                accessTokenProvider: { [realAccount] in
                    try await realAccount.validAccessToken()
                }
            )
            let assets: any CloudAssetsService
            if let library { assets = library }
            else { assets = ManagedCloudAssetsClient(account: realAccount) }
            self.account = realAccount
            self.agentTransport = client
            self.cloudAssets = assets
            self.cloudSync = CloudSyncEngine(assets: assets, directories: directories)
            self.community = isUITesting
                ? UITestMockCommunityService(isSignedIn: false)
                : ManagedCommunityService(account: realAccount, configuration: config)
        }

        startPathMonitor()
    }

    var isSignedIn: Bool {
        if case .signedIn = state { return true }
        return false
    }

    var profile: AccountProfile? {
        if case .signedIn(let profile) = state { return profile }
        return nil
    }

    var accountID: String? {
        profile?.uid
    }

    var accountClient: YunleAccountClient? {
        studioLibrary?.accountClient
    }

    var applicationID: String {
        account.configuration.aiApplicationID
    }

    func restore() async {
        let startGeneration = accountGeneration
        let previousUID = profile?.uid
        let wasSignedIn = isSignedIn
        do {
            let restored = try await restoreAccount()
            guard startGeneration == accountGeneration else { return }
            state = restored
            if previousUID != profile?.uid || wasSignedIn != isSignedIn {
                accountGeneration += 1
                points = nil
                onAccountChanged?()
            }
            if isSignedIn {
                await refreshPoints()
            }
        }
        catch {
            guard startGeneration == accountGeneration else { return }
            let changed = wasSignedIn || previousUID != nil
            state = .signedOut
            points = nil
            if changed {
                accountGeneration += 1
                onAccountChanged?()
            }
        }
    }

    private func restoreAccount() async throws -> AccountState {
        if let studioLibrary { return try await studioLibrary.restoreSession() }
        return try await account.restoreSession()
    }

    private func authenticate(switchAccount: Bool) async throws -> AccountProfile {
        if let studioLibrary { return try await studioLibrary.signIn(switchAccount: switchAccount) }
        let transaction = try await account.beginSignIn()
        let callbackURL = try await webAuth.authenticate(transaction)
        accountAuthLog.info("sso.web_auth.callback")
        return try await account.completeSignIn(callbackURL: callbackURL, transaction: transaction)
    }

    func signIn(switchAccount: Bool = false) async throws {
        guard state != .signingIn else { return }
        let previousUID = profile?.uid
        accountGeneration += 1
        let startGeneration = accountGeneration
        state = .signingIn
        do {
            let profile = try await authenticate(switchAccount: switchAccount)
            guard startGeneration == accountGeneration else { return }
            state = .signedIn(profile)
            if previousUID != profile.uid {
                accountGeneration += 1
                points = nil
                onAccountChanged?()
            }
            await refreshPoints()
        }
        catch IdentityError.cancelled {
            accountAuthLog.info("sso.cancelled")
            guard startGeneration == accountGeneration else { return }
            let restored = (try? await restoreAccount()) ?? .signedOut
            guard startGeneration == accountGeneration else { return }
            state = restored
            if previousUID != profile?.uid {
                accountGeneration += 1
                points = nil
                onAccountChanged?()
            }
        }
        catch {
            accountAuthLog.error("sso.failed stage=controller type=\(String(describing: type(of: error)), privacy: .public)")
            if studioLibrary == nil { await account.cancelSignIn() }
            guard startGeneration == accountGeneration else { throw error }
            state = .expired(error.localizedDescription)
            points = nil
            accountGeneration += 1
            onAccountChanged?()
            throw error
        }
    }

    func refreshProfile() async throws {
        let startGeneration = accountGeneration
        let expectedUID = profile?.uid
        do {
            let profile: AccountProfile
            if let studioLibrary { profile = try await studioLibrary.refreshProfile() }
            else { profile = try await account.refreshProfile() }
            guard startGeneration == accountGeneration else { return }
            state = .signedIn(profile)
            if expectedUID != profile.uid {
                accountGeneration += 1
                points = nil
                onAccountChanged?()
            }
        }
        catch IdentityError.sessionExpired, IdentityError.unauthorized {
            guard startGeneration == accountGeneration else { throw IdentityError.sessionExpired }
            state = .expired(IdentityError.sessionExpired.localizedDescription)
            points = nil
            accountGeneration += 1
            onAccountChanged?()
            throw IdentityError.sessionExpired
        }
    }

    @discardableResult
    func refreshPoints() async -> ManagedAgentPointsAccount? {
        guard isSignedIn, studioLibrary == nil else {
            points = nil
            return nil
        }
        let startGeneration = accountGeneration
        let expectedUID = profile?.uid
        isRefreshingPoints = true
        defer {
            if startGeneration == accountGeneration {
                isRefreshingPoints = false
            }
        }
        do {
            let fetched = try await agentTransport.getPoints()
            guard startGeneration == accountGeneration,
                  isSignedIn,
                  profile?.uid == expectedUID
            else {
                return nil
            }
            points = fetched
            return fetched
        }
        catch let agentError as AgentError where agentError.code == .unauthenticated {
            guard startGeneration == accountGeneration, profile?.uid == expectedUID else { return nil }
            state = .expired(agentError.message)
            points = nil
            accountGeneration += 1
            onAccountChanged?()
            return nil
        }
        catch {
            // Return nil on failure so callers never confuse stale cached points with fresh data.
            return nil
        }
    }

    func markExpired(_ message: String?) {
        state = .expired(message)
        points = nil
        accountGeneration += 1
        onAccountChanged?()
    }

    func signOut() async throws {
        accountGeneration += 1
        state = .signedOut
        points = nil
        onAccountChanged?()
        if let studioLibrary { await studioLibrary.signOut() }
        else { _ = try await account.signOut() }
    }

    private func startPathMonitor() {
        guard !monitorStarted else { return }
        monitorStarted = true
        monitor.pathUpdateHandler = { [weak self] path in
            let online = path.status == .satisfied
            Task { @MainActor [weak self] in
                guard let self else { return }
                let wasOffline = !self.isOnline
                self.isOnline = online
                if online, wasOffline {
                    await self.refreshPoints()
                    self.onBecameOnline?()
                }
            }
        }
        monitor.start(queue: DispatchQueue(label: "org.advjs.studio.network-monitor"))
    }
}

// MARK: - Deterministic UI-Test Mocks

private nonisolated final class UITestMockAgentTransport: AgentTransport, @unchecked Sendable {
    private let lock = NSLock()
    private let simulateTransientDisconnect: Bool
    private var streamAttempt = 0
    private var lastGoal = "Outline"
    private var lastProjectId = "ui-test"
    private var lastProjectRevision = "ui-test"
    private var hasCreatedTask = false
    private var taskStatus: AgentTaskStatus = .queued
    private var availablePoints = 2_500_000
    private var reservedPoints = 0
    private var chargedPoints = 120_000

    init(simulateTransientDisconnect: Bool) {
        self.simulateTransientDisconnect = simulateTransientDisconnect
    }

    func createTask(_ request: CreateTaskRequest, idempotencyKey: String) async throws -> CreateTaskResponse {
        lock.withLock {
            if case .string(let hint) = request.input["hint"] {
                lastGoal = hint
            }
            else if case .string(let premise) = request.input["premise"] {
                lastGoal = premise
            }
            lastProjectId = request.project.id
            lastProjectRevision = request.project.revision
            hasCreatedTask = true
            taskStatus = .queued
            reservedPoints = 12_000
            availablePoints = max(0, availablePoints - 12_000)
        }
        return CreateTaskResponse(
            taskId: "task_ui_001",
            status: .queued,
            reservedMicroPoints: 12_000,
            eventsUrl: "/v1/tasks/task_ui_001/events"
        )
    }

    func getTask(taskId: String) async throws -> AgentTaskSnapshot {
        let (goal, status) = lock.withLock { (lastGoal, taskStatus) }
        return makeSnapshot(taskId: taskId, status: status, goal: goal)
    }

    func cancelTask(taskId: String) async throws -> AgentTaskSnapshot {
        let goal = lock.withLock {
            taskStatus = .cancelled
            availablePoints += reservedPoints
            reservedPoints = 0
            return lastGoal
        }
        return makeSnapshot(taskId: taskId, status: .cancelled, goal: goal)
    }

    func getPoints() async throws -> ManagedAgentPointsAccount {
        lock.withLock {
            ManagedAgentPointsAccount(
                availableMicroPoints: availablePoints,
                reservedMicroPoints: reservedPoints,
                chargedMicroPoints: chargedPoints,
                activeTask: (hasCreatedTask && taskStatus.isActive) ? "task_ui_001" : nil,
                activeReservationCount: reservedPoints > 0 ? 1 : 0
            )
        }
    }

    func streamEvents(
        eventsURL: String,
        cursor: String?,
        lastEventID: String?
    ) -> AsyncThrowingStream<AgentEventEnvelope, Error> {
        let attempt = lock.withLock {
            streamAttempt += 1
            return streamAttempt
        }
        let (goal, projectRevision) = lock.withLock { (lastGoal, lastProjectRevision) }
        let shouldDropFirstAttempt = simulateTransientDisconnect && attempt == 1

        return AsyncThrowingStream { continuation in
            Task {
                if shouldDropFirstAttempt {
                    self.lock.withLock { self.taskStatus = .running }
                    continuation.yield(
                        AgentEventEnvelope(
                            id: "evt_1",
                            cursor: "1:0",
                            event: .runStarted(taskId: "task_ui_001")
                        )
                    )
                    continuation.yield(
                        AgentEventEnvelope(
                            id: "evt_2",
                            cursor: "2:24",
                            event: .textDelta(taskId: "task_ui_001", delta: "# Draft: \(goal)\n", offset: 0)
                        )
                    )
                    continuation.finish(
                        throwing: AgentError(code: .upstreamError, message: "Simulated connection drop", retryable: true)
                    )
                    return
                }

                if cursor == nil {
                    continuation.yield(
                        AgentEventEnvelope(
                            id: "evt_1",
                            cursor: "1:0",
                            event: .runStarted(taskId: "task_ui_001")
                        )
                    )
                    continuation.yield(
                        AgentEventEnvelope(
                            id: "evt_2",
                            cursor: "2:24",
                            event: .textDelta(taskId: "task_ui_001", delta: "# Draft: \(goal)\n", offset: 0)
                        )
                    )
                }

                let proposal = AgentProposal(
                    summary: "AI Outline Update (\(goal))",
                    projectRevision: projectRevision,
                    patches: [
                        .rawText(
                            path: "adv/outline.md",
                            content: "# Story Outline — \(goal)\n\n## Scene 1\nThe studio lights come alive.\n"
                        ),
                    ],
                    diagnostics: []
                )
                continuation.yield(
                    AgentEventEnvelope(
                        id: "evt_3",
                        cursor: "3:40",
                        event: .proposalReady(taskId: "task_ui_001", proposal: proposal)
                    )
                )
                continuation.yield(
                    AgentEventEnvelope(
                        id: "evt_4",
                        cursor: "4:40",
                        event: .usageSettled(
                            taskId: "task_ui_001",
                            usage: AgentUsageSummary(
                                inputTokens: 640,
                                outputTokens: 180,
                                totalTokens: 820,
                                providerCostMicroCny: 6_000,
                                chargedMicroPoints: 6_000
                            )
                        )
                    )
                )
                self.lock.withLock {
                    self.taskStatus = .completed
                    self.reservedPoints = 0
                    self.chargedPoints += 6_000
                    self.availablePoints += 6_000 // release unused half of 12,000 reservation
                }
                continuation.yield(
                    AgentEventEnvelope(
                        id: "evt_5",
                        cursor: "5:40",
                        event: .runFinished(taskId: "task_ui_001")
                    )
                )
                continuation.finish()
            }
        }
    }

    private func makeSnapshot(taskId: String, status: AgentTaskStatus, goal: String) -> AgentTaskSnapshot {
        let (projectId, projectRevision) = lock.withLock { (lastProjectId, lastProjectRevision) }
        return AgentTaskSnapshot(
            taskId: taskId,
            capability: .generateOutline,
            status: status,
            billingStatus: status == .completed ? .settled : status == .cancelled ? .released : .reserved,
            projectId: projectId,
            projectRevision: projectRevision,
            streamText: "# Draft: \(goal)\n",
            streamRevision: 2,
            reservedMicroPoints: 12_000,
            proposal: status == .completed
                ? AgentProposal(
                    summary: "AI Outline Update (\(goal))",
                    projectRevision: projectRevision,
                    patches: [
                        .rawText(
                            path: "adv/outline.md",
                            content: "# Story Outline — \(goal)\n\n## Scene 1\nThe studio lights come alive.\n"
                        ),
                    ],
                    diagnostics: []
                )
                : nil,
            usage: nil,
            points: AgentPointsSummary(
                reservedMicroPoints: status.isActive ? 12_000 : 0,
                chargedMicroPoints: status == .completed ? 6_000 : 0
            ),
            createdAt: 1_786_698_000_000,
            updatedAt: 1_786_698_005_000
        )
    }
}

private nonisolated final class UITestMockCloudAssetsService: CloudAssetsService, @unchecked Sendable {
    private let lock = NSLock()
    private let simulateConflict: Bool
    private var listCallCount = 0
    private var storage: [String: (data: Data, modifiedISO: String, contentType: String)] = [:]

    init(simulateConflict: Bool) {
        self.simulateConflict = simulateConflict
    }

    func health() async throws -> CloudAssetsHealth {
        CloudAssetsHealth(bucket: "yunlefun-advjs-prod", region: "ap-shanghai")
    }

    func listFiles(prefix: String) async throws -> [CloudFileInfo] {
        lock.withLock {
            listCallCount += 1
            if simulateConflict, listCallCount >= 2 {
                // On subsequent sync after baseline is established, simulate a newer remote edit on README.md.
                let future = ISO8601DateFormatter().string(from: Date.now.addingTimeInterval(600))
                let conflictKey = prefix.hasSuffix("/") ? "\(prefix)README.md" : "\(prefix)/README.md"
                storage[conflictKey] = (
                    data: Data("# Cloud Version\nRemote edit from Web Studio.\n".utf8),
                    modifiedISO: future,
                    contentType: "text/markdown; charset=utf-8"
                )
            }
            return storage.keys
                .filter { $0.hasPrefix(prefix) }
                .sorted()
                .compactMap { key -> CloudFileInfo? in
                    guard let entry = storage[key] else { return nil }
                    return CloudFileInfo(
                        contentType: entry.contentType,
                        key: key,
                        lastModified: entry.modifiedISO,
                        size: entry.data.count
                    )
                }
        }
    }

    func upload(key: String, data: Data, contentType: String) async throws -> CloudAssetPublishResult {
        let nowISO = ISO8601DateFormatter().string(from: Date.now)
        lock.withLock {
            storage[key] = (data: data, modifiedISO: nowISO, contentType: contentType)
        }
        return CloudAssetPublishResult(key: key, assetID: "ast_mock_\(storage.count)", bytes: data.count, contentType: contentType)
    }

    func download(key: String) async throws -> Data {
        try lock.withLock {
            guard let entry = storage[key] else {
                throw CloudSyncError.downloadFailed("Missing mock cloud key: \(key)")
            }
            return entry.data
        }
    }

    func deleteAsset(key: String) async throws {
        _ = lock.withLock {
            storage.removeValue(forKey: key)
        }
    }
}

private nonisolated final class UITestMockCommunityService: CommunityService, @unchecked Sendable {
    private let lock = NSLock()
    private let isSignedIn: Bool
    private var following = false
    private var reviews: [MarketplaceReview] = [
        MarketplaceReview(
            id: "rev_1",
            marketId: "market_lighthouse",
            reviewerId: "uid_reader_1",
            reviewerName: "Harbor Reader",
            rating: 5,
            comment: "Clean branching and atmospheric audio.",
            likes: 4,
            createdAt: Date(timeIntervalSince1970: 1_796_000_000)
        ),
    ]
    private var portfolio: [PortfolioEntry] = [
        PortfolioEntry(
            id: "port_lighthouse",
            projectId: "lighthouse",
            name: "Harbor Lighthouse",
            summary: "Rainy harbor mystery fixture.",
            isPublished: true,
            stats: MarketplaceStats(chapters: 2, characters: 1, scenes: 1)
        ),
    ]
    private var notifications: [StudioNotificationItem] = [
        StudioNotificationItem(
            id: "notif_1",
            kind: .followReceived,
            actorName: "Harbor Reader",
            isRead: false,
            createdAt: Date(timeIntervalSince1970: 1_796_200_000)
        ),
    ]

    private let catalog: [MarketplaceWork] = [
        MarketplaceWork(
            id: "market_lighthouse",
            projectId: "lighthouse",
            ownerId: "uid_mock_creator",
            authorName: "Yunle Creator",
            name: "Harbor Lighthouse",
            summary: "An atmospheric mystery under the harbor lantern.",
            tags: ["mystery", "harbor"],
            genre: .mystery,
            style: .painterly,
            duration: .medium,
            featured: true,
            stats: MarketplaceStats(chapters: 3, characters: 4, scenes: 5),
            downloads: 128,
            ratingSum: 15,
            ratingCount: 3,
            version: "1.2.0",
            updatedAt: Date(timeIntervalSince1970: 1_796_400_000)
        ),
        MarketplaceWork(
            id: "market_rooftop",
            projectId: "school-romance",
            ownerId: "uid_alice",
            authorName: "Alice",
            name: "Sakura Rooftop",
            summary: "Afternoon breeze after class.",
            tags: ["romance", "school"],
            genre: .romance,
            style: .anime,
            duration: .short,
            featured: false,
            stats: MarketplaceStats(chapters: 2, characters: 3, scenes: 2),
            downloads: 64,
            ratingSum: 9,
            ratingCount: 2,
            version: "1.0.0",
            updatedAt: Date(timeIntervalSince1970: 1_796_100_000)
        ),
    ]

    init(isSignedIn: Bool) {
        self.isSignedIn = isSignedIn
    }

    func listMarketplace(filter: CommunityMarketplaceFilter) async throws -> [MarketplaceWork] {
        ManagedCommunityService.applyFilter(filter, to: catalog)
    }

    func listReviews(marketId: String) async throws -> [MarketplaceReview] {
        lock.withLock { reviews.filter { $0.marketId == marketId } }
    }

    func resolveShortLink(code: String) async throws -> ShortLinkResult {
        guard StudioCanonicalLinks.isSafeSegment(code) else {
            throw CommunityServiceError.invalidShortCode
        }
        let target = StudioCanonicalLinks.projectShareURL(projectID: "lighthouse")!
        return ShortLinkResult(
            code: code,
            url: StudioCanonicalLinks.shortLinkURL(code: code)!,
            targetURL: target
        )
    }

    func createShortLink(projectId: String, targetURL: URL) async throws -> ShortLinkResult {
        guard isSignedIn else {
            throw CommunityServiceError.signInRequired("create a short link")
        }
        let code = "sh_\(projectId.prefix(6))"
        return ShortLinkResult(
            code: code,
            url: StudioCanonicalLinks.shortLinkURL(code: code)!,
            targetURL: targetURL
        )
    }

    func fetchCreatorProfile(uid: String) async throws -> CreatorProfile {
        let works = catalog.filter { $0.ownerId == uid }
        let name = works.first?.authorName ?? (uid == "uid_mock_creator" ? "Yunle Creator" : uid)
        let isFollowing = lock.withLock { following }
        return CreatorProfile(
            uid: uid,
            displayName: name,
            bio: "Visual novel creator on ADV.JS Studio.",
            works: works,
            followerCount: isFollowing ? 19 : 18,
            followingCount: 4,
            isFollowing: isFollowing
        )
    }

    func toggleFollow(uid: String) async throws -> Bool {
        guard isSignedIn else {
            throw CommunityServiceError.signInRequired("follow creators")
        }
        return lock.withLock {
            following.toggle()
            return following
        }
    }

    func submitReview(marketId: String, rating: Int, comment: String) async throws -> MarketplaceReview {
        guard isSignedIn else {
            throw CommunityServiceError.signInRequired("submit a review")
        }
        let created = MarketplaceReview(
            id: "rev_\(UUID().uuidString.prefix(6))",
            marketId: marketId,
            reviewerId: "uid_mock_creator",
            reviewerName: "Yunle Creator",
            rating: rating,
            comment: comment,
            likes: 0,
            createdAt: .now
        )
        lock.withLock { reviews.insert(created, at: 0) }
        return created
    }

    func reportWork(marketId: String, reason: ReportReason, details: String) async throws {
        guard isSignedIn else {
            throw CommunityServiceError.signInRequired("report a work")
        }
    }

    func publishWork(_ request: CommunityPublishRequest) async throws -> MarketplaceWork {
        guard isSignedIn else {
            throw CommunityServiceError.signInRequired("publish to the marketplace")
        }
        return MarketplaceWork(
            id: "market_\(request.projectId)",
            projectId: request.projectId,
            ownerId: "uid_mock_creator",
            authorName: "Yunle Creator",
            name: request.name,
            summary: request.summary,
            tags: request.tags,
            genre: request.genre,
            style: request.style,
            duration: request.duration,
            stats: request.stats
        )
    }

    func fetchPortfolio() async throws -> [PortfolioEntry] {
        guard isSignedIn else {
            throw CommunityServiceError.signInRequired("view your cloud portfolio")
        }
        return lock.withLock { portfolio }
    }

    func togglePortfolioVisibility(id: String) async throws -> PortfolioEntry {
        guard isSignedIn else {
            throw CommunityServiceError.signInRequired("change portfolio visibility")
        }
        return try lock.withLock {
            guard let index = portfolio.firstIndex(where: { $0.id == id }) else {
                throw CommunityServiceError.notFound("Portfolio entry")
            }
            let current = portfolio[index]
            let updated = PortfolioEntry(
                id: current.id,
                projectId: current.projectId,
                name: current.name,
                summary: current.summary,
                isPublished: !current.isPublished,
                stats: current.stats,
                updatedAt: .now
            )
            portfolio[index] = updated
            return updated
        }
    }

    func fetchNotifications() async throws -> [StudioNotificationItem] {
        guard isSignedIn else {
            throw CommunityServiceError.signInRequired("load notifications")
        }
        return lock.withLock { notifications }
    }

    func markAllNotificationsRead() async throws {
        guard isSignedIn else {
            throw CommunityServiceError.signInRequired("mark notifications read")
        }
        lock.withLock {
            notifications = notifications.map { item in
                var copy = item
                copy.isRead = true
                return copy
            }
        }
    }

    func fetchAnalytics() async throws -> CreatorAnalyticsSummary {
        guard isSignedIn else {
            throw CommunityServiceError.signInRequired("view creator analytics")
        }
        let works = catalog.filter { $0.ownerId == "uid_mock_creator" }
        return ManagedCommunityService.summarizeAnalytics(for: works)
    }
}
