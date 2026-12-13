import CryptoKit
import Foundation

public struct PlaytestSaveSlot: Codable, Identifiable, Equatable, Sendable {
    public var id: Int { slot }
    public let slot: Int
    public let savedAt: Date
    public let chapterId: String
    public let nodeId: String
    public let chapterTitle: String?
    public let previewText: String?
    public let programDigest: String
    public let snapshotJSON: Data

    public init(
        slot: Int,
        savedAt: Date = .now,
        chapterId: String,
        nodeId: String,
        chapterTitle: String?,
        previewText: String?,
        programDigest: String,
        snapshotJSON: Data
    ) {
        self.slot = slot
        self.savedAt = savedAt
        self.chapterId = chapterId
        self.nodeId = nodeId
        self.chapterTitle = chapterTitle
        self.previewText = previewText
        self.programDigest = programDigest
        self.snapshotJSON = snapshotJSON
    }
}

public enum PlaytestSaveError: Error, Equatable, Sendable {
    case invalidSlot
    case missingSlot
    case incompatibleProgram
}

/// Device-local save slots for offline playtest, isolated per project ID.
public actor PlaytestSaveStore {
    public static let slotRange = 1...6

    public static func programDigest(_ programJSON: Data?) -> String {
        guard let programJSON else { return "" }
        return SHA256.hash(data: programJSON).map { String(format: "%02x", $0) }.joined()
    }

    private let directories: StudioDirectories
    private let fileManager = FileManager.default

    public init(directories: StudioDirectories) {
        self.directories = directories
    }

    public func list(projectID: UUID) throws -> [PlaytestSaveSlot] {
        try directories.prepare(fileManager: fileManager)
        let folder = projectDirectory(projectID)
        guard fileManager.fileExists(atPath: folder.path(percentEncoded: false)) else { return [] }
        let items = try fileManager.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles])
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return items
            .filter { $0.pathExtension == "json" }
            .compactMap { url -> PlaytestSaveSlot? in
                guard let data = try? CoordinatedFiles.read(url),
                      let record = try? decoder.decode(PlaytestSaveSlot.self, from: data),
                      Self.slotRange.contains(record.slot) else { return nil }
                return record
            }
            .sorted { $0.slot < $1.slot }
    }

    public func save(_ slot: PlaytestSaveSlot, projectID: UUID) throws {
        guard Self.slotRange.contains(slot.slot) else { throw PlaytestSaveError.invalidSlot }
        try directories.prepare(fileManager: fileManager)
        let url = slotURL(slot.slot, projectID: projectID)
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        encoder.outputFormatting = [.sortedKeys]
        let data = try encoder.encode(slot)
        try CoordinatedFiles.write(data, to: url)
    }

    public func load(slot: Int, projectID: UUID) throws -> PlaytestSaveSlot? {
        guard Self.slotRange.contains(slot) else { throw PlaytestSaveError.invalidSlot }
        let url = slotURL(slot, projectID: projectID)
        guard fileManager.fileExists(atPath: url.path(percentEncoded: false)) else { return nil }
        let data = try CoordinatedFiles.read(url)
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return try decoder.decode(PlaytestSaveSlot.self, from: data)
    }

    public func delete(slot: Int, projectID: UUID) throws {
        guard Self.slotRange.contains(slot) else { throw PlaytestSaveError.invalidSlot }
        let url = slotURL(slot, projectID: projectID)
        guard fileManager.fileExists(atPath: url.path(percentEncoded: false)) else { return }
        try CoordinatedFiles.delete(url)
    }

    public func clearAll(projectID: UUID) throws {
        let folder = projectDirectory(projectID)
        guard fileManager.fileExists(atPath: folder.path(percentEncoded: false)) else { return }
        try CoordinatedFiles.delete(folder)
    }

    private func projectDirectory(_ projectID: UUID) -> URL {
        directories.playtestSaves.appending(path: projectID.uuidString, directoryHint: .isDirectory)
    }

    private func slotURL(_ slot: Int, projectID: UUID) -> URL {
        projectDirectory(projectID).appending(path: "slot-\(slot).json")
    }
}
