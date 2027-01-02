import Foundation
import Testing
import YunleAuth
@testable import StudioKit

@MainActor
@Suite("Personal character library")
struct StudioLibraryTests {
    nonisolated private static let origin = ProcessInfo.processInfo.environment["ADVJS_STUDIO_API_ORIGIN"]
    private let source = "---\nid: 梅\nname: 小梅\ncustom: { season: spring }\n---\n\n## 随笔\n\n渡口的信。\n"

    private func open(_ studio: TemporaryStudio) async throws -> ProjectSession {
        let store = ProjectStore(directories: studio.directories, engine: EngineBridge())
        let record = try await store.create(name: "Library", templateID: "school-romance")
        let session = ProjectSession(id: record.id, name: record.name, store: store, directories: studio.directories)
        await session.open()
        return session
    }

    private var remote: LibraryCharacterFile {
        LibraryCharacterFile(id: "梅", name: "小梅", revision: "1", source: source)
    }

    @Test("The local integration cannot select an external account server")
    func originValidation() {
        #expect(StudioLibraryClient(localOrigin: "http://127.0.0.1:4380", ephemeral: true) != nil)
        for invalid in ["https://api.yunle.fun", "http://localhost.example", "http://name@localhost", "http://localhost/x", "http://localhost:4380?test"] {
            #expect(StudioLibraryClient(localOrigin: invalid) == nil)
        }
    }

    @Test("Production uses the registered callback and a Studio-only resource")
    func productionAuthorization() async throws {
        let client = StudioLibraryClient.production(ephemeral: true)
        #expect(!client.isLocal)
        #expect(try await client.restoreSession() == .signedOut)
        var inspected = false
        do {
            _ = try await client.signIn { request in
                let url = request.authorizationURL
                #expect(url.scheme == "https")
                #expect(url.host == "auth.yunle.fun")
                #expect(url.path == "/api/auth/oauth2/authorize")
                let items = try #require(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems)
                func field(_ name: String) -> String? { items.first { $0.name == name }?.value }
                #expect(field("client_id") == "advjs-studio-ios")
                #expect(field("redirect_uri") == "org.advjs.studio:/oauth/callback")
                #expect(field("resource") == "https://advjs-api.yunle.fun")
                #expect(field("prompt") == "login consent")
                #expect(field("code_challenge_method") == "S256")
                #expect(Set((field("scope") ?? "").split(separator: " ")) == ["openid", "profile", "offline_access"])
                inspected = true
                throw IdentityError.cancelled
            }
            Issue.record("Unexpected sign-in without a callback")
        }
        catch {
            #expect(inspected)
        }
        #expect(try await client.restoreSession() == .signedOut)
    }

    @Test("Import keeps author bytes, rejects invalid identity and respects unsaved work")
    func importAndEdit() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let session = try await open(studio)
        let plan = try await session.planCharacterImport(remote)
        #expect(!plan.needsConfirmation)
        try await session.applyCharacterImport(plan)
        await session.close()
        await session.open()
        let entry = try #require(try await session.contentEntries(.character).first { $0.contentID == "梅" })
        let saved = try await session.savedCharacter(entry)
        #expect(saved.path == "adv/characters/梅.character.md")
        #expect(Data(saved.source.utf8) == Data(source.utf8))
        let invalid = LibraryCharacterFile(id: "other", name: remote.name, revision: "1", source: source)
        await #expect(throws: (any Error).self) { try await session.planCharacterImport(invalid) }
        let changed = LibraryCharacterFile(id: remote.id, name: remote.name, revision: "2", source: source + "New\n")
        let update = try await session.planCharacterImport(changed)
        #expect(update.needsConfirmation)
        await #expect(throws: ContentAuthoringError.self) { try await session.applyCharacterImport(update) }
        session.stageDraft("pending", for: saved.path, basedOn: source)
        await #expect(throws: ContentAuthoringError.self) { try await session.applyCharacterImport(update, replace: true) }
        await #expect(throws: ContentAuthoringError.self) { try await session.savedCharacter(entry) }
        #expect(session.text(at: saved.path) == "pending")
        session.discardDraft(saved.path)
        let url = try session.contentURL(saved.path)
        try CoordinatedFiles.write(Data((source + "external").utf8), to: url)
        await #expect(throws: ContentAuthoringError.self) { try await session.applyCharacterImport(update, replace: true) }
        #expect(try CoordinatedFiles.read(url) == Data((source + "external").utf8))
        let latest = try await session.planCharacterImport(changed)
        try await session.applyCharacterImport(latest, replace: true)
        #expect(try CoordinatedFiles.read(url) == Data(changed.source.utf8))
        await session.close()
    }

    @Test("Renamed files keep their paths and duplicate IDs never pick an arbitrary character")
    func renamedFiles() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let session = try await open(studio)
        let original = try await session.planCharacterImport(remote)
        let url = try session.contentURL("adv/characters/plum.character.md")
        try CoordinatedFiles.write(Data(source.utf8), to: url)
        await session.reload()
        await #expect(throws: ContentAuthoringError.self) { try await session.applyCharacterImport(original) }
        let entry = try #require(try await session.contentEntries(.character).first { $0.contentID == "梅" })
        #expect(try await session.savedCharacter(entry).source == source)
        let update = LibraryCharacterFile(id: remote.id, name: remote.name, revision: "2", source: source + "日记\n")
        let plan = try await session.planCharacterImport(update)
        #expect(plan.needsConfirmation)
        try await session.applyCharacterImport(plan, replace: true)
        #expect(try CoordinatedFiles.read(url) == Data(update.source.utf8))
        #expect(session.snapshot?.files[original.character.path] == nil)
        try CoordinatedFiles.write(Data(source.utf8), to: session.contentURL(original.character.path))
        await session.reload()
        await #expect(throws: StudioLibraryError.invalidSource) { try await session.savedCharacter(entry) }
        await #expect(throws: StudioLibraryError.invalidSource) { try await session.planCharacterImport(remote) }
        await session.close()
    }

    /// Only the browser presentation is substituted. The SDK exchanges its
    /// code and PKCE verifier with the running local issuer and reads user info.
    private func signIn(second: Bool = false) async throws -> StudioLibraryClient {
        let client = try #require(StudioLibraryClient(localOrigin: Self.origin, ephemeral: true))
        let profile = try await client.signIn { request in
            var url = request.authorizationURL
            if second { url.append(queryItems: [URLQueryItem(name: "login_hint", value: "second-author")]) }
            let (_, response) = try await EphemeralURLTransport.shared.send(URLRequest(url: url))
            let location = try #require(response.value(forHTTPHeaderField: "Location"))
            return try #require(URL(string: location))
        }
        #expect(profile.uid == (second ? "local-studio-second-author" : "local-studio-author"))
        #expect(try await client.restoreSession() == .signedIn(profile))
        return client
    }

    /// The same fixture as CharacterLibraryUITests. This also runs on macOS
    /// with the project engine when the iOS UI runner is unavailable.
    @Test("Edit a Web Studio character through the native project session",
          .enabled(if: Self.origin != nil && ProcessInfo.processInfo.environment["ADVJS_STUDIO_HANDOFF"] == "kit"))
    func webHandoff() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let client = try await signIn()
        let session = try await open(studio)
        let selected = try #require(try await client.characters().first { $0.id == "web-tide" })
        try #require(selected.name == "晚潮")
        let web = try await client.character(selected)
        let plan = try await session.planCharacterImport(web)
        try await session.applyCharacterImport(plan)
        let path = plan.character.path
        let document = try await session.contentDocument(.character, path: path)
        #expect(document.savedSource == web.source)
        _ = try await session.stageContent(.character, path: path, document: document, changes: ["name": .string("StudioKit Tide")])
        try await session.saveContent(path)
        await session.close()
        await session.open()
        let entry = try #require(try await session.contentEntries(.character).first { $0.contentID == selected.id })
        let saved = try await session.savedCharacter(entry)
        #expect(saved.name == "StudioKit Tide")
        #expect(saved.source.contains("season: spring"))
        #expect(saved.source.contains("渡口的信。"))
        let updated = try await client.save(saved, expectedRevision: selected.revision)
        #expect(updated.revision != selected.revision)
        #expect(try await client.character(updated).source == saved.source)
        await session.close()
        await client.signOut()
    }

    @Test("Two local SDK accounts exchange characters and private files", .enabled(if: Self.origin != nil))
    func localService() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let session = try await open(studio)
        let first = try await signIn()
        let second = try await signIn(second: true)
        let id = "梅-\(UUID().uuidString.prefix(8))"
        let original = LibraryCharacterFile(
            id: id, name: remote.name, revision: "1",
            source: source.replacingOccurrences(of: "id: 梅", with: "id: \(id)")
        )
        let file = try await session.planCharacterImport(original).character
        let saved = try await first.save(file, expectedRevision: nil)
        let listed = try #require(try await first.characters().first { $0.id == id })
        #expect(listed == saved)
        #expect(try await first.character(listed).source == file.source)
        let next = try await first.save(file, expectedRevision: saved.revision)
        #expect(next.revision != saved.revision)
        await #expect(throws: StudioLibraryError.conflict) { try await first.save(file, expectedRevision: saved.revision) }
        await #expect(throws: StudioLibraryError.conflict) { try await first.character(listed) }
        #expect(try await !second.characters().contains { $0.id == id })
        await #expect(throws: StudioLibraryError.unavailable) { try await second.character(next) }
        let prefix = "adv-projects/\(id)/"
        let key = prefix + "adv/characters/梅+初稿 1.character.md"
        let bytes = Data(file.source.utf8)
        _ = try await first.upload(key: key, data: bytes, contentType: "text/markdown; charset=utf-8")
        #expect(try await first.listFiles(prefix: prefix).map(\.key) == [key])
        let spaced = key.replacingOccurrences(of: "+", with: " ")
        let otherBytes = Data("different project file".utf8)
        _ = try await first.upload(key: spaced, data: otherBytes, contentType: "text/markdown")
        #expect(try await first.download(key: spaced) == otherBytes)
        #expect(try await first.download(key: key) == bytes)
        #expect(try await second.listFiles(prefix: prefix).isEmpty)
        await #expect(throws: StudioLibraryError.unavailable) { try await second.download(key: key) }
        try await first.deleteAsset(key: key)
        #expect(try await first.listFiles(prefix: prefix).map(\.key) == [spaced])
        try await first.deleteAsset(key: spaced)
        #expect(try await first.listFiles(prefix: prefix).isEmpty)
        await first.signOut()
        await #expect(throws: IdentityError.sessionExpired) { try await first.characters() }
        await session.close()
    }

    @Test("Open the private scene project synced by Web Studio",
          .enabled(if: Self.origin != nil && ProcessInfo.processInfo.environment["ADVJS_STUDIO_HANDOFF"] == "scene"))
    func webScene() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let client = try await signIn()
        let other = try await signIn(second: true)
        let sync = CloudSyncEngine(assets: client, directories: studio.directories)
        #expect(try await sync.testConnection() == CloudAssetsHealth())
        let project = try #require(try await sync.listCloudProjects().first {
            $0.slug.hasPrefix("ferry-") && $0.slug.count > 6 && $0.slug.dropFirst(6).allSatisfy(\.isNumber)
        })
        let prefix = "adv-projects/\(project.slug)/"
        #expect(try await other.listFiles(prefix: prefix).isEmpty)
        let library = ProjectLibrary(directories: studio.directories)
        let record = try await sync.downloadWorkingCopy(remoteSlug: project.slug, into: library)
        let session = ProjectSession(id: record.id, name: record.name, store: library.store, directories: studio.directories)
        await session.open()
        try #require(session.state == .ready)
        let scene = try await session.contentDocument(.scene, path: "adv/scenes/pier.md")
        let assetID = try #require(scene.data["assetId"]?.string)
        let image = try #require(try await session.sceneImagePath(assetID: assetID))
        #expect(session.snapshot?.paths.contains(image) == true)
        let url = try #require(session.localImageURL(image))
        let data = try Data(contentsOf: url)
        let digest = DraftStore.sha256(data)
        #expect(image == "adv/assets/scenes/pier/background.\(digest).webp")
        #expect(scene.data["assetId"] == .string("background/pier-\(digest.prefix(16))"))
        #expect(try NormalizedProjectImage.read(data).data == data)
        #expect(scene.data["src"] == nil)
        let player = try await session.buildPlayer(try session.sourceInput(.saved), baseURL: URL(string: "advjs-player://project/")!)
        #expect(player.diagnostics.filter { $0.severity == .error }.isEmpty)
        let config = try JSONDecoder().decode(ContentData.self, from: try #require(player.gameConfigJSON))
        let pier = try #require(config["scenes"]?.array?.first { $0.object?["id"]?.string == "pier" })
        #expect(pier.object?["src"]?.string == "advjs-player://project/\(image)")

        // Exercise the form's upload action on a disposable copy of the Web project.
        let slug = "native-\(UUID().uuidString.lowercased())"
        let uploaded = try await sync.publishSceneAsset(session: session, remoteSlug: slug, relativePath: image)
        #expect(uploaded.key == "adv-projects/\(slug)/\(image)")
        #expect(uploaded.contentType == "image/webp" && uploaded.bytes == data.count)
        #expect(try await client.download(key: uploaded.key) == data)
        await #expect(throws: StudioLibraryError.unavailable) { try await other.download(key: uploaded.key) }
        try await client.deleteAsset(key: uploaded.key)
        await session.close()
    }

    @Test("StudioLibraryError exposes localized messages and restore preserves offline sessions")
    func errorDescriptionsAndOfflineRestore() async throws {
        for error in [StudioLibraryError.conflict, .invalidSource, .quota, .integrity, .unavailable] {
            let message = try #require(error.errorDescription)
            #expect(!message.isEmpty)
            #expect(!message.contains("StudioLibraryError"))
        }

        let guest = try await StudioLibraryClient.resolveRestoreState(snapshot: AuthSnapshot(status: .guest)) { @Sendable in
            Issue.record("Guest restore should not call health")
        }
        #expect(guest == .signedOut)

        let reauth = try await StudioLibraryClient.resolveRestoreState(snapshot: AuthSnapshot(status: .reauthRequired, uid: "u1", displayName: "Author")) { @Sendable in
            Issue.record("Reauth-required restore should not call health")
        }
        #expect(reauth == .expired(IdentityError.sessionExpired.errorDescription))

        let authenticated = AuthSnapshot(
            status: .authenticated,
            uid: "u1",
            sessionID: "s1",
            displayName: "Author",
            avatarURL: "https://cdn.example.com/a.png"
        )
        let offline = try await StudioLibraryClient.resolveRestoreState(snapshot: authenticated) { @Sendable in
            throw URLError(.notConnectedToInternet)
        }
        #expect(offline == .signedIn(AccountProfile(
            uid: "u1",
            displayName: "Author",
            avatarURL: URL(string: "https://cdn.example.com/a.png")
        )))

        let expired = try await StudioLibraryClient.resolveRestoreState(snapshot: authenticated) { @Sendable in
            throw IdentityError.sessionExpired
        }
        #expect(expired == .expired(IdentityError.sessionExpired.errorDescription))
    }
}
