import Foundation

public enum MarketSortMode: String, CaseIterable, Codable, Identifiable, Sendable {
    case newest
    case popular
    case rating

    public var id: String { rawValue }
}

public enum MarketGenre: String, CaseIterable, Codable, Identifiable, Sendable {
    case romance
    case mystery
    case fantasy
    case scifi
    case sliceOfLife = "slice-of-life"
    case horror

    public var id: String { rawValue }
}

public enum MarketStyle: String, CaseIterable, Codable, Identifiable, Sendable {
    case anime
    case painterly
    case minimal
    case pixel
    case realistic

    public var id: String { rawValue }
}

public enum MarketDuration: String, CaseIterable, Codable, Identifiable, Sendable {
    case short
    case medium
    case long

    public var id: String { rawValue }
}

public enum ReportReason: String, CaseIterable, Codable, Identifiable, Sendable {
    case spam
    case abuse
    case copyright
    case other

    public var id: String { rawValue }
}

public struct MarketplaceStats: Codable, Equatable, Hashable, Sendable {
    public let chapters: Int
    public let characters: Int
    public let scenes: Int

    public init(chapters: Int = 0, characters: Int = 0, scenes: Int = 0) {
        self.chapters = chapters
        self.characters = characters
        self.scenes = scenes
    }
}

public struct MarketplaceWork: Codable, Equatable, Hashable, Identifiable, Sendable {
    public let id: String
    public let projectId: String
    public let ownerId: String
    public let authorName: String
    public let name: String
    public let summary: String
    public let coverURL: URL?
    public let tags: [String]
    public let genre: MarketGenre?
    public let style: MarketStyle?
    public let duration: MarketDuration?
    public let featured: Bool
    public let stats: MarketplaceStats
    public let downloads: Int
    public let ratingSum: Int
    public let ratingCount: Int
    public let version: String
    public let updatedAt: Date
    public let packageKey: String?

    public init(
        id: String,
        projectId: String,
        ownerId: String,
        authorName: String,
        name: String,
        summary: String,
        coverURL: URL? = nil,
        tags: [String] = [],
        genre: MarketGenre? = nil,
        style: MarketStyle? = nil,
        duration: MarketDuration? = nil,
        featured: Bool = false,
        stats: MarketplaceStats = MarketplaceStats(),
        downloads: Int = 0,
        ratingSum: Int = 0,
        ratingCount: Int = 0,
        version: String = "1.0.0",
        updatedAt: Date = .now,
        packageKey: String? = nil
    ) {
        self.id = id
        self.projectId = projectId
        self.ownerId = ownerId
        self.authorName = authorName
        self.name = name
        self.summary = summary
        self.coverURL = coverURL
        self.tags = tags
        self.genre = genre
        self.style = style
        self.duration = duration
        self.featured = featured
        self.stats = stats
        self.downloads = downloads
        self.ratingSum = ratingSum
        self.ratingCount = ratingCount
        self.version = version
        self.updatedAt = updatedAt
        self.packageKey = packageKey
    }

    public var averageRating: Double? {
        guard ratingCount > 0 else { return nil }
        return Double(ratingSum) / Double(ratingCount)
    }

    public var canonicalShareURL: URL? {
        StudioCanonicalLinks.projectShareURL(projectID: projectId)
    }

    public var canonicalCreatorURL: URL? {
        StudioCanonicalLinks.creatorURL(uid: ownerId)
    }
}

public struct MarketplaceReview: Codable, Equatable, Hashable, Identifiable, Sendable {
    public let id: String
    public let marketId: String
    public let reviewerId: String
    public let reviewerName: String
    public let rating: Int
    public let comment: String
    public let likes: Int
    public let createdAt: Date
    public let authorReply: String?

    public init(
        id: String,
        marketId: String,
        reviewerId: String,
        reviewerName: String,
        rating: Int,
        comment: String,
        likes: Int = 0,
        createdAt: Date = .now,
        authorReply: String? = nil
    ) {
        self.id = id
        self.marketId = marketId
        self.reviewerId = reviewerId
        self.reviewerName = reviewerName
        self.rating = rating
        self.comment = comment
        self.likes = likes
        self.createdAt = createdAt
        self.authorReply = authorReply
    }
}

public struct CreatorProfile: Codable, Equatable, Hashable, Identifiable, Sendable {
    public var id: String { uid }
    public let uid: String
    public let displayName: String
    public let bio: String
    public let works: [MarketplaceWork]
    public let followerCount: Int
    public let followingCount: Int
    public let isFollowing: Bool

    public init(
        uid: String,
        displayName: String,
        bio: String = "",
        works: [MarketplaceWork] = [],
        followerCount: Int = 0,
        followingCount: Int = 0,
        isFollowing: Bool = false
    ) {
        self.uid = uid
        self.displayName = displayName
        self.bio = bio
        self.works = works
        self.followerCount = followerCount
        self.followingCount = followingCount
        self.isFollowing = isFollowing
    }

    public var totalDownloads: Int {
        works.reduce(0) { $0 + $1.downloads }
    }
}

public struct PortfolioEntry: Codable, Equatable, Hashable, Identifiable, Sendable {
    public let id: String
    public let projectId: String
    public let name: String
    public let summary: String
    public let isPublished: Bool
    public let stats: MarketplaceStats
    public let updatedAt: Date

    public init(
        id: String,
        projectId: String,
        name: String,
        summary: String,
        isPublished: Bool,
        stats: MarketplaceStats = MarketplaceStats(),
        updatedAt: Date = .now
    ) {
        self.id = id
        self.projectId = projectId
        self.name = name
        self.summary = summary
        self.isPublished = isPublished
        self.stats = stats
        self.updatedAt = updatedAt
    }
}

public struct StudioNotificationItem: Codable, Equatable, Hashable, Identifiable, Sendable {
    public enum Kind: String, Codable, Sendable {
        case newProject = "new_project"
        case followReceived = "follow_received"
    }

    public let id: String
    public let kind: Kind
    public let actorName: String
    public let projectName: String?
    public let targetURL: URL?
    public var isRead: Bool
    public let createdAt: Date

    public init(
        id: String,
        kind: Kind,
        actorName: String,
        projectName: String? = nil,
        targetURL: URL? = nil,
        isRead: Bool = false,
        createdAt: Date = .now
    ) {
        self.id = id
        self.kind = kind
        self.actorName = actorName
        self.projectName = projectName
        self.targetURL = targetURL
        self.isRead = isRead
        self.createdAt = createdAt
    }
}

public struct CreatorAnalyticsSummary: Codable, Equatable, Sendable {
    public let totalProjects: Int
    public let totalDownloads: Int
    public let totalReviews: Int
    public let averageRating: Double?
    public let works: [MarketplaceWork]

    public init(
        totalProjects: Int,
        totalDownloads: Int,
        totalReviews: Int,
        averageRating: Double?,
        works: [MarketplaceWork]
    ) {
        self.totalProjects = totalProjects
        self.totalDownloads = totalDownloads
        self.totalReviews = totalReviews
        self.averageRating = averageRating
        self.works = works
    }
}

public struct ShortLinkResult: Codable, Equatable, Sendable {
    public let code: String
    public let url: URL
    public let targetURL: URL

    public init(code: String, url: URL, targetURL: URL) {
        self.code = code
        self.url = url
        self.targetURL = targetURL
    }
}

/// Explicit boundary for real-time multi-author collaboration per P0 Architecture Decision 4.
public struct CollaborationBoundary: Equatable, Sendable {
    public let isRealtimeSyncEnabled: Bool
    public let engineCRDTVerified: Bool
    public let reason: String
    public let workflowAlternatives: [String]

    public static let p0FirstRelease = CollaborationBoundary(
        isRealtimeSyncEnabled: false,
        engineCRDTVerified: true,
        reason: "Local project files remain the single source of truth in the first native release. Web collaboration depends on CloudBase real-time watch SDKs and lacks direct invitation links; real-time sync is deferred even though JavaScriptCore Yjs CRDT convergence is verified.",
        workflowAlternatives: [
            "Open shared iCloud Drive project folders in place via Files",
            "Sync snapshots with Cloud Sync or publish .advpkg.zip packages",
            "Share canonical HTTPS links and QR codes (/share/:projectId)",
        ]
    )
}
