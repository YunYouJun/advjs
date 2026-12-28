import XCTest

/// Opt in only with the local issuer and a Web Studio "web-tide" character.
@MainActor
final class CharacterLibraryUITests: XCTestCase {
    private let tablet = UIDevice.current.userInterfaceIdiom == .pad
    private let origin = ProcessInfo.processInfo.environment["ADVJS_STUDIO_API_ORIGIN"]

    override func setUp() async throws {
        try XCTSkipUnless(origin != nil, "Requires a loopback Studio Library test server")
        continueAfterFailure = false
    }

    private func button(_ id: String, _ app: XCUIApplication) -> XCUIElement {
        let element = app.buttons[id].firstMatch
        XCTAssertTrue(element.waitForExistence(timeout: 30), "Missing \(id)\n\(app.debugDescription)")
        return element
    }

    // The list is lazy. Search avoids relying on the number of previously saved characters.
    private func projectCharacter(_ id: String, _ app: XCUIApplication) throws -> XCUIElement {
        let identifier = "library-save-\(id)"
        let row = app.buttons[identifier].firstMatch
        if row.exists && row.isHittable { return row }
        let search = try XCTUnwrap(app.searchFields.allElementsBoundByIndex.first { $0.isHittable })
        search.tap()
        search.typeText("\(id)\n")
        return button(identifier, app)
    }

    private func replacement(_ app: XCUIApplication) -> XCUIElement {
        // A system confirmation dialog can expose just the action's label on iPad.
        app.buttons.matching(NSPredicate(format: "identifier == 'library-replace' OR label == 'Replace Character'")).firstMatch
    }

    private func openLibrary(chinese: Bool) throws -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment["ADVJS_STUDIO_API_ORIGIN"] = origin
        app.launchArguments = [
            "-studioUITesting", "-studioResetData", "-appearance", chinese ? "dark" : "light",
            "-AppleLanguages", chinese ? "(zh-Hans)" : "(en)", "-AppleLocale", chinese ? "zh_CN" : "en_US",
        ]
        app.launch()
        if app.tabBars.buttons.firstMatch.exists { app.tabBars.buttons.firstMatch.tap() }
        if tablet, !app.buttons["new-project"].firstMatch.waitForExistence(timeout: 5) {
            app.typeKey("n", modifierFlags: .command)
        }
        openNewProjectSheet(in: app)
        createProjectInSheet(in: app, name: "Tide", template: "school-romance")
        let content = app.descendants(matching: .any)["story-content-section"].firstMatch
        XCTAssertTrue(content.waitForExistence(timeout: 25), app.debugDescription)
        content.tap()
        button("content-list-character", app).tap()
        button("character-library", app).tap()
        button("library-sign-in", app).tap()
        _ = button("library-import-web-tide", app)
        return app
    }

    func testWebCharacterImportEditAndUpdate() throws {
        let original = XCUIDevice.shared.orientation
        if tablet { XCUIDevice.shared.orientation = .landscapeLeft }
        defer { if original.isPortrait || original.isLandscape { XCUIDevice.shared.orientation = original } }
        let app = try openLibrary(chinese: false)
        let device = tablet ? "ipad" : "iphone"
        attachScreenshot(app, "library-\(device)-en-light")
        button("library-import-web-tide", app).tap()
        button("library-message-ok", app).tap()
        let file = try studioUITestingDocuments().appending(path: "Tide/adv/characters/web-tide.character.md")
        let imported = try String(contentsOf: file, encoding: .utf8)
        XCTAssertTrue(imported.contains("custom:"))
        XCTAssertTrue(imported.contains("渡口的信。"))
        let local = try projectCharacter("ye-qing", app)
        local.tap()
        if replacement(app).waitForExistence(timeout: 2) {
            replacement(app).tap()
        }
        button("library-message-ok", app).tap()
        _ = button("library-import-ye-qing", app)
        button("library-done", app).tap()

        button("content-entry-adv/characters/web-tide.character.md", app).tap()
        let field = app.textFields["content-name"].firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 15))
        let next = tablet ? "Tablet Tide" : "Phone Tide"
        field.clearAndType(next)
        XCTAssertEqual(field.value as? String, next)
        let save = button("save-content", app)
        let enabled = XCTNSPredicateExpectation(predicate: NSPredicate(format: "enabled == true"), object: save)
        XCTAssertEqual(XCTWaiter.wait(for: [enabled], timeout: 10), .completed)
        save.tap()
        XCTAssertTrue(save.wait(for: \.isEnabled, toEqual: false, timeout: 10))
        XCTAssertTrue(app.navigationBars[next].firstMatch.waitForExistence(timeout: 10))
        app.navigationBars[next].buttons.firstMatch.tap()
        button("character-library", app).tap()
        _ = button("library-import-web-tide", app)
        try projectCharacter("web-tide", app).tap()
        let replace = replacement(app)
        XCTAssertTrue(replace.waitForExistence(timeout: 15), app.debugDescription)
        attachScreenshot(app, "library-\(device)-confirm")
        replace.tap()
        button("library-message-ok", app).tap()
        let remote = button("library-import-web-tide", app)
        XCTAssertTrue(remote.label.contains(next), remote.label)
        button("library-refresh", app).tap()
        XCTAssertTrue(button("library-import-web-tide", app).label.contains(next))
        let changed = try String(contentsOf: file, encoding: .utf8)
        XCTAssertTrue(changed.contains("custom:"))
        XCTAssertTrue(changed.contains("渡口的信。"))
    }

    func testChineseLibraryInDarkMode() throws {
        let original = XCUIDevice.shared.orientation
        if tablet { XCUIDevice.shared.orientation = .portrait }
        defer { if original.isPortrait || original.isLandscape { XCUIDevice.shared.orientation = original } }
        let app = try openLibrary(chinese: true)
        XCTAssertTrue(app.navigationBars["个人角色库"].firstMatch.waitForExistence(timeout: 10))
        let device = tablet ? "ipad" : "iphone"
        attachScreenshot(app, "library-\(device)-zh-dark")
        button("library-import-web-tide", app).tap()
        button("library-message-ok", app).tap()
        button("library-done", app).tap()
        _ = button("content-entry-adv/characters/web-tide.character.md", app)
    }
}
