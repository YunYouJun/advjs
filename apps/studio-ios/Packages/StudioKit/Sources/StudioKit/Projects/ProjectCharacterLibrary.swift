import Foundation

/// The shared project engine validates the ID and computes the destination.
public struct ProjectCharacterFile: Decodable, Equatable, Sendable {
    public let id: String
    public let name: String
    public let path: String
    public let source: String
}

public struct CharacterImportPlan: Sendable {
    public let character: ProjectCharacterFile
    public let previousName: String?
    fileprivate let project: UUID
    fileprivate let destination: String
    fileprivate let previousSource: String?

    public var needsConfirmation: Bool {
        guard let previousSource else { return false }
        return !previousSource.utf8.elementsEqual(character.source.utf8)
    }
}

extension ProjectSession {
    private func readLibrarySource(_ source: String, id: String) async throws -> ProjectCharacterFile {
        try await engine.call("authoring.libraryCharacter", input: ["source": source, "id": id])
    }

    private func requireSavedCharacter(_ path: String) throws {
        guard state == .ready, !hasDraft(path), !conflicts.contains(where: { $0.path == path })
        else { throw ContentAuthoringError.sourceChanged }
    }

    private func characterPath(forID id: String) async throws -> String? {
        let matches = try await contentEntries(.character).filter { $0.contentID == id }
        guard matches.count <= 1 else { throw StudioLibraryError.invalidSource }
        return matches.first?.path
    }

    public func savedCharacter(_ entry: ContentEntry) async throws -> ProjectCharacterFile {
        try requireSavedCharacter(entry.path)
        guard let id = entry.contentID, try await characterPath(forID: id) == entry.path,
              let source = snapshot?.files[entry.path]
        else { throw StudioLibraryError.invalidSource }
        let character = try await readLibrarySource(source, id: id)
        guard character.name == entry.name else { throw ContentAuthoringError.sourceChanged }
        try requireSavedCharacter(entry.path)
        let file = try CoordinatedFiles.read(contentURL(entry.path), filePresenter: watcher)
        guard file == Data(source.utf8) else { throw ContentAuthoringError.sourceChanged }
        return character
    }

    public func planCharacterImport(_ file: LibraryCharacterFile) async throws -> CharacterImportPlan {
        let character = try await readLibrarySource(file.source, id: file.id)
        guard character.name == file.name else { throw StudioLibraryError.invalidSource }
        let destination = try await characterPath(forID: file.id) ?? character.path
        try requireSavedCharacter(destination)
        let previous = snapshot?.files[destination]
        var previousName: String?
        if let previous {
            previousName = try await readLibrarySource(previous, id: file.id).name
        }
        return CharacterImportPlan(
            character: character, previousName: previousName, project: id,
            destination: destination, previousSource: previous
        )
    }

    /// The caller confirms replacement of this source, never a later draft or an external edit.
    public func applyCharacterImport(_ plan: CharacterImportPlan, replace: Bool = false) async throws {
        guard plan.project == id, !plan.needsConfirmation || replace else { throw ContentAuthoringError.sourceChanged }
        let path = plan.destination
        let current = try await characterPath(forID: plan.character.id) ?? plan.character.path
        guard path == current else { throw ContentAuthoringError.sourceChanged }
        try requireSavedCharacter(path)
        let url = try contentURL(path)
        if plan.previousSource == nil, ProjectFolderName.isTaken(url.lastPathComponent, in: url.deletingLastPathComponent()) {
            throw ContentAuthoringError.sourceChanged
        }
        try Task.checkCancellation()
        do {
            try CoordinatedFiles.changeContent(at: url, from: plan.previousSource, to: plan.character.source, filePresenter: watcher)
        }
        catch ContentAuthoringError.sourceChanged {
            await reload()
            throw ContentAuthoringError.sourceChanged
        }
        await reload()
    }
}
