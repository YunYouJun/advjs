import XCTest

@MainActor
private var keyboardIntroductionHandled = false

@MainActor
extension XCTestCase {
    func attachScreenshot(_ app: XCUIApplication, _ name: String) {
        // Use the main screen snapshot on both idioms to avoid iPhone AX IPC timeouts and iPad landscape cropping.
        let screenshot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    @discardableResult
    func waitForPlayerDialogue(_ expected: String, in app: XCUIApplication) -> XCUIElement {
        let texts = app.webViews.firstMatch.staticTexts
        let line = texts.containing(NSPredicate(format: "label CONTAINS %@", expected)).firstMatch
        let chars = Array(expected.filter { !$0.isWhitespace })
        let firstGlyph = texts.matching(NSPredicate(format: "label == %@", chars.first.map(String.init) ?? "")).firstMatch
        let midGlyph = texts.matching(NSPredicate(format: "label == %@", chars.isEmpty ? "" : String(chars[chars.count / 2]))).firstMatch
        let lastGlyph = texts.matching(NSPredicate(format: "label == %@", chars.last.map(String.init) ?? "")).firstMatch
        let deadline = Date().addingTimeInterval(90)
        while Date() < deadline {
            if line.exists { return line }
            // Some WebKit versions expose each animated glyph as a separate static text.
            // Check first, middle, and last glyphs individually to avoid expensive allElementsBoundByIndex AX dumps.
            if !chars.isEmpty, firstGlyph.exists, midGlyph.exists, lastGlyph.exists {
                return firstGlyph
            }
            RunLoop.current.run(until: Date().addingTimeInterval(1.0))
        }
        XCTFail("Timed out waiting for player dialogue '\(expected)'")
        return line.exists ? line : firstGlyph
    }

    /// A fresh simulator can show the system's slide-to-type introduction over
    /// the first keyboard. It accepts typing but intercepts subsequent taps.
    func dismissKeyboardIntroduction(in app: XCUIApplication) {
        let introduction = app.otherElements["UIContinuousPathIntroductionView"].firstMatch
        if keyboardIntroductionHandled {
            guard introduction.exists else { return }
        }
        else {
            keyboardIntroductionHandled = true
            guard introduction.waitForExistence(timeout: 2.5) else { return }
        }
        attachScreenshot(app, "keyboard-introduction")
        let continueButton = introduction.buttons.firstMatch
        XCTAssertTrue(continueButton.waitForExistence(timeout: 5))
        continueButton.tap()
        XCTAssertTrue(introduction.waitForNonExistence(timeout: 5), app.debugDescription)
    }

    func openNewProjectSheet(in app: XCUIApplication) {
        let field = app.textFields["project-name"].firstMatch
        let library = app.buttons["new-project"].firstMatch
        for attempt in 0..<3 {
            if field.exists { return }
            if UIDevice.current.userInterfaceIdiom == .pad, !library.exists {
                let showSidebar = app.buttons["Show Sidebar"].firstMatch
                if showSidebar.waitForExistence(timeout: attempt == 0 ? 8 : 2) {
                    showSidebar.tap()
                }
            }
            if library.waitForExistence(timeout: attempt == 0 ? 30 : 8) {
                library.tap()
                if field.waitForExistence(timeout: 8) { return }
            }
        }
        XCTAssertTrue(field.waitForExistence(timeout: 10), app.debugDescription)
    }

    func createProjectInSheet(
        in app: XCUIApplication,
        name: String,
        template: String = "visual-novel-starter",
        captureTemplates: Bool = false
    ) {
        let field = app.textFields["project-name"].firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 15), app.debugDescription)
        let placeholder = field.placeholderValue ?? "My Visual Novel"
        for _ in 0..<3 {
            field.tap()
            if !app.keyboards.firstMatch.waitForExistence(timeout: 2) {
                field.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
                _ = app.keyboards.firstMatch.waitForExistence(timeout: 2)
            }
            let current = field.value as? String ?? ""
            if current != name {
                if !current.isEmpty, current != placeholder {
                    field.typeKey("a", modifierFlags: .command)
                    field.typeKey(.delete, modifierFlags: [])
                }
                field.typeText(name)
                dismissKeyboardIntroduction(in: app)
            }
            if (field.value as? String) == name { break }
        }
        XCTAssertEqual(field.value as? String, name, app.debugDescription)
        if captureTemplates { attachScreenshot(app, "new-project-template-icons") }
        let templateButton = app.buttons["template-\(template)"].firstMatch
        XCTAssertTrue(templateButton.waitForExistence(timeout: 10), app.debugDescription)
        templateButton.tap()
        let create = app.buttons["create-project"].firstMatch
        let enabled = XCTNSPredicateExpectation(
            predicate: NSPredicate { _, _ in create.exists && create.isEnabled },
            object: nil
        )
        XCTAssertEqual(XCTWaiter.wait(for: [enabled], timeout: 10), .completed, app.debugDescription)
        create.tap()
        XCTAssertTrue(create.waitForNonExistence(timeout: 25), app.debugDescription)
    }

    /// Documents of the App's UI-testing data directory on this simulator,
    /// found through the container metadata next to the test runner's own.
    func studioUITestingDocuments() throws -> URL {
        #if DEBUG
        let bundleIdentifier = "org.advjs.studio.dev"
        #else
        let bundleIdentifier = "org.advjs.studio"
        #endif
        let applications = URL(fileURLWithPath: NSHomeDirectory()).deletingLastPathComponent()
        for container in try FileManager.default.contentsOfDirectory(at: applications, includingPropertiesForKeys: nil) {
            let metadata = container.appending(path: ".com.apple.mobile_container_manager.metadata.plist")
            guard let plist = NSDictionary(contentsOf: metadata),
                  plist["MCMMetadataIdentifier"] as? String == bundleIdentifier else { continue }
            return container.appending(path: "tmp/ui-tests/Documents")
        }
        throw XCTSkip("App container not reachable from the test runner")
    }

    /// Writes as another app would: through file coordination, replacing atomically.
    func coordinatedWrite(_ data: Data, to url: URL) throws {
        var coordinationError: NSError?
        var writeError: Error?
        NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: .forReplacing, error: &coordinationError) { target in
            do { try data.write(to: target, options: .atomic) }
            catch { writeError = error }
        }
        if let error = coordinationError ?? writeError {
            throw error
        }
    }
}
