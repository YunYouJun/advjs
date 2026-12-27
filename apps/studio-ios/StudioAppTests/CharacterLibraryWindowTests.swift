import StudioKit
import StudioUI
import SwiftUI
import UIKit
import XCTest
@testable import StudioApp

/// Exercise the production sheet at a reproducible iPad width without changing
/// the shared simulator's multitasking preferences or resizing other apps.
nonisolated final class CharacterLibraryWindowTests: XCTestCase {
    @MainActor
    func testNarrowLibraryWindow() async throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPad only")
        let root = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: root) }
        let directories = StudioDirectories(root: root)
        let account = AccountController(directories: directories, arguments: ["-studioUITesting"])
        guard let library = account.studioLibrary else {
            throw XCTSkip("Requires the local Studio Library issuer")
        }
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive })
        let store = ProjectStore(directories: directories, engine: EngineBridge())
        let record = try await store.create(name: "Narrow", templateID: "school-romance")
        let session = ProjectSession(id: record.id, name: record.name, store: store, directories: directories)
        await session.open()
        let entries = try await session.contentEntries(.character)
        try await account.signIn()
        let cloud = try await library.characters()
        XCTAssertTrue(cloud.contains { $0.id == "web-tide" })

        let view = CharacterLibraryView(session: session, library: library, entries: entries, account: account)
            .environment(\.locale, Locale(identifier: "zh-Hans"))
            .tint(StudioTheme.brand)
        let host = UIHostingController(rootView: view)
        // A scene can restore its full window bounds during layout. Constrain
        // the child instead, so the measured width is independent of Stage Manager.
        let container = UIViewController()
        let window = UIWindow(windowScene: scene)
        window.rootViewController = container
        container.addChild(host)
        host.traitOverrides.horizontalSizeClass = .compact
        host.view.frame = CGRect(x: 0, y: 0, width: 390, height: 760)
        container.view.addSubview(host.view)
        host.didMove(toParent: container)
        window.isHidden = false
        defer { window.isHidden = true }
        window.layoutIfNeeded()

        // Wait for the SwiftUI List to display both the remote and project sections.
        let deadline = ContinuousClock.now.advanced(by: .seconds(15))
        while ContinuousClock.now < deadline {
            if let list = collection(in: host.view), list.numberOfSections >= 2,
               list.numberOfItems(inSection: 0) == cloud.count, !list.visibleCells.isEmpty { break }
            try await Task.sleep(for: .milliseconds(100))
        }
        let list = try XCTUnwrap(collection(in: host.view))
        guard list.numberOfSections >= 2 else {
            return XCTFail("The personal and project character sections did not load")
        }
        XCTAssertEqual(list.numberOfItems(inSection: 0), cloud.count)
        XCTAssertFalse(list.visibleCells.isEmpty)
        XCTAssertEqual(host.view.bounds.width, 390, accuracy: 1)
        let image = UIGraphicsImageRenderer(bounds: host.view.bounds).image { _ in
            host.view.drawHierarchy(in: host.view.bounds, afterScreenUpdates: true)
        }
        let attachment = XCTAttachment(image: image)
        attachment.name = "library-ipad-compact"
        attachment.lifetime = .keepAlways
        add(attachment)
        try await account.signOut()
        await session.close()
    }

    @MainActor
    private func collection(in view: UIView) -> UICollectionView? {
        if let list = view as? UICollectionView { return list }
        for child in view.subviews {
            if let list = collection(in: child) { return list }
        }
        return nil
    }
}
