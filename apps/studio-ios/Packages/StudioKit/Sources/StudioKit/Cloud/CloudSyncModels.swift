import Foundation

public struct CloudFileInfo: Codable, Equatable, Sendable {
    public let contentType: String?
    public let key: String
    public let lastModified: String
    public let size: Int

    public init(contentType: String? = nil, key: String, lastModified: String, size: Int) {
        self.contentType = contentType
        self.key = key
        self.lastModified = lastModified
        self.size = size
    }

    public var modifiedAtMs: Int64? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = formatter.date(from: lastModified) {
            return Int64((date.timeIntervalSince1970 * 1000.0).rounded())
        }
        formatter.formatOptions = [.withInternetDateTime]
        if let date = formatter.date(from: lastModified) {
            return Int64((date.timeIntervalSince1970 * 1000.0).rounded())
        }
        return nil
    }
}

public enum SyncDecision: String, Codable, Equatable, Sendable {
    case upload
    case download
    case noop
    case conflict
}

public struct SyncCandidate: Equatable, Sendable {
    public let path: String
    public let decision: SyncDecision
    public let localMtimeMs: Int64?
    public let cloudMtimeMs: Int64?

    public init(path: String, decision: SyncDecision, localMtimeMs: Int64? = nil, cloudMtimeMs: Int64? = nil) {
        self.path = path
        self.decision = decision
        self.localMtimeMs = localMtimeMs
        self.cloudMtimeMs = cloudMtimeMs
    }
}

public struct CloudConflictItem: Equatable, Hashable, Identifiable, Sendable {
    public var id: String { path }
    public let path: String
    public let isBinary: Bool
    public let localContent: String
    public let cloudContent: String
    public let localData: Data
    public let cloudData: Data
    public let localMtimeMs: Int64
    public let cloudMtimeMs: Int64

    public init(
        path: String,
        isBinary: Bool,
        localContent: String,
        cloudContent: String,
        localData: Data,
        cloudData: Data,
        localMtimeMs: Int64,
        cloudMtimeMs: Int64
    ) {
        self.path = path
        self.isBinary = isBinary
        self.localContent = localContent
        self.cloudContent = cloudContent
        self.localData = localData
        self.cloudData = cloudData
        self.localMtimeMs = localMtimeMs
        self.cloudMtimeMs = cloudMtimeMs
    }
}

public enum CloudConflictChoice: String, Sendable {
    case keepLocal
    case keepCloud
    case skip
}

public struct CloudSyncBaseline: Codable, Equatable, Sendable {
    public var remoteProjectSlug: String
    public var lastSyncedAtMs: Int64?
    public var autoUploadOnSave: Bool

    public init(remoteProjectSlug: String, lastSyncedAtMs: Int64? = nil, autoUploadOnSave: Bool = false) {
        self.remoteProjectSlug = remoteProjectSlug
        self.lastSyncedAtMs = lastSyncedAtMs
        self.autoUploadOnSave = autoUploadOnSave
    }
}

public struct CloudSyncReport: Equatable, Sendable {
    public let uploaded: Int
    public let downloaded: Int
    public let conflicts: [CloudConflictItem]
    public let failedPaths: [String]
    public let syncedAtMs: Int64

    public init(
        uploaded: Int,
        downloaded: Int,
        conflicts: [CloudConflictItem],
        failedPaths: [String],
        syncedAtMs: Int64
    ) {
        self.uploaded = uploaded
        self.downloaded = downloaded
        self.conflicts = conflicts
        self.failedPaths = failedPaths
        self.syncedAtMs = syncedAtMs
    }
}

public struct CloudProjectSummary: Equatable, Hashable, Identifiable, Sendable {
    public var id: String { slug }
    public let slug: String
    public let fileCount: Int
    public let updatedAt: Date?

    public init(slug: String, fileCount: Int, updatedAt: Date?) {
        self.slug = slug
        self.fileCount = fileCount
        self.updatedAt = updatedAt
    }
}

public struct CloudAssetPublishResult: Equatable, Sendable {
    public let key: String
    public let assetID: String?
    public let bytes: Int
    public let contentType: String

    public init(key: String, assetID: String?, bytes: Int, contentType: String) {
        self.key = key
        self.assetID = assetID
        self.bytes = bytes
        self.contentType = contentType
    }
}

public enum CloudSyncError: LocalizedError, Equatable, Sendable {
    case invalidKey(String)
    case workspaceUnavailable
    case uploadFailed(String)
    case downloadFailed(String)
    case serviceRejected(code: String?, message: String)

    public var errorDescription: String? {
        switch self {
        case .invalidKey(let key):
            String(localized: "Invalid cloud project path: \(key)")
        case .workspaceUnavailable:
            String(localized: "Open the project locally before syncing with the cloud.")
        case .uploadFailed(let detail):
            String(localized: "Cloud upload failed: \(detail)")
        case .downloadFailed(let detail):
            String(localized: "Cloud download failed: \(detail)")
        case .serviceRejected(_, let message):
            message
        }
    }
}
