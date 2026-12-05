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
}
