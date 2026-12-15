import Foundation
import Testing
@testable import StudioKit

@Suite("P6 Share, Universal Links & Community")
struct ShareAndCommunityTests {
    @Test("Canonical links always target https://studio.advjs.org and reject unsafe segments")
    func canonicalLinksAndParsing() throws {
        let shareURL = try #require(StudioCanonicalLinks.projectShareURL(projectID: "school-romance"))
        #expect(shareURL.absoluteString == "https://studio.advjs.org/share/school-romance")

        let shortURL = try #require(StudioCanonicalLinks.shortLinkURL(code: "abc123"))
        #expect(shortURL.absoluteString == "https://studio.advjs.org/s/abc123")

        let creatorURL = try #require(StudioCanonicalLinks.creatorURL(uid: "uid_creator_1"))
        #expect(creatorURL.absoluteString == "https://studio.advjs.org/creator/uid_creator_1")

        #expect(StudioCanonicalLinks.projectShareURL(projectID: "") == nil)
        #expect(StudioCanonicalLinks.projectShareURL(projectID: "../secret") == nil)
        #expect(StudioCanonicalLinks.shortLinkURL(code: "a/b") == nil)

        #expect(StudioUniversalLink.parse(shareURL) == .projectShare(projectID: "school-romance"))
        #expect(StudioUniversalLink.parse(shortURL) == .shortLink(code: "abc123"))
        #expect(StudioUniversalLink.parse(creatorURL) == .creator(uid: "uid_creator_1"))

        let firstPartyCreator = try #require(URL(string: "https://advjs.yunle.fun/creator/uid_creator_1"))
        #expect(StudioUniversalLink.parse(firstPartyCreator) == .creator(uid: "uid_creator_1"))

        for invalid in [
            "http://studio.advjs.org/share/demo",
            "https://evil.example/share/demo",
            "https://studio.advjs.org/auth/callback#ylf_sso=token",
            "https://studio.advjs.org/share/demo/extra",
            "https://studio.advjs.org/s/..",
        ] {
            let url = try #require(URL(string: invalid))
            #expect(StudioUniversalLink.parse(url) == nil)
        }
    }

    @Test("ManagedCommunityService resolves shortlinks and enforces sign-in before writes")
    func communitySignInAndShortLink() async throws {
        let production = SSOConfiguration.studioProduction()
        #expect(production.authGateway == nil)
        let config = try SSOConfiguration(
            issuer: production.issuer, redirectURL: production.redirectURL, exchangeURL: production.exchangeURL,
            clientID: production.clientID, appID: production.appID,
            authGateway: URL(string: "https://gateway.example.test")!
        )
        let service = ManagedCommunityService(
            configuration: config,
            invokeFunction: { name, _ in
                Issue.record("Unauthenticated call should not reach invokeFunction(\(name))")
                return Data()
            },
            sendPublicRequest: { request in
                #expect(request.url?.lastPathComponent == "shortlink")
                let body = #"{"targetUrl":"https://studio.advjs.org/share/lighthouse"}"#
                let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
                return (Data(body.utf8), response)
            },
            currentProfile: { nil }
        )

        let resolved = try await service.resolveShortLink(code: "lght1")
        #expect(resolved.code == "lght1")
        #expect(resolved.url.absoluteString == "https://studio.advjs.org/s/lght1")
        #expect(resolved.targetURL.absoluteString == "https://studio.advjs.org/share/lighthouse")

        let shareURL = try #require(StudioCanonicalLinks.projectShareURL(projectID: "lighthouse"))
        await #expect(throws: CommunityServiceError.signInRequired("create a short link")) {
            _ = try await service.createShortLink(projectId: "lighthouse", targetURL: shareURL)
        }
        await #expect(throws: CommunityServiceError.signInRequired("follow creators")) {
            _ = try await service.toggleFollow(uid: "uid_alice")
        }
        await #expect(throws: CommunityServiceError.signInRequired("submit a review")) {
            _ = try await service.submitReview(marketId: "m1", rating: 5, comment: "Great!")
        }
        await #expect(throws: CommunityServiceError.signInRequired("report a work")) {
            try await service.reportWork(marketId: "m1", reason: .spam, details: "Spam")
        }
        await #expect(throws: CommunityServiceError.signInRequired("publish to the marketplace")) {
            _ = try await service.publishWork(CommunityPublishRequest(projectId: "p1", name: "Story", summary: "Desc"))
        }
    }

    @Test("Marketplace filtering, analytics aggregation, and collaboration boundary match P6 spec")
    func filteringAnalyticsAndBoundary() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let works = [
            MarketplaceWork(
                id: "m1",
                projectId: "sakura-roof",
                ownerId: "u1",
                authorName: "Alice",
                name: "Sakura Rooftop",
                summary: "Spring romance",
                tags: ["romance", "school"],
                genre: .romance,
                style: .anime,
                duration: .short,
                downloads: 40,
                ratingSum: 14,
                ratingCount: 3,
                updatedAt: now
            ),
            MarketplaceWork(
                id: "m2",
                projectId: "harbor-fog",
                ownerId: "u1",
                authorName: "Alice",
                name: "Harbor Fog",
                summary: "Mystery at the lighthouse",
                tags: ["mystery"],
                genre: .mystery,
                style: .painterly,
                duration: .medium,
                downloads: 120,
                ratingSum: 20,
                ratingCount: 4,
                updatedAt: now.addingTimeInterval(-3600)
            ),
        ]

        let filtered = ManagedCommunityService.applyFilter(
            CommunityMarketplaceFilter(query: "lighthouse", sort: .popular, genre: .mystery),
            to: works
        )
        #expect(filtered.map(\.id) == ["m2"])

        let byRating = ManagedCommunityService.applyFilter(
            CommunityMarketplaceFilter(sort: .rating),
            to: works
        )
        #expect(byRating.map(\.id) == ["m2", "m1"])

        let summary = ManagedCommunityService.summarizeAnalytics(for: works)
        #expect(summary.totalProjects == 2)
        #expect(summary.totalDownloads == 160)
        #expect(summary.totalReviews == 7)

        let boundary = CollaborationBoundary.p0FirstRelease
        #expect(boundary.isRealtimeSyncEnabled == false)
        #expect(boundary.engineCRDTVerified == true)
        #expect(!boundary.workflowAlternatives.isEmpty)
    }
}
