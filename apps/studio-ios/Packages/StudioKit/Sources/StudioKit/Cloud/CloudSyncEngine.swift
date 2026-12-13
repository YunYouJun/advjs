import Foundation

public final class CloudSyncEngine: Sendable {
    public static let projectRootPrefix = "adv-projects/"

    private let assets: any CloudAssetsService
    private let supportDirectory: URL

    public init(assets: any CloudAssetsService, directories: StudioDirectories) {
        self.assets = assets
        self.supportDirectory = directories.support.appending(path: "CloudSync", directoryHint: .isDirectory)
    }

    // MARK: - Baselines

    public func baseline(for projectID: UUID) -> CloudSyncBaseline? {
        let fileURL = baselineURL(for: projectID)
        guard let data = try? Data(contentsOf: fileURL) else { return nil }
        return try? JSONDecoder().decode(CloudSyncBaseline.self, from: data)
    }

    public func saveBaseline(_ baseline: CloudSyncBaseline, for projectID: UUID) throws {
        try FileManager.default.createDirectory(at: supportDirectory, withIntermediateDirectories: true)
        let data = try JSONEncoder().encode(baseline)
        try data.write(to: baselineURL(for: projectID), options: .atomic)
    }

    public static func sanitizedRemoteSlug(from name: String) -> String {
        let lowercased = name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let replaced = lowercased.replacingOccurrences(of: "[^a-z0-9._-]+", with: "-", options: .regularExpression)
        let trimmed = replaced.trimmingCharacters(in: CharacterSet(charactersIn: "-._"))
        return trimmed.isEmpty ? "project" : String(trimmed.prefix(64))
    }

    // MARK: - Cloud Listing & Health

    public func testConnection() async throws -> CloudAssetsHealth {
        try await assets.health()
    }

    public func listCloudProjects() async throws -> [CloudProjectSummary] {
        let files = try await assets.listFiles(prefix: Self.projectRootPrefix)
        var grouped: [String: (count: Int, latest: Date?)] = [:]
        for file in files {
            guard file.key.hasPrefix(Self.projectRootPrefix) else { continue }
            let remainder = String(file.key.dropFirst(Self.projectRootPrefix.count))
            let parts = remainder.split(separator: "/", omittingEmptySubsequences: false)
            guard parts.count >= 2 else { continue }
            let slug = String(parts[0])
            guard !slug.isEmpty, !slug.hasPrefix(".") else { continue }

            let modifiedDate = file.modifiedAtMs.map { Date(timeIntervalSince1970: TimeInterval($0) / 1000.0) }
            var entry = grouped[slug] ?? (count: 0, latest: nil)
            entry.count += 1
            if let modifiedDate, entry.latest == nil || modifiedDate > entry.latest! {
                entry.latest = modifiedDate
            }
            grouped[slug] = entry
        }

        return grouped
            .map { CloudProjectSummary(slug: $0.key, fileCount: $0.value.count, updatedAt: $0.value.latest) }
            .sorted { ($0.updatedAt ?? .distantPast) > ($1.updatedAt ?? .distantPast) }
    }

    @MainActor
    public func downloadWorkingCopy(
        remoteSlug: String,
        into library: ProjectLibrary
    ) async throws -> ProjectRecord {
        let prefix = Self.prefix(for: remoteSlug)
        let cloudFiles = try await assets.listFiles(prefix: prefix)
        guard !cloudFiles.isEmpty else {
            throw CloudSyncError.downloadFailed("No cloud files found for \(remoteSlug).")
        }

        let stagingRoot = library.directories.staging.appending(path: "cloud-copy-\(UUID().uuidString)", directoryHint: .isDirectory)
        let folder = stagingRoot.appending(path: remoteSlug, directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: stagingRoot) }

        for cloudFile in cloudFiles {
            guard cloudFile.key.hasPrefix(prefix) else { continue }
            let relative = String(cloudFile.key.dropFirst(prefix.count))
            guard !relative.isEmpty, !relative.hasSuffix("/"), Self.isSafeSyncPath(relative) else { continue }
            let bytes = try await assets.download(key: cloudFile.key)
            let dest = folder.appending(path: relative)
            try FileManager.default.createDirectory(at: dest.deletingLastPathComponent(), withIntermediateDirectories: true)
            try bytes.write(to: dest, options: .atomic)
        }

        let record = try await library.importFolder(at: folder)
        let nowMs = Int64((Date.now.timeIntervalSince1970 * 1000.0).rounded())
        try? saveBaseline(
            CloudSyncBaseline(remoteProjectSlug: remoteSlug, lastSyncedAtMs: nowMs, autoUploadOnSave: true),
            for: record.id
        )
        return record
    }

    // MARK: - Sync & Conflict Resolution

    @MainActor
    public func sync(session: ProjectSession, remoteSlug: String) async throws -> CloudSyncReport {
        guard let root = session.root else {
            throw CloudSyncError.workspaceUnavailable
        }

        let existingBaseline = baseline(for: session.id)
        let baselineMs = existingBaseline?.remoteProjectSlug == remoteSlug ? existingBaseline?.lastSyncedAtMs : nil
        let autoUpload = existingBaseline?.autoUploadOnSave ?? false
        let startedAtMs = Int64((Date.now.timeIntervalSince1970 * 1000.0).rounded())
        let prefix = Self.prefix(for: remoteSlug)

        let localFiles = try Self.collectLocalFiles(at: root, presenter: session.watcher)
        let localMtimes = localFiles.mapValues(\.mtimeMs)

        let cloudListing = try await assets.listFiles(prefix: prefix)
        var cloudMtimes: [String: Int64] = [:]
        var failedPaths: [String] = []

        for item in cloudListing {
            guard item.key.hasPrefix(prefix) else { continue }
            let relative = String(item.key.dropFirst(prefix.count))
            guard !relative.isEmpty, !relative.hasSuffix("/") else { continue }
            guard Self.isSafeSyncPath(relative), let mtimeMs = item.modifiedAtMs else {
                failedPaths.append(item.key)
                continue
            }
            cloudMtimes[relative] = mtimeMs
        }

        let candidates = CloudSyncClassifier.classify(
            localPaths: localMtimes,
            cloudPaths: cloudMtimes,
            baselineMs: baselineMs
        )

        var uploaded = 0
        var downloaded = 0
        var conflicts: [CloudConflictItem] = []

        for candidate in candidates {
            let key = prefix + candidate.path
            switch candidate.decision {
            case .noop:
                continue
            case .upload:
                guard let local = localFiles[candidate.path] else { continue }
                do {
                    let contentType = ManagedCloudAssetsClient.inferContentType(for: key, isText: Self.isTextPath(candidate.path))
                    _ = try await assets.upload(key: key, data: local.data, contentType: contentType)
                    uploaded += 1
                }
                catch {
                    failedPaths.append(candidate.path)
                }
            case .download:
                do {
                    let data = try await assets.download(key: key)
                    let destination = try session.fileURL(candidate.path)
                    try CoordinatedFiles.write(data, to: destination, filePresenter: session.watcher)
                    session.discardDraft(candidate.path)
                    downloaded += 1
                }
                catch {
                    failedPaths.append(candidate.path)
                }
            case .conflict:
                guard let local = localFiles[candidate.path] else { continue }
                do {
                    let cloudData = try await assets.download(key: key)
                    let isBinary = !Self.isTextPath(candidate.path)
                    conflicts.append(
                        CloudConflictItem(
                            path: candidate.path,
                            isBinary: isBinary,
                            localContent: isBinary ? "" : (String(data: local.data, encoding: .utf8) ?? ""),
                            cloudContent: isBinary ? "" : (String(data: cloudData, encoding: .utf8) ?? ""),
                            localData: local.data,
                            cloudData: cloudData,
                            localMtimeMs: candidate.localMtimeMs ?? 0,
                            cloudMtimeMs: candidate.cloudMtimeMs ?? 0
                        )
                    )
                }
                catch {
                    failedPaths.append(candidate.path)
                }
            }
        }

        if downloaded > 0 {
            await session.reload()
        }

        if conflicts.isEmpty, failedPaths.isEmpty {
            try saveBaseline(
                CloudSyncBaseline(remoteProjectSlug: remoteSlug, lastSyncedAtMs: startedAtMs, autoUploadOnSave: autoUpload),
                for: session.id
            )
        }
        else if existingBaseline == nil {
            try saveBaseline(
                CloudSyncBaseline(remoteProjectSlug: remoteSlug, lastSyncedAtMs: baselineMs, autoUploadOnSave: autoUpload),
                for: session.id
            )
        }

        return CloudSyncReport(
            uploaded: uploaded,
            downloaded: downloaded,
            conflicts: conflicts,
            failedPaths: failedPaths,
            syncedAtMs: startedAtMs
        )
    }

    @MainActor
    public func resolveConflicts(
        session: ProjectSession,
        remoteSlug: String,
        resolutions: [CloudConflictItem: CloudConflictChoice]
    ) async throws -> Int {
        let prefix = Self.prefix(for: remoteSlug)
        var resolvedCount = 0
        var downloadedAny = false
        var remaining = resolutions.count

        for (item, choice) in resolutions {
            let key = prefix + item.path
            switch choice {
            case .skip:
                continue
            case .keepLocal:
                let contentType = ManagedCloudAssetsClient.inferContentType(for: key, isText: !item.isBinary)
                _ = try await assets.upload(key: key, data: item.localData, contentType: contentType)
                resolvedCount += 1
                remaining -= 1
            case .keepCloud:
                let destination = try session.fileURL(item.path)
                try CoordinatedFiles.write(item.cloudData, to: destination, filePresenter: session.watcher)
                session.discardDraft(item.path)
                resolvedCount += 1
                remaining -= 1
                downloadedAny = true
            }
        }

        if downloadedAny {
            await session.reload()
        }

        if remaining == 0 {
            let autoUpload = baseline(for: session.id)?.autoUploadOnSave ?? false
            let nowMs = Int64((Date.now.timeIntervalSince1970 * 1000.0).rounded())
            try saveBaseline(
                CloudSyncBaseline(remoteProjectSlug: remoteSlug, lastSyncedAtMs: nowMs, autoUploadOnSave: autoUpload),
                for: session.id
            )
        }
        return resolvedCount
    }

    /// Auto-uploads updated local files after save when a cloud working copy has `autoUploadOnSave` enabled.
    @MainActor
    public func uploadModifiedIfAutoEnabled(session: ProjectSession) async throws -> CloudSyncReport? {
        guard let baseline = baseline(for: session.id), baseline.autoUploadOnSave else {
            return nil
        }
        return try await sync(session: session, remoteSlug: baseline.remoteProjectSlug)
    }

    /// Publishes one scene background/model asset to cloud storage via `advjsAssets` (`K08`).
    @MainActor
    public func publishSceneAsset(
        session: ProjectSession,
        remoteSlug: String,
        relativePath: String
    ) async throws -> CloudAssetPublishResult {
        guard Self.isSafeSyncPath(relativePath) else {
            throw CloudSyncError.invalidKey(relativePath)
        }
        let fileURL = try session.fileURL(relativePath)
        let data = try CoordinatedFiles.read(fileURL, filePresenter: session.watcher)
        let key = Self.prefix(for: remoteSlug) + relativePath
        let contentType = ManagedCloudAssetsClient.inferContentType(for: key, isText: false)
        return try await assets.upload(key: key, data: data, contentType: contentType)
    }

    // MARK: - Helpers

    private func baselineURL(for projectID: UUID) -> URL {
        supportDirectory.appending(path: "\(projectID.uuidString).json")
    }

    private static func prefix(for remoteSlug: String) -> String {
        let cleaned = sanitizedRemoteSlug(from: remoteSlug)
        return "\(projectRootPrefix)\(cleaned)/"
    }

    static func isSafeSyncPath(_ path: String) -> Bool {
        guard !path.isEmpty, !path.hasPrefix("/") else { return false }
        let segments = path.split(separator: "/", omittingEmptySubsequences: false)
        return !segments.contains { segment in
            segment.isEmpty || segment == "." || segment == ".." || segment.hasPrefix(".") || segment == "node_modules"
        }
    }

    static func isTextPath(_ path: String) -> Bool {
        let ext = (path as NSString).pathExtension.lowercased()
        return ["md", "json", "txt", "yaml", "yml", "css", "js", "ts", "html", "svg"].contains(ext)
    }

    private struct LocalSyncFile {
        let data: Data
        let mtimeMs: Int64
    }

    private static func collectLocalFiles(at root: URL, presenter: ProjectWatcher?) throws -> [String: LocalSyncFile] {
        let fileManager = FileManager.default
        let standardizedRoot = root.standardizedFileURL.path(percentEncoded: false)
        let basePrefix = standardizedRoot.hasSuffix("/") ? standardizedRoot : standardizedRoot + "/"

        guard let enumerator = fileManager.enumerator(
            at: root,
            includingPropertiesForKeys: [.isDirectoryKey, .contentModificationDateKey],
            options: [.skipsHiddenFiles]
        ) else {
            return [:]
        }

        var files: [String: LocalSyncFile] = [:]
        for case let url as URL in enumerator {
            let name = url.lastPathComponent
            if name.hasPrefix(".") || name == "node_modules" {
                enumerator.skipDescendants()
                continue
            }
            let values = try? url.resourceValues(forKeys: [.isDirectoryKey, .contentModificationDateKey])
            if values?.isDirectory == true {
                continue
            }
            let full = url.standardizedFileURL.path(percentEncoded: false)
            guard full.hasPrefix(basePrefix) else { continue }
            let relative = String(full.dropFirst(basePrefix.count))
            guard isSafeSyncPath(relative) else { continue }

            let data = try CoordinatedFiles.read(url, filePresenter: presenter)
            let mtimeDate = values?.contentModificationDate ?? .now
            let mtimeMs = Int64((mtimeDate.timeIntervalSince1970 * 1000.0).rounded())
            files[relative] = LocalSyncFile(data: data, mtimeMs: mtimeMs)
        }
        return files
    }
}
