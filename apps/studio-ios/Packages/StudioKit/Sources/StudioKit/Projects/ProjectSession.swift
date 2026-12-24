import Foundation
import Observation

/// One open project: its files, the engine's view of them, and edits in
/// progress. Each session owns its own engine (and JavaScript heap), which is
/// released when the session closes.
///
/// Changes made by other processes are picked up through file coordination
/// and applied after a short pause; drafts whose file changed underneath
/// become ``conflicts`` for the author to resolve.
@MainActor
@Observable
public final class ProjectSession: Identifiable {
    public enum State: Equatable, Sendable {
        case closed
        case loading
        case ready
        case failed(String)
        /// The folder was deleted or can no longer be reached.
        case gone
    }

    public let id: UUID
    public private(set) var name: String
    public private(set) var root: URL?
    public private(set) var state: State = .closed
    public private(set) var snapshot: ProjectSnapshot?
    public private(set) var index: EngineProjectIndex?
    public private(set) var validation: EngineValidation?
    public private(set) var conflicts: [FileConflict] = []
    public private(set) var drafts: [FileDraft] = []
    /// Reloads caused by changes from other processes, for diagnostics and tests.
    public private(set) var externalReloads = 0
    public private(set) var lastReloadedAt: Date?

    public static let debounce: Duration = .milliseconds(400)

    private let store: ProjectStore
    let engine: EngineBridge
    private let draftStore: DraftStore
    typealias SnapshotReader = @Sendable (URL, ProjectWatcher?) async throws -> ProjectSnapshot
    private let readSnapshot: SnapshotReader
    private var access: ProjectFolderAccess?
    private(set) var watcher: ProjectWatcher?
    private var pendingDraftWrite: Task<Void, Never>?
    private var stagedDrafts: Set<String> = []
    public private(set) var draftWriteFailed = false
    public private(set) var lastProposalUndo: ProjectPatchUndoRecord?
    @ObservationIgnored public var sourcePositions: [String: SourceLocation] = [:]
    private var pendingReload: Task<Void, Never>?
    /// Async disk/engine work may finish out of order on this reentrant actor.
    private var loadGeneration = 0
    private enum LoadSource { case local, requested, external }
    private var foregroundLoad: Int?
    private var loadWaiters: [CheckedContinuation<Void, Never>] = []
    /// Internal scheduling seam for controlled file-event regressions.
    var hasWaitingReload: Bool { !loadWaiters.isEmpty }

    public convenience init(id: UUID, name: String, store: ProjectStore, directories: StudioDirectories) {
        self.init(id: id, name: name, store: store, directories: directories, readSnapshot: Self.readSnapshot)
    }

    init(id: UUID, name: String, store: ProjectStore, directories: StudioDirectories, readSnapshot: @escaping SnapshotReader) {
        self.id = id
        self.name = name
        self.store = store
        self.readSnapshot = readSnapshot
        engine = EngineBridge(label: "org.advjs.studio.engine.project")
        draftStore = DraftStore(directory: directories.drafts.appending(path: id.uuidString, directoryHint: .isDirectory))
    }

    // MARK: - Lifecycle

    public func open() async {
        guard state == .closed || state == .gone || isFailed else { return }
        state = .loading
        do {
            let access = try await store.resolve(id)
            self.access = access
            root = access.url
            name = access.url.lastPathComponent
            try await store.markOpened(id)
            let watcher = ProjectWatcher(url: access.url) { [weak self] event in
                Task { @MainActor in self?.handle(event) }
            }
            watcher.start()
            self.watcher = watcher
            try await engine.start()
            guard state == .loading else { return }
            if try await load(source: .requested) { state = .ready }
        }
        catch ProjectLibraryError.notFound {
            state = .gone
        }
        catch {
            state = .failed(error.localizedDescription)
        }
    }

    public func close() async {
        try? flushDrafts()
        state = .closed
        invalidateLoads()
        pendingReload?.cancel()
        pendingReload = nil
        watcher?.stop()
        watcher = nil
        access?.stopAccessing()
        access = nil
        snapshot = nil
        index = nil
        validation = nil
        await engine.shutdown()
    }

    public func reloadSavedVersion() async throws {
        guard try await load(source: .requested) else { throw ProjectLibraryError.unavailable }
    }

    public func reload() async {
        await reload(source: .requested)
    }

    private func reload(source: LoadSource) async {
        do {
            if try await load(source: source) { state = .ready }
        }
        catch {
            state = .failed(error.localizedDescription)
        }
    }

    /// Reload when the folder changed without file coordination (for example
    /// tools that write directly). Called when the App becomes active.
    public func refreshIfChangedOnDisk() async {
        guard state == .ready, let root, let snapshot else { return }
        let outdated = await Task.detached(priority: .utility) {
            snapshot.isOutdated(at: root)
        }.value
        if outdated {
            await reload(source: .external)
        }
    }

    // MARK: - Files

    /// Text of `path` as the author should see it: the draft if there is one.
    public func text(at path: String) -> String? {
        drafts.first(where: { $0.path == path })?.text ?? snapshot?.files[path]
    }

    public func hasDraft(_ path: String) -> Bool {
        drafts.contains { $0.path == path }
    }

    /// Queue an App-local draft immediately, with debounced disk recovery.
    public func stageDraft(_ text: String, for path: String, basedOn original: String?) {
        let existing = drafts.first { $0.path == path }
        guard existing?.text != text else { return }
        if existing == nil, original == text { return }
        let base = existing == nil ? original.map(DraftStore.sha256) : existing?.baseSHA256
        if text == snapshot?.files[path] {
            discardDraft(path)
            return
        }
        drafts.removeAll { $0.path == path }
        drafts.append(FileDraft(path: path, text: text, baseSHA256: base, updatedAt: .now))
        stagedDrafts.insert(path)
        if let conflict = conflicts.first(where: { $0.path == path }) {
            conflicts.removeAll { $0.path == path }
            conflicts.append(FileConflict(path: path, mine: text, theirs: conflict.theirs))
        }
        else if original != snapshot?.files[path], text != snapshot?.files[path] {
            conflicts.append(FileConflict(path: path, mine: text, theirs: snapshot?.files[path]))
        }
        pendingDraftWrite?.cancel()
        pendingDraftWrite = Task { [weak self] in
            try? await Task.sleep(for: Self.debounce)
            guard !Task.isCancelled else { return }
            try? self?.flushDrafts()
        }
    }

    public func flushDrafts() throws {
        pendingDraftWrite?.cancel()
        pendingDraftWrite = nil
        do {
            for draft in drafts where stagedDrafts.contains(draft.path) {
                try draftStore.write(draft)
                stagedDrafts.remove(draft.path)
            }
            draftWriteFailed = false
        }
        catch {
            draftWriteFailed = true
            throw error
        }
    }

    /// Keep an unsaved edit on this device before returning.
    public func updateDraft(_ text: String, for path: String) {
        stageDraft(text, for: path, basedOn: snapshot?.files[path])
        try? flushDrafts()
    }

    public func discardDraft(_ path: String) {
        stagedDrafts.remove(path)
        draftStore.discard(path)
        drafts.removeAll { $0.path == path }
        conflicts.removeAll { $0.path == path }
    }

    /// Write an edit only if the coordinated source still matches its baseline.
    public func save(_ text: String, to path: String) async throws {
        let url = try fileURL(path)
        let baseline = snapshot?.files[path]
        let draft = drafts.first { $0.path == path }
        let base = draft == nil ? baseline.map(DraftStore.sha256) : draft?.baseSHA256
        stageDraft(text, for: path, basedOn: baseline)
        try flushDrafts()
        do {
            try CoordinatedFiles.write(Data(text.utf8), to: url, matching: base, filePresenter: watcher)
        }
        catch CoordinatedFiles.WriteError.sourceChanged {
            try await load()
            throw CoordinatedFiles.WriteError.sourceChanged
        }
        discardDraft(path)
        try await load()
    }

    public func saveDraft(_ path: String) async throws {
        guard let draft = drafts.first(where: { $0.path == path }) else { return }
        try await save(draft.text, to: path)
    }

    public func createFile(_ path: String, contents: String = "") async throws {
        let url = try fileURL(path)
        guard !ProjectFolderName.isTaken(url.lastPathComponent, in: url.deletingLastPathComponent()) else {
            throw ProjectLibraryError.nameTaken(url.lastPathComponent)
        }
        do {
            try CoordinatedFiles.write(Data(contents.utf8), to: url, matching: nil, filePresenter: watcher)
        }
        catch CoordinatedFiles.WriteError.sourceChanged {
            throw ProjectLibraryError.nameTaken(url.lastPathComponent)
        }
        try await load()
    }

    public func renameFile(_ path: String, to newPath: String) async throws {
        guard path != newPath else { return }
        let source = try fileURL(path)
        let destination = try fileURL(newPath)
        let sameFolder = source.deletingLastPathComponent() == destination.deletingLastPathComponent()
        guard !ProjectFolderName.isTaken(destination.lastPathComponent, in: destination.deletingLastPathComponent(), except: sameFolder ? source.lastPathComponent : nil) else {
            throw ProjectLibraryError.nameTaken(destination.lastPathComponent)
        }
        try flushDrafts()
        let draft = drafts.first { $0.path == path }
        guard !hasDraft(newPath) else { throw ProjectLibraryError.nameTaken(destination.lastPathComponent) }
        if let draft {
            try draftStore.write(FileDraft(path: newPath, text: draft.text, baseSHA256: draft.baseSHA256, updatedAt: draft.updatedAt))
        }
        do {
            try CoordinatedFiles.rename(source, to: destination, filePresenter: watcher)
        }
        catch {
            if draft != nil { draftStore.discard(newPath) }
            throw error
        }
        discardDraft(path)
        try await load()
    }

    /// Copy a file next to itself as "name copy.ext" (numbered if needed) and return the new path.
    @discardableResult
    public func duplicateFile(_ path: String) async throws -> String {
        let source = try fileURL(path)
        let directory = source.deletingLastPathComponent()
        let stem = source.deletingPathExtension().lastPathComponent
        let ext = source.pathExtension
        let candidate = ProjectFolderName.unique(ext.isEmpty ? "\(stem) copy" : "\(stem) copy.\(ext)", in: directory)
        let destination = directory.appending(path: candidate)
        try CoordinatedFiles.copy(source, to: destination, filePresenter: watcher)
        try await load()
        return relativePath(destination) ?? candidate
    }

    public func deleteFile(_ path: String) async throws {
        try CoordinatedFiles.delete(try fileURL(path), filePresenter: watcher)
        discardDraft(path)
        try await load()
    }

    public func resolve(_ conflict: FileConflict, with resolution: ConflictResolution) async throws {
        switch resolution {
        case .keepMine:
            try flushDrafts()
            do {
                try CoordinatedFiles.write(Data(conflict.mine.utf8), to: try fileURL(conflict.path), matching: conflict.theirs.map(DraftStore.sha256), filePresenter: watcher)
            }
            catch CoordinatedFiles.WriteError.sourceChanged {
                try await load()
                throw CoordinatedFiles.WriteError.sourceChanged
            }
            discardDraft(conflict.path)
            try await load()
        case .keepTheirs:
            discardDraft(conflict.path)
            try await load()
        case .keepBoth:
            let url = try fileURL(conflict.path)
            let directory = url.deletingLastPathComponent()
            let stem = url.deletingPathExtension().lastPathComponent
            let ext = url.pathExtension
            let name = ProjectFolderName.unique(ext.isEmpty ? "\(stem) (mine)" : "\(stem) (mine).\(ext)", in: directory)
            try CoordinatedFiles.write(Data(conflict.mine.utf8), to: directory.appending(path: name), filePresenter: watcher)
            discardDraft(conflict.path)
            try await load()
        }
    }

    /// Remove broken references named by fixable warnings (shared `project.fixReferences`).
    /// Returns how many issues were fixed.
    @discardableResult
    public func fixReferences(_ issues: [EngineValidation.Issue]) async throws -> Int {
        guard let files = snapshot?.files else { return 0 }
        let result = try await engine.call(
            "project.fixReferences",
            input: EngineFixInput(files: files, issues: issues),
            as: EngineFixResult.self
        )
        for (path, text) in result.writes.sorted(by: { $0.key < $1.key }) {
            try CoordinatedFiles.write(Data(text.utf8), to: try fileURL(path), filePresenter: watcher)
        }
        try await load()
        return result.fixed.count
    }

    /// Set `description` in `adv/settings/game.json` through the shared patch rules.
    public func setGameDescription(_ description: String) async throws {
        let path = "adv/settings/game.json"
        var files = snapshot?.files ?? [:]
        if files[path] == nil {
            files[path] = "{}\n"
        }
        let result = try await engine.call(
            "project.applyPatches",
            input: EnginePatchInput(files: [path: files[path]!], patches: [.jsonSet(path: path, key: "description", value: description)]),
            as: EnginePatchResult.self
        )
        if let text = result.files[path] {
            try CoordinatedFiles.write(Data(text.utf8), to: try fileURL(path), filePresenter: watcher)
        }
        try await load()
    }

    /// Preview proposal patches in memory using `project.applyPatches` without writing any files to disk.
    public func previewProposal(patches: [AgentPatch]) async throws -> [ProposalFilePreview] {
        guard !patches.isEmpty else { return [] }
        let baseline = snapshot?.files ?? [:]
        var workingFiles = baseline
        for patch in patches {
            if case .rawText(let path, _) = patch, workingFiles[path] == nil {
                workingFiles[path] = ""
            }
        }
        let result = try await engine.call(
            "project.applyPatches",
            input: EnginePatchInput(files: workingFiles, patches: patches.map(\.enginePatch)),
            as: EnginePatchResult.self
        )

        var seenPaths = Set<String>()
        let touchedPaths = result.changedPaths + patches.map(\.path).filter { result.files[$0] != baseline[$0] }
        let uniquePaths = touchedPaths.filter { seenPaths.insert($0).inserted }.sorted()
        return uniquePaths.compactMap { path in
            guard let after = result.files[path] else { return nil }
            let before = baseline[path] ?? ""
            guard before != after else { return nil }
            let diffLines = AgentLineDiff.diff(before: before, after: after)
            return ProposalFilePreview(path: path, before: before, after: after, diffLines: diffLines)
        }
    }

    /// Apply reviewed proposal patches with identity, draft/conflict, revision, zero-error compile gate,
    /// conditional coordinated writes, non-destructive rollback, and strict SHA-guarded Undo.
    @discardableResult
    public func applyProposal(
        summary: String,
        patches: [AgentPatch],
        expectedProjectRevision: String? = nil,
        expectedProjectID: UUID? = nil
    ) async throws -> [String] {
        if let expectedProjectID, expectedProjectID != id {
            throw StoryProposalApplyError.projectMismatch
        }
        guard drafts.isEmpty else {
            throw StoryProposalApplyError.unsavedDrafts
        }
        guard conflicts.isEmpty else {
            throw StoryProposalApplyError.unresolvedConflicts
        }
        guard let root else {
            throw ProjectLibraryError.unavailable
        }

        let freshSnapshot = try await readSnapshot(root, watcher)
        if let expectedProjectRevision {
            let canonicalRevision = try await engine.canonicalProjectRevision(files: freshSnapshot.files)
            let legacyRevision = AgentProjectContext.computeRevision(for: freshSnapshot.files)
            guard expectedProjectRevision == canonicalRevision || expectedProjectRevision == legacyRevision else {
                throw StoryProposalApplyError.revisionMismatch
            }
        }
        guard drafts.isEmpty else {
            throw StoryProposalApplyError.unsavedDrafts
        }
        guard conflicts.isEmpty else {
            throw StoryProposalApplyError.unresolvedConflicts
        }

        var workingFiles = freshSnapshot.files
        for patch in patches {
            if case .rawText(let path, _) = patch, workingFiles[path] == nil {
                workingFiles[path] = ""
            }
        }
        let result = try await engine.call(
            "project.applyPatches",
            input: EnginePatchInput(files: workingFiles, patches: patches.map(\.enginePatch)),
            as: EnginePatchResult.self
        )

        var seenPaths = Set<String>()
        let touchedPaths = result.changedPaths + patches.map(\.path).filter { result.files[$0] != freshSnapshot.files[$0] }
        let uniquePaths = touchedPaths.filter { seenPaths.insert($0).inserted }.sorted()
        let changedEntries: [(path: String, previous: String?, next: String)] = uniquePaths.compactMap { path in
            guard let after = result.files[path] else { return nil }
            let before = freshSnapshot.files[path]
            guard (before ?? "") != after || before == nil else { return nil }
            return (path, before, after)
        }
        guard !changedEntries.isEmpty else { return [] }

        let nextPaths = Array(Set(freshSnapshot.paths).union(result.files.keys)).sorted()
        let compilation = try await compile(EngineProjectInput(files: result.files, paths: nextPaths))
        if compilation.diagnostics.contains(where: { $0.severity == .error }) {
            throw StoryProposalApplyError.cannotApply
        }

        var previousContents: [String: String?] = [:]
        var appliedSHA256: [String: String] = [:]
        var targets: [(path: String, url: URL, previousData: Data?, expectedSHA: String?, contentData: Data, contentSHA: String)] = []
        for entry in changedEntries {
            let url = try fileURL(entry.path)
            let previousData = entry.previous.map { Data($0.utf8) }
            let expectedSHA = previousData.map(DraftStore.sha256)
            let contentData = Data(entry.next.utf8)
            let contentSHA = DraftStore.sha256(contentData)
            previousContents[entry.path] = entry.previous
            appliedSHA256[entry.path] = contentSHA
            targets.append((entry.path, url, previousData, expectedSHA, contentData, contentSHA))
        }

        var written: [(path: String, url: URL, previousData: Data?, contentSHA: String)] = []
        var failedPath = ""
        do {
            for target in targets {
                failedPath = target.path
                do {
                    try CoordinatedFiles.write(
                        target.contentData,
                        to: target.url,
                        matching: target.expectedSHA,
                        strict: true,
                        filePresenter: watcher
                    )
                    written.append((target.path, target.url, target.previousData, target.contentSHA))
                }
                catch CoordinatedFiles.WriteError.sourceChanged {
                    throw StoryProposalApplyError.sourceChanged(target.path)
                }
            }
        }
        catch {
            var rollbackFailed: [String] = []
            for entry in written.reversed() {
                do {
                    if let previousData = entry.previousData {
                        try CoordinatedFiles.write(
                            previousData,
                            to: entry.url,
                            matching: entry.contentSHA,
                            strict: true,
                            filePresenter: watcher
                        )
                    }
                    else {
                        try CoordinatedFiles.delete(
                            entry.url,
                            matching: entry.contentSHA,
                            filePresenter: watcher
                        )
                    }
                }
                catch {
                    rollbackFailed.append(entry.path)
                }
            }
            if !rollbackFailed.isEmpty {
                throw StoryProposalApplyError.rollbackIncomplete(
                    failedPath: failedPath,
                    rollbackFailedPaths: rollbackFailed
                )
            }
            throw error
        }

        for target in targets {
            discardDraft(target.path)
        }
        let changedPaths = targets.map(\.path)
        lastProposalUndo = ProjectPatchUndoRecord(
            summary: summary,
            changedPaths: changedPaths,
            previousContents: previousContents,
            appliedSHA256: appliedSHA256,
            appliedAt: .now
        )
        try await load()
        return changedPaths
    }

    /// Undo the last applied AI proposal across every changed file.
    /// When `appliedSHA256` is recorded, refuses to overwrite files changed since apply.
    public func undoLastProposal() async throws {
        guard let record = lastProposalUndo else { return }
        if !record.appliedSHA256.isEmpty {
            guard drafts.isEmpty else {
                throw StoryProposalApplyError.unsavedDrafts
            }
            guard conflicts.isEmpty else {
                throw StoryProposalApplyError.unresolvedConflicts
            }
        }

        // Preflight every file with recorded appliedSHA256 before mutating disk.
        var appliedBytesByPath: [String: Data] = [:]
        for path in record.changedPaths {
            guard let expectedAppliedSHA = record.appliedSHA256[path] else { continue }
            let url = try fileURL(path)
            guard let existing = try? Data(contentsOf: url),
                  DraftStore.sha256(existing) == expectedAppliedSHA else {
                throw StoryProposalApplyError.undoBlocked(path)
            }
            appliedBytesByPath[path] = existing
        }

        var restored: [(path: String, url: URL, previousSHA: String?, appliedData: Data)] = []
        var failedPath = ""
        do {
            for path in record.changedPaths {
                failedPath = path
                let url = try fileURL(path)
                let previous = record.previousContents[path] ?? nil
                if let expectedAppliedSHA = record.appliedSHA256[path],
                   let appliedData = appliedBytesByPath[path] {
                    do {
                        if let previous {
                            let prevData = Data(previous.utf8)
                            try CoordinatedFiles.write(
                                prevData,
                                to: url,
                                matching: expectedAppliedSHA,
                                strict: true,
                                filePresenter: watcher
                            )
                            restored.append((path, url, DraftStore.sha256(prevData), appliedData))
                        }
                        else {
                            try CoordinatedFiles.delete(url, matching: expectedAppliedSHA, filePresenter: watcher)
                            restored.append((path, url, nil, appliedData))
                        }
                    }
                    catch CoordinatedFiles.WriteError.sourceChanged {
                        throw StoryProposalApplyError.undoBlocked(path)
                    }
                }
                else {
                    if let previous {
                        try CoordinatedFiles.write(Data(previous.utf8), to: url, filePresenter: watcher)
                    }
                    else {
                        try CoordinatedFiles.delete(url, filePresenter: watcher)
                    }
                }
            }
        }
        catch {
            var rollbackFailed: [String] = []
            for entry in restored.reversed() {
                do {
                    try CoordinatedFiles.write(
                        entry.appliedData,
                        to: entry.url,
                        matching: entry.previousSHA,
                        strict: true,
                        filePresenter: watcher
                    )
                }
                catch {
                    rollbackFailed.append(entry.path)
                }
            }
            if !rollbackFailed.isEmpty {
                throw StoryProposalApplyError.rollbackIncomplete(
                    failedPath: failedPath,
                    rollbackFailedPaths: rollbackFailed
                )
            }
            throw error
        }
        for path in record.changedPaths where record.appliedSHA256[path] == nil {
            discardDraft(path)
        }
        lastProposalUndo = nil
        try await load()
    }

    public enum StoryProposalApplyError: LocalizedError, Sendable, Equatable {
        case cannotApply
        case projectMismatch
        case unsavedDrafts
        case unresolvedConflicts
        case revisionMismatch
        case sourceChanged(String)
        case rollbackIncomplete(failedPath: String, rollbackFailedPaths: [String])
        case undoBlocked(String)

        public var errorDescription: String? {
            switch self {
            case .cannotApply:
                String(localized: "This proposal did not pass the zero-error gate and cannot be applied.")
            case .projectMismatch:
                String(localized: "This proposal belongs to another project.")
            case .unsavedDrafts:
                String(localized: "Save or discard local drafts before applying this proposal.")
            case .unresolvedConflicts:
                String(localized: "Resolve external file conflicts before applying this proposal.")
            case .revisionMismatch:
                String(localized: "The project changed after this proposal was reviewed. Re-review before applying.")
            case .sourceChanged(let path):
                String(localized: "File changed externally before writing: \(path)")
            case .rollbackIncomplete(let failedPath, let rollbackFailedPaths):
                String(localized: "Applying failed at \(failedPath) and rollback could not restore: \(rollbackFailedPaths.joined(separator: ", "))")
            case .undoBlocked(let path):
                String(localized: "Undo refused because the file changed after apply: \(path)")
            }
        }
    }

    /// Apply a reviewed `EngineStoryProposalReview` using conditional coordinated writes.
    /// Revalidates drafts, conflicts, canonical revision, and per-file SHA-256 baseline before writing.
    @discardableResult
    public func applyStoryProposalReview(_ review: EngineStoryProposalReview) async throws -> [String] {
        guard review.canApply, !review.writes.isEmpty else {
            throw StoryProposalApplyError.cannotApply
        }
        guard drafts.isEmpty else {
            throw StoryProposalApplyError.unsavedDrafts
        }
        guard conflicts.isEmpty else {
            throw StoryProposalApplyError.unresolvedConflicts
        }
        guard let root else {
            throw ProjectLibraryError.unavailable
        }

        let freshSnapshot = try await readSnapshot(root, watcher)
        let currentRevision = try await engine.canonicalProjectRevision(files: freshSnapshot.files)
        guard currentRevision == review.projectRevision else {
            throw StoryProposalApplyError.revisionMismatch
        }
        guard drafts.isEmpty else {
            throw StoryProposalApplyError.unsavedDrafts
        }
        guard conflicts.isEmpty else {
            throw StoryProposalApplyError.unresolvedConflicts
        }

        var targets: [(path: String, url: URL, expected: String, content: String, expectedSHA: String, contentSHA: String)] = []
        var previousContents: [String: String?] = [:]
        var appliedSHA256: [String: String] = [:]
        for write in review.writes {
            let url = try fileURL(write.path)
            let expectedData = Data(write.expected.utf8)
            let contentData = Data(write.content.utf8)
            let expectedSHA = DraftStore.sha256(expectedData)
            let contentSHA = DraftStore.sha256(contentData)
            targets.append((
                write.path,
                url,
                write.expected,
                write.content,
                expectedSHA,
                contentSHA
            ))
            previousContents[write.path] = write.expected
            appliedSHA256[write.path] = contentSHA
        }

        var written: [(path: String, url: URL, expectedData: Data, contentSHA: String)] = []
        var failedPath = ""
        do {
            for target in targets {
                failedPath = target.path
                do {
                    try CoordinatedFiles.write(
                        Data(target.content.utf8),
                        to: target.url,
                        matching: target.expectedSHA,
                        strict: true,
                        filePresenter: watcher
                    )
                    written.append((target.path, target.url, Data(target.expected.utf8), target.contentSHA))
                }
                catch CoordinatedFiles.WriteError.sourceChanged {
                    throw StoryProposalApplyError.sourceChanged(target.path)
                }
            }
        }
        catch {
            // Conditional rollback: never overwrite an intervening external edit, and never swallow failures.
            var rollbackFailed: [String] = []
            for entry in written.reversed() {
                do {
                    try CoordinatedFiles.write(
                        entry.expectedData,
                        to: entry.url,
                        matching: entry.contentSHA,
                        strict: true,
                        filePresenter: watcher
                    )
                }
                catch {
                    rollbackFailed.append(entry.path)
                }
            }
            if !rollbackFailed.isEmpty {
                throw StoryProposalApplyError.rollbackIncomplete(
                    failedPath: failedPath,
                    rollbackFailedPaths: rollbackFailed
                )
            }
            throw error
        }

        let changedPaths = targets.map(\.path)
        lastProposalUndo = ProjectPatchUndoRecord(
            summary: review.summary?.isEmpty == false ? review.summary! : String(localized: "Story Proposal"),
            changedPaths: changedPaths,
            previousContents: previousContents,
            appliedSHA256: appliedSHA256,
            appliedAt: .now
        )
        try await load()
        return changedPaths
    }

    /// The URL of a project-relative path, refusing paths that leave the project.
    public func fileURL(_ path: String) throws -> URL {
        guard let root else { throw ProjectLibraryError.unavailable }
        let components = path.split(separator: "/", omittingEmptySubsequences: false)
        guard !path.isEmpty, !path.hasPrefix("/"), !components.contains(where: { $0.isEmpty || $0 == "." || $0 == ".." }) else {
            throw ProjectLibraryError.invalidName
        }
        return root.appending(path: path)
    }

    // MARK: - Private

    private var isFailed: Bool {
        if case .failed = state { return true }
        return false
    }

    private func relativePath(_ url: URL) -> String? {
        guard let root else { return nil }
        let base = root.standardizedFileURL.path(percentEncoded: false)
        let full = url.standardizedFileURL.path(percentEncoded: false)
        let prefix = base.hasSuffix("/") ? base : base + "/"
        return full.hasPrefix(prefix) ? String(full.dropFirst(prefix.count)) : nil
    }

    @discardableResult
    private func load(source: LoadSource = .local) async throws -> Bool {
        // Explicit reads and local writes must publish before their APIs
        // return. A later notification must not supersede that refresh or
        // count locally written bytes as an external edit. Read disk again
        // after the wait so genuinely concurrent external edits are retained.
        while foregroundLoad != nil {
            await withCheckedContinuation { loadWaiters.append($0) }
        }
        guard state != .closed, state != .gone else { return false }
        if source == .external, state != .ready { return false }
        guard let root else { throw ProjectLibraryError.unavailable }
        loadGeneration += 1
        let generation = loadGeneration
        if source != .external { foregroundLoad = generation }
        defer {
            if foregroundLoad == generation {
                foregroundLoad = nil
                resumeLoadWaiters()
            }
        }
        do {
            let snapshot = try await readSnapshot(root, watcher)
            guard generation == loadGeneration else { return false }
            // Presenter callbacks can be duplicated or arrive after our own
            // save has already refreshed the snapshot. A notification alone
            // does not prove that the project's files changed.
            if source == .external, snapshot == self.snapshot { return false }
            let index = try await engine.call("project.index", input: snapshot.engineInput, as: EngineProjectIndex.self)
            // A broken game.json is a failed check, not a failed project.
            let validation = try? await engine.call("project.validate", input: snapshot.engineInput, as: EngineValidation.self)
            guard generation == loadGeneration else { return false }
            self.snapshot = snapshot
            self.index = index
            self.validation = validation
            if source == .external { externalReloads += 1 }
            lastReloadedAt = .now
            refreshDrafts()
            return true
        } catch {
            // An earlier read can fail after a newer read or close completed.
            guard generation == loadGeneration else { return false }
            throw error
        }
    }

    private func resumeLoadWaiters() {
        let waiters = loadWaiters
        loadWaiters.removeAll()
        for waiter in waiters { waiter.resume() }
    }

    private func invalidateLoads() {
        loadGeneration += 1
        foregroundLoad = nil
        resumeLoadWaiters()
    }

    private func refreshDrafts() {
        drafts = draftStore.all().filter { !stagedDrafts.contains($0.path) }
            + drafts.filter { stagedDrafts.contains($0.path) }
        conflicts = DraftStore.conflicts(for: drafts, with: snapshot?.files ?? [:])
    }

    nonisolated static func readSnapshot(_ root: URL, presenter: ProjectWatcher?) async throws -> ProjectSnapshot {
        try await Task.detached(priority: .userInitiated) {
            try ProjectSnapshot.read(at: root, filePresenter: presenter)
        }.value
    }

    @discardableResult
    func handle(_ event: ProjectWatcher.Event) -> Task<Void, Never>? {
        switch event {
        case .changed:
            pendingReload?.cancel()
            pendingReload = Task { [weak self] in
                try? await Task.sleep(for: Self.debounce)
                guard !Task.isCancelled, let self, self.state == .ready else { return }
                // Only debounce tasks are cancelled by a later notification;
                // in-flight loads use generation checks before publishing.
                self.pendingReload = nil
                await self.reload(source: .external)
            }
        case .moved(let url):
            root = url
            name = url.lastPathComponent
            invalidateLoads()
        case .deleted:
            state = .gone
            invalidateLoads()
            pendingReload?.cancel()
            pendingReload = nil
        }
        return pendingReload
    }
}
