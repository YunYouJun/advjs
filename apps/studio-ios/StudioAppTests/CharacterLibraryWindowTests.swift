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
        // The loading spinner and retry action each occupy one row. Both the
        // standalone fixture and the Web handoff suite supply at least two.
        guard cloud.count >= 2 else {
            return XCTFail("Prepare the library with both the Web test character and web-tide")
        }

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

        // Wait for actual cells on screen. The collection can have the final
        // data-source count while it is still displaying the previous layout.
        let deadline = ContinuousClock.now.advanced(by: .seconds(15))
        while !libraryVisible(in: host.view, expected: cloud.count) {
            guard ContinuousClock.now < deadline else {
                return XCTFail("Timed out waiting for the first two library rows")
            }
            try await Task.sleep(for: .milliseconds(100))
        }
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
    private func libraryVisible(in view: UIView, expected: Int) -> Bool {
        if let list = view as? UICollectionView, list.numberOfSections >= 2,
           list.numberOfItems(inSection: 0) == expected, !list.hasUncommittedUpdates {
            let visible = list.indexPathsForVisibleItems
            return visible.contains(IndexPath(item: 0, section: 0)) &&
                visible.contains(IndexPath(item: 1, section: 0))
        }
        return view.subviews.contains { libraryVisible(in: $0, expected: expected) }
    }
}
