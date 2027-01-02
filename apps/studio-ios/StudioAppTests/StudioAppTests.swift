import CoreSpotlight
import Foundation
import StudioKit
import SwiftUI
import Testing
import UIKit
@testable import StudioApp

@Suite("App models")
struct StudioAppTests {
    @Test("Keeps system app-language selection available on single-language devices")
    func languageSettings() {
        #expect(Bundle.main.object(forInfoDictionaryKey: "UIPrefersShowingLanguageSettings") as? Bool == true)
        #expect(Bundle.main.developmentLocalization == "en")
        #expect(Bundle.main.localizations.contains("zh-Hans"))
    }

    @Test("Lists one folder at a time from project paths")
    func folderListing() {
        let paths = ["README.md", "adv/chapters/one.adv.md", "adv/chapters/Two.adv.md", "adv/assets/a.png", "adv.config.json", "adv/world.md"]
        let root = FolderListing(paths: paths, folder: "")
        #expect(root.folders == ["adv"])
        #expect(root.files == ["adv.config.json", "README.md"])
        let adv = FolderListing(paths: paths, folder: "adv")
        #expect(adv.folders == ["assets", "chapters"])
        #expect(adv.files == ["world.md"])
        #expect(FolderListing(paths: paths, folder: "adv/chapters").files == ["one.adv.md", "Two.adv.md"])
    }

    @Test("Shows every template the engine offers, in engine order")
    func templates() {
        let list = StarterTemplate.all(templates: nil)
        #expect(list.map(\.id) == ["visual-novel-starter", "school-romance", "mystery-detective", "fantasy-adventure", "modern-urban", "quick-start"])
    }

    @Test("Classifies files for preview")
    func fileKinds() {
        #expect(FileKind(path: "adv/chapters/one.adv.md") == .text)
        #expect(FileKind(path: "adv/assets/a.webp") == .image)
        #expect(FileKind(path: "adv/assets/bgm.m4a") == .audio)
        #expect(FileKind(path: "adv/assets/model.vrm") == .other)
    }
    @Test("Player resources stream byte ranges and restrict filesystem traversal")
    func offlineResources() throws {
        let root = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        let project = root.appending(path: "project")
        try FileManager.default.createDirectory(at: project, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let outside = root.appending(path: "outside.m4a")
        try Data("outside".utf8).write(to: outside)
        let inside = project.appending(path: "theme.m4a")
        try Data("0123456789".utf8).write(to: inside)
        try FileManager.default.createSymbolicLink(at: project.appending(path: "link.m4a"), withDestinationURL: outside)

        let response = PlayerSchemeHandler.read(root: project, path: ["theme.m4a"], range: "bytes=3-5", head: false)
        #expect(response.status == 206)
        #expect(response.headers["Content-Type"] == "audio/mp4")
        #expect(response.headers["Content-Range"] == "bytes 3-5/10")
        #expect(response.data == Data("345".utf8))
        #expect(PlayerSchemeHandler.read(root: project, path: ["link.m4a"], range: nil, head: false).status == 404)
        #expect(PlayerSchemeHandler.read(root: project, path: ["theme.m4a"], range: "bytes=12-", head: false).status == 416)

        for value in ["advjs-player://project/%2E%2E/outside.m4a", "advjs-player://project/adv%2Ftheme.m4a", "advjs-player://other/theme.m4a", "file:///theme.m4a"] {
            #expect(PlayerSchemeHandler.segments(of: try #require(URL(string: value))) == nil)
        }
    }

    @Test("TextKit 2 editor applies syntax colors and inline diagnostic underlines cleanly")
    @MainActor
    func advScriptTextViewLayout() throws {
        let editor = AdvScriptTextView.ScriptEditor(usingTextLayoutManager: true)
        let state = AdvScriptTextView.HighlightState()
        let sample = "---\ntitle: Night\n---\n\n> Hello\n\n- [Broken](#missing)\n"
        editor.text = sample
        state.update(text: sample, diagnostics: [7: .error])
        let validator = AdvScriptTextView.makeRenderingValidator(state: state)
        editor.textLayoutManager?.renderingAttributesValidator = validator
        editor.frame = CGRect(x: 0, y: 0, width: 320, height: 480)
        editor.layoutIfNeeded()
        if let manager = editor.textLayoutManager {
            manager.ensureLayout(for: manager.documentRange)
        }
        #expect(state.severity(atUTF16Offset: 0) == nil)
        #expect(state.severity(atUTF16Offset: (sample as NSString).range(of: "[Broken]").location) == .error)
    }

    @Test("KeychainVault saves, loads, and clears sessions without SecItemAdd entitlement errors")
    func keychainVaultRoundTrip() throws {
        let vault = KeychainVault(service: "org.advjs.studio.test.\(UUID().uuidString)")
        defer { try? vault.clearSession() }

        let session = IdentitySession(
            accessToken: "test-access",
            refreshToken: "test-refresh",
            expiresAt: Date(timeIntervalSince1970: 1_900_000_000),
            subject: "uid_keychain_test",
            profile: AccountProfile(
                uid: "uid_keychain_test",
                displayName: "Keychain Test",
                phoneNumber: "+86 138****0000",
                accountStatus: "active"
            )
        )
        try vault.saveSession(session)
        let loaded = try vault.loadSession()
        #expect(loaded?.subject == session.subject)
        #expect(loaded?.accessToken == session.accessToken)
        #expect(loaded?.refreshToken == session.refreshToken)
        #expect(loaded?.profile == session.profile)

        try vault.clearSession()
        #expect(try vault.loadSession() == nil)
    }

    @Test("QRCodeGenerator and ProjectShareCardView produce scannable non-empty images")
    @MainActor
    func shareQRAndCardRendering() throws {
        let shareURL = try #require(StudioCanonicalLinks.projectShareURL(projectID: "harbor-story"))
        let qr = try #require(QRCodeGenerator.image(for: shareURL.absoluteString, dimension: 200))
        #expect(qr.size.width >= 200)
        #expect(qr.size.height >= 200)
        #expect(QRCodeGenerator.image(for: "") == nil)

        let card = ProjectShareCardView(
            name: "Harbor Story",
            summary: "A rainy harbor mystery.",
            canonicalURL: shareURL,
            chapters: 3,
            characters: 2,
            scenes: 4,
            qrImage: qr
        )
        let renderer = ImageRenderer(content: card)
        renderer.scale = 2
        let png = try #require(renderer.uiImage?.pngData())
        #expect(png.count > 1024)
    }

    @Test("Bundled PrivacyInfo.xcprivacy and Info.plist compliance keys are complete")
    func privacyManifestAndComplianceKeys() throws {
        let privacyURL = try #require(Bundle.main.url(forResource: "PrivacyInfo", withExtension: "xcprivacy"))
        let data = try Data(contentsOf: privacyURL)
        let raw = try PropertyListSerialization.propertyList(from: data, format: nil)
        let dict = try #require(raw as? [String: Any])
        #expect(dict["NSPrivacyTracking"] as? Bool == false)
        #expect((dict["NSPrivacyCollectedDataTypes"] as? [Any])?.isEmpty == true)
        let apis = try #require(dict["NSPrivacyAccessedAPITypes"] as? [[String: Any]])
        #expect(apis.count == 4)

        #expect((Bundle.main.object(forInfoDictionaryKey: "NSCameraUsageDescription") as? String)?.isEmpty == false)
        #expect((Bundle.main.object(forInfoDictionaryKey: "NSPhotoLibraryUsageDescription") as? String)?.isEmpty == false)
        #expect((Bundle.main.object(forInfoDictionaryKey: "NSDocumentsFolderUsageDescription") as? String)?.isEmpty == false)
        #expect(Bundle.main.object(forInfoDictionaryKey: "ITSAppUsesNonExemptEncryption") as? Bool == false)
    }

    @Test("CoreSpotlight activity identifiers map projects and characters back to project UUID")
    @MainActor
    func spotlightIdentifierParsing() {
        let projectID = UUID()
        let projectActivity = NSUserActivity(activityType: CSSearchableItemActionType)
        projectActivity.userInfo = [CSSearchableItemActivityIdentifier: "advjs:project:\(projectID.uuidString)"]
        #expect(StudioSpotlightIndexer.projectID(from: projectActivity) == projectID)

        let charActivity = NSUserActivity(activityType: CSSearchableItemActionType)
        charActivity.userInfo = [CSSearchableItemActivityIdentifier: "advjs:character:\(projectID.uuidString):hero"]
        #expect(StudioSpotlightIndexer.projectID(from: charActivity) == projectID)

        let invalidActivity = NSUserActivity(activityType: CSSearchableItemActionType)
        invalidActivity.userInfo = [CSSearchableItemActivityIdentifier: "advjs:project:not-a-uuid"]
        #expect(StudioSpotlightIndexer.projectID(from: invalidActivity) == nil)
    }

    @Test("Opening a 50-chapter project settles within the 1.5s budget")
    @MainActor
    func fiftyChapterProjectOpenBudget() async throws {
        let root = FileManager.default.temporaryDirectory.appending(path: "fifty-ch-\(UUID().uuidString)", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }

        let directories = StudioDirectories(root: root)
        let library = ProjectLibrary(directories: directories)
        let record = try await library.create(name: "Fifty Chapters", templateID: "visual-novel-starter")
        let access = try await library.store.resolve(record.id)
        let projectURL = access.url
        access.stopAccessing()
        let chaptersDir = projectURL.appending(path: "adv/chapters", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: chaptersDir, withIntermediateDirectories: true)
        for index in 2...50 {
            let slug = String(format: "%02d", index)
            let chapterText = "---\ntitle: Chapter \(index)\n---\n\n> Line in chapter \(index).\n"
            try Data(chapterText.utf8).write(to: chaptersDir.appending(path: "\(slug).adv.md"))
        }

        let start = ContinuousClock.now
        let session = ProjectSession(id: record.id, name: record.name, store: library.store, directories: library.directories)
        await session.open()
        let elapsed = ContinuousClock.now - start
        let readyState = session.state
        let chapterCount = session.index?.chapters.count ?? 0
        await session.close()

        #expect(readyState == .ready)
        #expect(chapterCount >= 50)
        let seconds = Double(elapsed.components.seconds) + Double(elapsed.components.attoseconds) / 1e18
        #expect(seconds < 1.5, "50-chapter open took \(seconds)s")
    }

    @Test("StudioAlert maps StudioLibraryError to readable localized copy")
    func studioLibraryErrorAlertCopy() {
        for error in [StudioLibraryError.conflict, .invalidSource, .quota, .integrity, .unavailable] {
            let message = StudioAlert.describe(error)
            #expect(!message.isEmpty)
            #expect(!message.contains("StudioLibraryError"))
            #expect(message == error.errorDescription)
        }
    }
}
