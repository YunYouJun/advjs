import Foundation

public struct CommunityMarketplaceFilter: Equatable, Sendable {
    public var query: String
    public var sort: MarketSortMode
    public var genre: MarketGenre?
    public var style: MarketStyle?
    public var duration: MarketDuration?

    public init(
        query: String = "",
        sort: MarketSortMode = .newest,
        genre: MarketGenre? = nil,
        style: MarketStyle? = nil,
        duration: MarketDuration? = nil
    ) {
        self.query = query
        self.sort = sort
        self.genre = genre
        self.style = style
        self.duration = duration
    }
}

public struct CommunityPublishRequest: Equatable, Sendable {
    public let projectId: String
    public let name: String
    public let summary: String
    public let tags: [String]
    public let genre: MarketGenre?
    public let style: MarketStyle?
    public let duration: MarketDuration?
    public let version: String
    public let stats: MarketplaceStats

    public init(
        projectId: String,
        name: String,
        summary: String,
        tags: [String] = [],
        genre: MarketGenre? = nil,
        style: MarketStyle? = nil,
        duration: MarketDuration? = nil,
        version: String = "1.0.0",
        stats: MarketplaceStats = MarketplaceStats()
    ) {
        self.projectId = projectId
        self.name = name
        self.summary = summary
        self.tags = tags
        self.genre = genre
        self.style = style
        self.duration = duration
        self.version = version
        self.stats = stats
    }
}

public enum CommunityServiceError: Error, Equatable, Sendable, LocalizedError {
    case signInRequired(String)
    case invalidShortCode
    case notFound(String)
    case invalidInput(String)
    case serviceUnavailable(String)

    public var errorDescription: String? {
        switch self {
        case .signInRequired(let action):
            "Sign in with your YunleFun account to \(action)."
        case .invalidShortCode:
            "This short link code is invalid or incomplete."
        case .notFound(let item):
            "\(item) could not be found."
        case .invalidInput(let message):
            message
        case .serviceUnavailable(let message):
            message
        }
    }
}

public protocol CommunityService: Sendable {
    func listMarketplace(filter: CommunityMarketplaceFilter) async throws -> [MarketplaceWork]
    func listReviews(marketId: String) async throws -> [MarketplaceReview]
    func resolveShortLink(code: String) async throws -> ShortLinkResult
    func createShortLink(projectId: String, targetURL: URL) async throws -> ShortLinkResult
    func fetchCreatorProfile(uid: String) async throws -> CreatorProfile
    func toggleFollow(uid: String) async throws -> Bool
    func submitReview(marketId: String, rating: Int, comment: String) async throws -> MarketplaceReview
    func reportWork(marketId: String, reason: ReportReason, details: String) async throws
    func publishWork(_ request: CommunityPublishRequest) async throws -> MarketplaceWork
    func fetchPortfolio() async throws -> [PortfolioEntry]
    func togglePortfolioVisibility(id: String) async throws -> PortfolioEntry
    func fetchNotifications() async throws -> [StudioNotificationItem]
    func markAllNotificationsRead() async throws
    func fetchAnalytics() async throws -> CreatorAnalyticsSummary
}

/// Production CloudBase-backed community & short-link adapter (`shortlink` + CloudBase functions).
public struct ManagedCommunityService: CommunityService, Sendable {
    private let configuration: SSOConfiguration
    private let invokeFunction: @Sendable (String, Data) async throws -> Data
    private let sendPublicRequest: @Sendable (URLRequest) async throws -> (Data, HTTPURLResponse)
    private let currentProfile: @Sendable () async -> AccountProfile?

    public init(
        account: YunleAccount,
        configuration: SSOConfiguration = .studioProduction(),
        sendPublicRequest: (@Sendable (URLRequest) async throws -> (Data, HTTPURLResponse))? = nil
    ) {
        self.configuration = configuration
        self.invokeFunction = { name, body in
            try await account.callCloudFunction(name: name, body: body)
        }
        self.sendPublicRequest = sendPublicRequest ?? { request in
            try await EphemeralURLTransport.shared.send(request)
        }
        self.currentProfile = {
            if case .signedIn(let profile) = try? await account.restoreSession() {
                return profile
            }
            return nil
        }
    }

    public init(
        configuration: SSOConfiguration = .studioProduction(),
        invokeFunction: @escaping @Sendable (String, Data) async throws -> Data,
        sendPublicRequest: @escaping @Sendable (URLRequest) async throws -> (Data, HTTPURLResponse),
        currentProfile: @escaping @Sendable () async -> AccountProfile?
    ) {
        self.configuration = configuration
        self.invokeFunction = invokeFunction
        self.sendPublicRequest = sendPublicRequest
        self.currentProfile = currentProfile
    }

    public func listMarketplace(filter: CommunityMarketplaceFilter) async throws -> [MarketplaceWork] {
        // Without a dedicated public REST marketplace function on CloudBase, callers receive explicit connectivity errors rather than stale fake data.
        let payload: [String: Any?] = [
            "action": "list",
            "query": filter.query.isEmpty ? nil : filter.query,
            "sort": filter.sort.rawValue,
            "genre": filter.genre?.rawValue,
            "style": filter.style?.rawValue,
            "duration": filter.duration?.rawValue,
        ]
        let response = try await callPublicFunction(name: "advjsMarketplace", payload: payload.compactMapValues { $0 })
        let decoded = try JSONDecoder.iso8601.decode(MarketplaceListEnvelope.self, from: response)
        return Self.applyFilter(filter, to: decoded.items ?? [])
    }

    public func listReviews(marketId: String) async throws -> [MarketplaceReview] {
        let response = try await callPublicFunction(name: "advjsMarketplace", payload: [
            "action": "listReviews",
            "marketId": marketId,
        ])
        let decoded = try JSONDecoder.iso8601.decode(ReviewListEnvelope.self, from: response)
        return decoded.reviews ?? []
    }

    public func resolveShortLink(code: String) async throws -> ShortLinkResult {
        guard StudioCanonicalLinks.isSafeSegment(code) else {
            throw CommunityServiceError.invalidShortCode
        }
        let body = try JSONSerialization.data(withJSONObject: [
            "action": "resolve",
            "code": code,
        ])
        let raw = try await invokeGatewayPublic(name: "shortlink", body: body)
        let data = unwrapGateway(raw)
        let envelope = try JSONDecoder().decode(ShortLinkEnvelope.self, from: data)
        if let error = envelope.error, !error.isEmpty {
            throw CommunityServiceError.notFound("Short link /\(code)")
        }
        guard let targetString = envelope.targetUrl,
              let targetURL = URL(string: targetString),
              let shortURL = StudioCanonicalLinks.shortLinkURL(code: code)
        else {
            throw CommunityServiceError.notFound("Short link /\(code)")
        }
        return ShortLinkResult(code: code, url: shortURL, targetURL: targetURL)
    }

    public func createShortLink(projectId: String, targetURL: URL) async throws -> ShortLinkResult {
        guard await currentProfile() != nil else {
            throw CommunityServiceError.signInRequired("create a short link")
        }
        guard targetURL.scheme?.lowercased() == "https",
              let host = targetURL.host?.lowercased(),
              StudioCanonicalLinks.recognizedHosts.contains(host)
        else {
            throw CommunityServiceError.invalidInput("Short links can only target canonical ADV.JS Studio HTTPS URLs.")
        }
        let body = try JSONSerialization.data(withJSONObject: [
            "action": "create",
            "projectId": projectId,
            "targetUrl": targetURL.absoluteString,
        ])
        let raw = try await invokeFunction("shortlink", body)
        let data = unwrapGateway(raw)
        let envelope = try JSONDecoder().decode(ShortLinkEnvelope.self, from: data)
        if let error = envelope.error, !error.isEmpty {
            throw CommunityServiceError.serviceUnavailable(error)
        }
        guard let code = envelope.code,
              let shortURL = StudioCanonicalLinks.shortLinkURL(code: code)
        else {
            throw CommunityServiceError.serviceUnavailable("Short-link service returned an invalid response.")
        }
        return ShortLinkResult(code: code, url: shortURL, targetURL: targetURL)
    }

    public func fetchCreatorProfile(uid: String) async throws -> CreatorProfile {
        guard StudioCanonicalLinks.isSafeSegment(uid) else {
            throw CommunityServiceError.invalidInput("Invalid creator identifier.")
        }
        let works = try await listMarketplace(filter: CommunityMarketplaceFilter()).filter { $0.ownerId == uid }
        let name = works.first?.authorName ?? uid
        return CreatorProfile(uid: uid, displayName: name, works: works)
    }

    public func toggleFollow(uid: String) async throws -> Bool {
        guard await currentProfile() != nil else {
            throw CommunityServiceError.signInRequired("follow creators")
        }
        let response = try await invokeAuthenticatedFunction(name: "advjsMarketplace", payload: [
            "action": "toggleFollow",
            "followeeId": uid,
        ])
        let decoded = try JSONDecoder().decode(FollowEnvelope.self, from: response)
        return decoded.following ?? false
    }

    public func submitReview(marketId: String, rating: Int, comment: String) async throws -> MarketplaceReview {
        guard let profile = await currentProfile() else {
            throw CommunityServiceError.signInRequired("submit a review")
        }
        guard (1 ... 5).contains(rating) else {
            throw CommunityServiceError.invalidInput("Rating must be between 1 and 5.")
        }
        let trimmed = comment.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            throw CommunityServiceError.invalidInput("Enter review comments before submitting.")
        }
        let response = try await invokeAuthenticatedFunction(name: "advjsMarketplace", payload: [
            "action": "submitReview",
            "marketId": marketId,
            "rating": rating,
            "comment": trimmed,
            "reviewerName": profile.displayName,
        ])
        return try JSONDecoder.iso8601.decode(MarketplaceReview.self, from: response)
    }

    public func reportWork(marketId: String, reason: ReportReason, details: String) async throws {
        guard await currentProfile() != nil else {
            throw CommunityServiceError.signInRequired("report a work")
        }
        _ = try await invokeAuthenticatedFunction(name: "advjsMarketplace", payload: [
            "action": "report",
            "marketId": marketId,
            "reason": reason.rawValue,
            "details": details.trimmingCharacters(in: .whitespacesAndNewlines),
        ])
    }

    public func publishWork(_ request: CommunityPublishRequest) async throws -> MarketplaceWork {
        guard let profile = await currentProfile() else {
            throw CommunityServiceError.signInRequired("publish to the marketplace")
        }
        var payload: [String: Any] = [
            "action": "publish",
            "projectId": request.projectId,
            "name": request.name,
            "description": request.summary,
            "authorName": profile.displayName,
            "tags": request.tags,
            "version": request.version,
            "stats": [
                "chapters": request.stats.chapters,
                "characters": request.stats.characters,
                "scenes": request.stats.scenes,
            ],
        ]
        if let genre = request.genre { payload["genre"] = genre.rawValue }
        if let style = request.style { payload["style"] = style.rawValue }
        if let duration = request.duration { payload["duration"] = duration.rawValue }
        let response = try await invokeAuthenticatedFunction(name: "advjsMarketplace", payload: payload)
        return try JSONDecoder.iso8601.decode(MarketplaceWork.self, from: response)
    }

    public func fetchPortfolio() async throws -> [PortfolioEntry] {
        guard await currentProfile() != nil else {
            throw CommunityServiceError.signInRequired("view your cloud portfolio")
        }
        let response = try await invokeAuthenticatedFunction(name: "advjsMarketplace", payload: ["action": "portfolio"])
        let decoded = try JSONDecoder.iso8601.decode(PortfolioEnvelope.self, from: response)
        return decoded.items ?? []
    }

    public func togglePortfolioVisibility(id: String) async throws -> PortfolioEntry {
        guard await currentProfile() != nil else {
            throw CommunityServiceError.signInRequired("change portfolio visibility")
        }
        let response = try await invokeAuthenticatedFunction(name: "advjsMarketplace", payload: [
            "action": "togglePortfolioVisibility",
            "id": id,
        ])
        return try JSONDecoder.iso8601.decode(PortfolioEntry.self, from: response)
    }

    public func fetchNotifications() async throws -> [StudioNotificationItem] {
        guard await currentProfile() != nil else {
            throw CommunityServiceError.signInRequired("load notifications")
        }
        let response = try await invokeAuthenticatedFunction(name: "advjsMarketplace", payload: ["action": "notifications"])
        let decoded = try JSONDecoder.iso8601.decode(NotificationEnvelope.self, from: response)
        return decoded.items ?? []
    }

    public func markAllNotificationsRead() async throws {
        guard await currentProfile() != nil else {
            throw CommunityServiceError.signInRequired("mark notifications read")
        }
        _ = try await invokeAuthenticatedFunction(name: "advjsMarketplace", payload: ["action": "markNotificationsRead"])
    }

    public func fetchAnalytics() async throws -> CreatorAnalyticsSummary {
        guard let profile = await currentProfile() else {
            throw CommunityServiceError.signInRequired("view creator analytics")
        }
        let creator = try await fetchCreatorProfile(uid: profile.uid)
        return Self.summarizeAnalytics(for: creator.works)
    }

    // MARK: - Helpers

    public static func applyFilter(_ filter: CommunityMarketplaceFilter, to items: [MarketplaceWork]) -> [MarketplaceWork] {
        let query = filter.query.trimmingCharacters(in: .whitespacesAndNewlines)
        let filtered = items.filter { work in
            if let genre = filter.genre, work.genre != genre { return false }
            if let style = filter.style, work.style != style { return false }
            if let duration = filter.duration, work.duration != duration { return false }
            if !query.isEmpty {
                let matchesText = work.name.localizedStandardContains(query)
                    || work.summary.localizedStandardContains(query)
                    || work.authorName.localizedStandardContains(query)
                    || work.tags.contains { $0.localizedStandardContains(query) }
                if !matchesText { return false }
            }
            return true
        }
        switch filter.sort {
        case .newest:
            return filtered.sorted { $0.updatedAt > $1.updatedAt }
        case .popular:
            return filtered.sorted { $0.downloads > $1.downloads }
        case .rating:
            return filtered.sorted { ($0.averageRating ?? 0) > ($1.averageRating ?? 0) }
        }
    }

    public static func summarizeAnalytics(for works: [MarketplaceWork]) -> CreatorAnalyticsSummary {
        let totalDownloads = works.reduce(0) { $0 + $1.downloads }
        let totalReviews = works.reduce(0) { $0 + $1.ratingCount }
        let ratingSum = works.reduce(0) { $0 + $1.ratingSum }
        let avg = totalReviews > 0 ? Double(ratingSum) / Double(totalReviews) : nil
        return CreatorAnalyticsSummary(
            totalProjects: works.count,
            totalDownloads: totalDownloads,
            totalReviews: totalReviews,
            averageRating: avg,
            works: works
        )
    }

    private func invokeAuthenticatedFunction(name: String, payload: [String: Any]) async throws -> Data {
        let body = try JSONSerialization.data(withJSONObject: payload, options: [])
        let raw = try await invokeFunction(name, body)
        return unwrapGateway(raw)
    }

    private func callPublicFunction(name: String, payload: [String: Any]) async throws -> Data {
        let body = try JSONSerialization.data(withJSONObject: payload, options: [])
        let raw = try await invokeGatewayPublic(name: name, body: body)
        return unwrapGateway(raw)
    }

    private func invokeGatewayPublic(name: String, body: Data) async throws -> Data {
        guard let gateway = configuration.authGateway else {
            throw CommunityServiceError.serviceUnavailable("Community gateway unavailable")
        }
        let url = gateway.appending(path: "v1/functions/\(name)")
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.httpBody = body
        request.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let (data, response) = try await sendPublicRequest(request)
        guard (200 ..< 300).contains(response.statusCode) else {
            throw CommunityServiceError.serviceUnavailable("Community service returned HTTP \(response.statusCode).")
        }
        return data
    }

    private func unwrapGateway(_ raw: Data) -> Data {
        if let wrapper = try? JSONDecoder().decode(GatewayWrapper.self, from: raw),
           let inner = wrapper.responseData {
            return Data(inner.utf8)
        }
        return raw
    }

    private struct GatewayWrapper: Decodable {
        let responseData: String?
        enum CodingKeys: String, CodingKey { case responseData = "response_data" }
    }

    private struct ShortLinkEnvelope: Decodable {
        let code: String?
        let targetUrl: String?
        let error: String?
    }

    private struct MarketplaceListEnvelope: Decodable { let items: [MarketplaceWork]? }
    private struct ReviewListEnvelope: Decodable { let reviews: [MarketplaceReview]? }
    private struct PortfolioEnvelope: Decodable { let items: [PortfolioEntry]? }
    private struct NotificationEnvelope: Decodable { let items: [StudioNotificationItem]? }
    private struct FollowEnvelope: Decodable { let following: Bool? }
}

private extension JSONDecoder {
    static var iso8601: JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return decoder
    }
}
