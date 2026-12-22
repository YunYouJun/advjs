import XCTest

@MainActor
final class ChapterPlaytestUITests: XCTestCase {
    private var originalOrientation: UIDeviceOrientation?

    override func setUp() async throws {
        continueAfterFailure = false
        if UIDevice.current.userInterfaceIdiom == .pad {
            originalOrientation = XCUIDevice.shared.orientation
            XCUIDevice.shared.orientation = .landscapeLeft
        }
    }

    override func tearDown() async throws {
        if let originalOrientation, originalOrientation.isPortrait || originalOrientation.isLandscape {
            XCUIDevice.shared.orientation = originalOrientation
        }
    }

    private func openNewProject(_ app: XCUIApplication, name: String, template: String = "visual-novel-starter", captureTemplates: Bool = false) {
        app.launchArguments = ["-studioUITesting", "-studioResetData", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        openNewProjectSheet(in: app)

        createProjectInSheet(in: app, name: name, template: template, captureTemplates: captureTemplates)
    }

    private func openChapters(_ app: XCUIApplication) {
        if UIDevice.current.userInterfaceIdiom == .pad {
            let section = app.buttons["project-section-chapters"].firstMatch
            XCTAssertTrue(section.waitForExistence(timeout: 30), app.debugDescription)
            section.tap()
            return
        }
        let overview = app.buttons["Overview"]
        XCTAssertTrue(overview.waitForExistence(timeout: 30), app.debugDescription)
        overview.tap()
        let tile = app.buttons["overview-chapters"].firstMatch
        XCTAssertTrue(tile.waitForExistence(timeout: 20), app.debugDescription)
        tile.tap()
    }

    private func writeChapterDraft(_ app: XCUIApplication, project name: String,
                                   template: String = "visual-novel-starter",
                                   body: String = "\n> Draft lighthouse at night.\n") {
        openNewProject(app, name: name, template: template)
        openChapters(app)
        let newChapter = app.buttons["new-chapter"]
        XCTAssertTrue(newChapter.waitForExistence(timeout: 15), app.debugDescription)
        newChapter.tap()
        let filename = app.alerts.textFields.firstMatch
        XCTAssertTrue(filename.waitForExistence(timeout: 5))
        filename.tap()
        filename.typeText("02")
        XCTAssertEqual(filename.value as? String, "02")
        let create = app.alerts.buttons["Create"]
        create.tap()
        if !create.waitForNonExistence(timeout: 2), UIDevice.current.userInterfaceIdiom == .pad {
            // The software keyboard can still be settling after entering the filename.
            let center = create.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            for _ in 0..<2 where create.exists {
                center.tap()
                if create.waitForNonExistence(timeout: 2) { break }
            }
        }
        XCTAssertTrue(create.waitForNonExistence(timeout: 5), "The chapter prompt did not submit the filename")

        let chapter = app.buttons["chapter-adv/chapters/02.adv.md"]
        XCTAssertTrue(chapter.waitForExistence(timeout: 10))
        chapter.tap()
        let title = app.textFields["chapter-title"]
        XCTAssertTrue(title.waitForExistence(timeout: 10))
        title.tap()
        title.typeText(" Night")
        attachScreenshot(app, "chapter-form")

        let source = app.buttons["Source File"].firstMatch
        XCTAssertTrue(source.exists)
        source.tap()
        let editor = app.textViews["chapter-source"]
        XCTAssertTrue(editor.waitForExistence(timeout: 10))
        XCTAssertTrue((editor.value as? String)?.contains("Night") == true)
        editor.tap()
        // The end of the existing metadata is the document end.
        editor.typeKey(.end, modifierFlags: .command)
        editor.typeText(body)
        attachScreenshot(app, "chapter-source-draft")
    }

    func testChapterSavePreservesFormAndSource() throws {
        let app = XCUIApplication()
        writeChapterDraft(app, project: "Chapter Author", template: "school-romance")
        let editor = app.textViews["chapter-source"]
        editor.typeText("\n@ye")
        let completionBar = app.descendants(matching: .any)["chapter-completion-bar"].firstMatch
        XCTAssertTrue(completionBar.waitForExistence(timeout: 10), app.debugDescription)
        let suggestion = app.buttons["chapter-completion-ye-qing"].firstMatch
        XCTAssertTrue(suggestion.waitForExistence(timeout: 5), app.debugDescription)
        suggestion.tap()
        let savedCheck = NSPredicate { _, _ in
            (editor.value as? String)?.contains("@ye-qing") == true
        }
        let inserted = XCTNSPredicateExpectation(predicate: savedCheck, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [inserted], timeout: 5), .completed, editor.value as? String ?? "")

        let save = app.buttons["save-chapter"]
        XCTAssertTrue(save.isEnabled)
        save.tap()

        let path = try studioUITestingDocuments().appending(path: "Chapter Author/adv/chapters/02.adv.md")
        let written = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            (try? String(contentsOf: path, encoding: .utf8))?.contains("Draft lighthouse") == true
        }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [written], timeout: 10), .completed)
        let source = try String(contentsOf: path, encoding: .utf8)
        XCTAssertTrue(source.contains("Night"), source)
        XCTAssertTrue(source.contains("> Draft lighthouse"), source)
        XCTAssertTrue(source.contains("@ye-qing"), source)
        attachScreenshot(app, "saved-chapter-source")
    }

    func testDraftAndSavedChapterPlaytest() throws {
        let app = XCUIApplication()
        let isPad = UIDevice.current.userInterfaceIdiom == .pad
        if isPad {
            writeChapterDraft(app, project: "Local Story")
        }
        else {
            writeChapterDraft(app, project: "Local Story", body: """

            > Draft lighthouse at night.

            - [Follow the beacon](#beacon)
            - [Wait in the harbor](#harbor)

            ## Beacon {#beacon}

            > The beacon is bright.

            ## Harbor {#harbor}

            > The harbor is quiet.

            """)
        }
        let editor = app.textViews["chapter-source"]
        let url = try studioUITestingDocuments().appending(path: "Local Story/adv/chapters/02.adv.md")
        let saved = try Data(contentsOf: url)
        let position = app.staticTexts["chapter-source-position"]
        if isPad {
            editor.typeKey(.upArrow, modifierFlags: [])
            editor.typeKey(.leftArrow, modifierFlags: .command)
        }
        let originalPosition = position.label
        let play = app.buttons["play-chapter"].firstMatch
        XCTAssertTrue(play.exists)
        if isPad {
            app.typeKey("r", modifierFlags: .command)
        }
        else {
            play.tap()
            app.buttons["play-chapter-start"].tap()
        }
        let draft = app.buttons["Playtest Draft"].firstMatch
        XCTAssertTrue(draft.waitForExistence(timeout: 10))
        let close = app.buttons["close-player"]
        if !isPad {
            app.buttons["Cancel"].firstMatch.tap()
            XCTAssertTrue(draft.waitForNonExistence(timeout: 5))
            XCTAssertFalse(close.exists)
            XCTAssertEqual(try Data(contentsOf: url), saved)
            play.tap()
            app.buttons["play-chapter-start"].tap()
            XCTAssertTrue(draft.waitForExistence(timeout: 10))
        }
        draft.tap()
        XCTAssertTrue(close.waitForExistence(timeout: 20), app.debugDescription)
        let opening = waitForPlayerDialogue("Draft lighthouse", in: app)
        attachScreenshot(app, "draft-playtest")
        if !isPad {
            let choice = app.webViews.buttons.containing(NSPredicate(format: "label CONTAINS %@", "Follow the beacon")).firstMatch
            for _ in 0..<3 where !choice.exists { opening.tap() }
            XCTAssertTrue(choice.waitForExistence(timeout: 10), app.debugDescription)
            choice.tap()
            waitForPlayerDialogue("The beacon is bright.", in: app)
            attachScreenshot(app, "draft-playtest-choice")
        }
        XCTAssertEqual(try Data(contentsOf: url), saved)

        close.tap()
        XCTAssertTrue(close.waitForNonExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.webViews.firstMatch.waitForNonExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(editor.waitForExistence(timeout: 10))
        XCTAssertEqual(position.label, originalPosition)
        play.tap()
        app.buttons["play-chapter-start"].tap()
        app.buttons["Save and Playtest"].firstMatch.tap()
        waitForPlayerDialogue("Draft lighthouse", in: app)
        XCTAssertTrue(try String(contentsOf: url, encoding: .utf8).contains("Draft lighthouse"))
        close.tap()
        XCTAssertTrue(close.waitForNonExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(editor.waitForExistence(timeout: 10))
        XCTAssertEqual(position.label, originalPosition)
    }
    func testPlaytestRejectsConflictAndInvalidDraft() throws {
        let app = XCUIApplication()
        writeChapterDraft(app, project: "Playtest Conflict", body: "\n> Draft lighthouse at night.\n\n- [Broken](#missing)\n")
        let editor = app.textViews["chapter-source"]
        let position = app.staticTexts["chapter-source-position"].label
        let draft = try XCTUnwrap(editor.value as? String)
        let brokenLine = try XCTUnwrap(draft.components(separatedBy: "\n").firstIndex { $0.contains("[Broken]") }) + 1
        let file = try studioUITestingDocuments().appending(path: "Playtest Conflict/adv/chapters/02.adv.md")
        let outside = Data("> Edited elsewhere.\n".utf8)
        try coordinatedWrite(outside, to: file)

        func requestPlaytest() {
            app.buttons["play-chapter"].firstMatch.tap()
            app.buttons["play-chapter-start"].firstMatch.tap()
        }

        requestPlaytest()
        app.buttons["Save and Playtest"].firstMatch.tap()
        let diagnostics = app.navigationBars["Can’t Start Playtest"].firstMatch
        XCTAssertTrue(diagnostics.waitForExistence(timeout: 15), app.debugDescription)
        XCTAssertFalse(app.webViews.firstMatch.exists)
        XCTAssertEqual(try Data(contentsOf: file), outside)
        attachScreenshot(app, "playtest-save-conflict")
        app.buttons["Done"].firstMatch.tap()
        XCTAssertTrue(editor.waitForExistence(timeout: 10))
        XCTAssertEqual(app.staticTexts["chapter-source-position"].label, position)

        requestPlaytest()
        app.buttons["Playtest Draft"].firstMatch.tap()
        XCTAssertTrue(diagnostics.waitForExistence(timeout: 15), app.debugDescription)
        XCTAssertFalse(app.webViews.firstMatch.exists)
        XCTAssertEqual(try Data(contentsOf: file), outside)
        let source = app.buttons["player-issue-ADV_RUNTIME_UNKNOWN_TARGET"].firstMatch
        XCTAssertTrue(source.waitForExistence(timeout: 10), app.debugDescription)
        source.tap()
        let diagnosticEditor = app.textViews["chapter-source"].firstMatch
        XCTAssertTrue(diagnosticEditor.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue((diagnosticEditor.value as? String)?.contains("[Broken](#missing)") == true)
        let destination = app.staticTexts.matching(identifier: "chapter-source-position")
            .matching(NSPredicate(format: "label == %@", "Line \(brokenLine), Column 1")).firstMatch
        XCTAssertTrue(destination.waitForExistence(timeout: 10), app.debugDescription)
        attachScreenshot(app, "playtest-invalid-draft-source")
    }

    func testHealthDiagnosticOpensSourceAtReportedLine() throws {
        let app = XCUIApplication()
        openNewProject(app, name: "Diagnostic Story")
        let file = try studioUITestingDocuments().appending(path: "Diagnostic Story/adv/chapters/01.adv.md")
        let ready = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in FileManager.default.fileExists(atPath: file.path) }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 20), .completed)
        try coordinatedWrite(Data("> 开场 😀\n\n- [Branch](#missing)\n".utf8), to: file)

        if UIDevice.current.userInterfaceIdiom == .pad {
            let health = app.buttons["project-section-health"].firstMatch
            XCTAssertTrue(health.waitForExistence(timeout: 20), app.debugDescription)
            health.tap()
        }
        else {
            let overview = app.buttons["Overview"]
            XCTAssertTrue(overview.waitForExistence(timeout: 20))
            overview.tap()
            let health = app.buttons["health-summary"].firstMatch
            XCTAssertTrue(health.waitForExistence(timeout: 20))
            health.tap()
        }
        let diagnostic = app.buttons["project-issue-ADV_RUNTIME_UNKNOWN_TARGET"].firstMatch
        XCTAssertTrue(diagnostic.waitForExistence(timeout: 10), app.debugDescription)
        diagnostic.tap()
        let position = app.staticTexts["chapter-source-position"]
        XCTAssertTrue(position.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertEqual(position.label, "Line 3, Column 1")
        attachScreenshot(app, "chapter-diagnostic-source-location")
    }

    func testSavedFixtureShowsBothOfficialActivities() throws {
        let app = XCUIApplication()
        openNewProject(app, name: "Offline Fixture", captureTemplates: true)
        let documents = try studioUITestingDocuments()
        let root = documents.appending(path: "Offline Fixture")
        let config = root.appending(path: "adv.config.json")
        let valid = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in FileManager.default.fileExists(atPath: config.path) }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [valid], timeout: 20), .completed, app.debugDescription)
        app.terminate()

        let fixture = try XCTUnwrap(Bundle(for: Self.self).resourceURL?.appending(path: "OfflineFixture.bundle"))
        let destination = root.appending(path: "adv")
        try FileManager.default.removeItem(at: destination)
        try FileManager.default.copyItem(at: fixture.appending(path: "adv"), to: destination)
        try Data(contentsOf: fixture.appending(path: "adv.config.json")).write(to: config, options: .atomic)

        app.launchArguments.removeAll { $0 == "-studioResetData" }
        app.launch()
        let play = app.buttons["overview-play"].firstMatch
        let isPad = UIDevice.current.userInterfaceIdiom == .pad
        let overview = app.buttons[isPad ? "project-section-overview" : "Overview"].firstMatch
        if !play.waitForExistence(timeout: 4) {
            if !overview.exists {
                let project = app.descendants(matching: .any)["project-Offline Fixture"].firstMatch
                let sidebar = app.buttons["Show Sidebar"].firstMatch
                if !project.exists, sidebar.exists { sidebar.tap() }
                XCTAssertTrue(project.waitForExistence(timeout: 15), app.debugDescription)
                project.tap()
            }
            if !play.exists {
                XCTAssertTrue(overview.waitForExistence(timeout: 15), app.debugDescription)
                overview.tap()
            }
        }
        XCTAssertTrue(play.waitForExistence(timeout: 15), app.debugDescription)
        play.tap()
        let progress = app.descendants(matching: .any)["player-loading"].firstMatch
        if progress.waitForExistence(timeout: 1) {
            attachScreenshot(app, "offline-player-startup-progress")
        }

        let web = app.webViews.firstMatch
        let opening = waitForPlayerDialogue("断网也能试玩吗", in: app)
        if progress.exists { XCTAssertTrue(progress.waitForNonExistence(timeout: 20)) }
        attachScreenshot(app, "saved-offline-fixture-dialogue")
        XCUIDevice.shared.press(.home)
        app.activate()
        waitForPlayerDialogue("断网也能试玩吗", in: app)
        let close = app.buttons["close-player"].firstMatch
        XCTAssertTrue(close.waitForExistence(timeout: 10), app.debugDescription)
        let appFrame = app.frame
        let closeFrame = close.frame
        XCTAssertFalse(closeFrame.isEmpty)
        XCTAssertTrue(appFrame.contains(closeFrame))
        // Resolve the native hit target before the WebKit activity opens its modal.
        // Resolving the button again inside that modal can stall the iPad AX query.
        let closeLocation = app.coordinate(withNormalizedOffset: CGVector(
            dx: (closeFrame.midX - appFrame.minX) / appFrame.width,
            dy: (closeFrame.midY - appFrame.minY) / appFrame.height
        ))
        let options = app.descendants(matching: .any)["player-options"].firstMatch
        let optionsFrame = options.frame
        XCTAssertLessThan(web.frame.minY, closeFrame.minY)
        let settings = web.buttons["Settings"].firstMatch
        XCTAssertTrue(settings.waitForExistence(timeout: 10))
        let settingsFrame = settings.frame
        XCTAssertFalse(settingsFrame.intersects(optionsFrame))
        let settingsLocation = app.coordinate(withNormalizedOffset: CGVector(
            dx: (settingsFrame.midX - appFrame.minX) / appFrame.width,
            dy: (settingsFrame.midY - appFrame.minY) / appFrame.height
        ))
        let font = app.buttons["player-setting-font"].firstMatch
        func openSettings() {
            for _ in 0..<3 {
                settings.tap()
                if font.waitForExistence(timeout: 6) { return }
            }
            XCTFail(app.debugDescription)
        }
        openSettings()
        let preview = app.staticTexts["player-preview-line"].firstMatch
        XCTAssertTrue(preview.waitForExistence(timeout: 8))
        XCTAssertTrue(preview.label.contains("断网也能试玩吗"), preview.label)
        let resize = app.buttons["player-settings-resize"].firstMatch
        XCTAssertEqual(resize.exists, !isPad)
        attachScreenshot(app, "offline-player-native-settings")
        app.buttons["player-preview-replay"].firstMatch.tap()
        if !isPad {
            let initialY = font.frame.minY
            resize.tap()
            XCTAssertLessThan(font.frame.minY, initialY)
            attachScreenshot(app, "offline-player-expanded-settings")
        }
        font.tap()
        app.buttons["Big"].firstMatch.tap()
        app.buttons["player-settings-done"].firstMatch.tap()
        XCTAssertTrue(font.waitForNonExistence(timeout: 10))
        XCTAssertTrue(settings.waitForExistence(timeout: 10))
        // A fresh WebView has no localStorage. Only the host can restore this preference.
        close.tap()
        XCTAssertTrue(web.waitForNonExistence(timeout: 10))
        XCTAssertTrue(play.waitForExistence(timeout: 15))
        play.tap()
        waitForPlayerDialogue("断网也能试玩吗", in: app)
        openSettings()
        attachScreenshot(app, "offline-player-restored-settings")
        XCTAssertTrue(font.value as? String == "Big" || font.label.contains("Big"), font.debugDescription)
        if !isPad { resize.tap() }
        let hints = app.switches["player-setting-game.hints"].firstMatch
        let shake = app.sliders["player-setting-game.shake"].firstMatch
        // A full swipe on the short iPad sheet scrolls the switch past the top edge.
        if isPad {
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.7))
            start.press(forDuration: 0.1, thenDragTo: start.withOffset(CGVector(dx: 0, dy: -300)),
                        withVelocity: .slow, thenHoldForDuration: 0.2)
        } else {
            for _ in 0..<3 where !shake.isHittable { app.swipeUp() }
        }
        XCTAssertTrue(hints.exists, app.debugDescription)
        let difficulty = app.buttons["player-setting-game.difficulty"].firstMatch
        XCTAssertFalse(difficulty.exists)
        // SwiftUI exposes the full row as a switch. Tap the thumb, not the row label.
        hints.coordinate(withNormalizedOffset: CGVector(dx: 0.92, dy: 0.5)).tap()
        XCTAssertEqual(hints.value as? String, "0")
        XCTAssertTrue(difficulty.waitForExistence(timeout: 5))
        difficulty.tap()
        app.buttons["Hard"].firstMatch.tap()
        shake.adjust(toNormalizedSliderPosition: 0.8)
        attachScreenshot(app, "offline-player-custom-settings")
        let music = app.buttons["player-setting-music.enabled"].firstMatch
        let volume = app.sliders["player-setting-music.gain"].firstMatch
        for _ in 0..<3 where !volume.isHittable { app.swipeUp() }
        volume.adjust(toNormalizedSliderPosition: 0.45)
        let savedVolume = volume.value as? String
        music.tap()
        XCTAssertFalse(volume.isEnabled)
        attachScreenshot(app, "offline-player-music-muted")
        music.tap()
        XCTAssertTrue(volume.isEnabled)
        XCTAssertEqual(volume.value as? String, savedVolume)
        let reset = app.buttons["player-settings-reset"].firstMatch
        for _ in 0..<4 where !reset.isHittable { app.swipeUp() }
        XCTAssertTrue(app.buttons["player-settings-global"].firstMatch.exists)
        attachScreenshot(app, "offline-player-audio-settings")
        reset.tap()
        app.buttons["player-settings-confirm-reset"].firstMatch.tap()
        // The font picker is offscreen and may have been recycled by Form.
        app.buttons["player-settings-done"].firstMatch.tap()
        XCTAssertTrue(settings.waitForExistence(timeout: 10))
        openSettings()
        XCTAssertTrue(font.value as? String == "Normal" || font.label.contains("Normal"), font.debugDescription)
        let more = app.buttons["player-settings-more"].firstMatch
        for _ in 0..<4 where !more.isHittable { app.swipeUp() }
        more.tap()
        let textSettings = web.buttons["Text"].firstMatch
        XCTAssertTrue(textSettings.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertFalse(textSettings.frame.intersects(optionsFrame))
        attachScreenshot(app, "offline-player-edge-to-edge-settings")
        func changeLanguage(_ label: String, expecting expected: XCUIElement) {
            let button = web.buttons[label].firstMatch
            XCTAssertTrue(button.waitForExistence(timeout: 10), "Missing button \(label)")
            let frame = button.frame
            let center = CGPoint(x: frame.midX, y: frame.midY)
            // Avoid querying WebKit's `isHittable` or tapping `button` directly inside the settings modal:
            // on iPad it can report an invalid activation point, and on iPhone CI runners `button.tap()`
            // can stall WebKit's AX daemon while hit-testing. Coordinate taps avoid that stall.
            let fallback = settingsLocation.withOffset(CGVector(dx: -60, dy: 16))
            let target = (!frame.isEmpty && appFrame.contains(center))
                ? app.coordinate(withNormalizedOffset: CGVector(
                    dx: (center.x - appFrame.minX) / appFrame.width,
                    dy: (center.y - appFrame.minY) / appFrame.height
                ))
                : fallback
            for attempt in 0..<3 {
                (attempt == 0 ? target : fallback).tap()
                if expected.waitForExistence(timeout: 6) { return }
            }
            XCTFail("Expected language switch target after tapping \(label)\n\(app.debugDescription)")
        }
        func checkNativeLanguage(_ code: String, gear: String, done: String, size: String, reopenWeb: Bool) {
            let localizedGear = web.buttons[gear].firstMatch
            for _ in 0..<3 {
                settingsLocation.tap()
                if localizedGear.waitForExistence(timeout: 6) { break }
            }
            XCTAssertTrue(localizedGear.exists)
            localizedGear.tap()
            XCTAssertTrue(font.waitForExistence(timeout: 8))
            let finish = app.buttons["player-settings-done"].firstMatch
            attachScreenshot(app, "offline-player-native-settings-\(code)")
            XCTAssertEqual(finish.label, done)
            XCTAssertTrue(font.label.contains(size), font.debugDescription)
            if reopenWeb {
                for _ in 0..<4 where !more.isHittable { app.swipeUp() }
                more.tap()
            } else {
                finish.tap()
                XCTAssertTrue(localizedGear.waitForExistence(timeout: 8))
            }
        }
        let zhDialogue = web.buttons["对白"].firstMatch
        changeLanguage("Change languages", expecting: zhDialogue)
        attachScreenshot(app, "offline-player-settings-zh")
        changeLanguage("切换语言", expecting: web.buttons["会話"].firstMatch)
        attachScreenshot(app, "offline-player-settings-ja")
        checkNativeLanguage("ja", gear: "設定", done: "完了", size: "文字サイズ", reopenWeb: true)
        changeLanguage("言語を切り替える", expecting: textSettings)
        changeLanguage("Change languages", expecting: zhDialogue)
        checkNativeLanguage("zh", gear: "设置", done: "完成", size: "字体大小", reopenWeb: false)

        func playbackAction(id: String, label: String) {
            // UIKit's menu elements can expose a label without the SwiftUI identifier.
            let action = app.descendants(matching: .any)
                .matching(NSPredicate(format: "identifier == %@ OR label == %@", id, label)).firstMatch
            for _ in 0..<3 {
                options.tap()
                if action.waitForExistence(timeout: 6) { break }
            }
            XCTAssertTrue(action.exists, app.debugDescription)
            action.tap()
        }

        func confirmRestart() {
            playbackAction(id: "player-restart", label: "Restart")
            let confirm = app.buttons["confirm-restart"].firstMatch
            XCTAssertTrue(confirm.waitForExistence(timeout: 10), "Missing confirm-restart button")
            confirm.tap()
        }

        playbackAction(id: "player-chapter-lighthouse", label: "lighthouse")
        waitForPlayerDialogue("Lanterns are lit across the harbor.", in: app)
        app.buttons["player-back"].firstMatch.tap()
        waitForPlayerDialogue("断网也能试玩吗", in: app)
        attachScreenshot(app, "saved-offline-fixture-chapter-back")

        // Verify Save/Load slots and Inspector before restarting.
        playbackAction(id: "player-save-game", label: "Save Game…")
        let slot1 = app.buttons["save-slot-1"].firstMatch
        XCTAssertTrue(slot1.waitForExistence(timeout: 10), "Missing save-slot-1")
        slot1.tap()
        XCTAssertTrue(slot1.waitForNonExistence(timeout: 10), "Save sheet did not dismiss")

        confirmRestart()
        waitForPlayerDialogue("断网也能试玩吗", in: app)

        let civilization = web.buttons.containing(NSPredicate(format: "label CONTAINS %@", "初始化文明")).firstMatch
        for _ in 0..<3 where !civilization.exists { opening.tap() }
        XCTAssertTrue(civilization.waitForExistence(timeout: 10), "Missing civilization activity trigger")
        civilization.tap()
        let initialize = web.buttons["执行初始化"].firstMatch
        XCTAssertTrue(initialize.waitForExistence(timeout: 10), "Missing initialize button")
        attachScreenshot(app, "saved-offline-fixture-civilization")
        initialize.tap()
        waitForPlayerDialogue("探针结束", in: app)

        // Load Slot 1 back to the opening node before testing star-map.
        playbackAction(id: "player-load-game", label: "Load Game…")
        XCTAssertTrue(slot1.waitForExistence(timeout: 10), "Missing load slot-1")
        slot1.tap()
        XCTAssertTrue(slot1.waitForNonExistence(timeout: 10), "Load sheet did not dismiss")
        let restored = waitForPlayerDialogue("断网也能试玩吗", in: app)

        playbackAction(id: "player-inspector", label: "Inspector")
        let inspectorNode = app.descendants(matching: .any)["inspector-node"].firstMatch
        XCTAssertTrue(inspectorNode.waitForExistence(timeout: 10), "Missing inspector-node")
        XCTAssertTrue(app.buttons["inspector-export"].exists, "Missing inspector-export")
        app.buttons["Done"].firstMatch.tap()
        XCTAssertTrue(inspectorNode.waitForNonExistence(timeout: 10), "Inspector sheet did not dismiss")

        playbackAction(id: "player-branch-graph", label: "Branch Graph")
        let branchZoom = app.sliders["branch-graph-zoom"].firstMatch
        XCTAssertTrue(branchZoom.waitForExistence(timeout: 15), "Branch Graph did not finish loading")
        XCTAssertTrue(app.descendants(matching: .any)["branch-graph-list"].firstMatch.exists, "Missing branch-graph-list")
        app.buttons["Done"].firstMatch.tap()
        XCTAssertTrue(branchZoom.waitForNonExistence(timeout: 10), "Branch Graph sheet did not dismiss")

        playbackAction(id: "player-story-stats", label: "Story Stats")
        let statsList = app.descendants(matching: .any)["story-stats-list"].firstMatch
        XCTAssertTrue(statsList.waitForExistence(timeout: 10), "Missing story-stats-list")
        app.buttons["Done"].firstMatch.tap()
        XCTAssertTrue(statsList.waitForNonExistence(timeout: 10), "Story Stats sheet did not dismiss")

        playbackAction(id: "player-cg-gallery", label: "CG Gallery")
        let cgView = app.descendants(matching: .any)["cg-gallery-view"].firstMatch
        XCTAssertTrue(cgView.waitForExistence(timeout: 10), "Missing cg-gallery-view")
        app.buttons["Done"].firstMatch.tap()
        XCTAssertTrue(cgView.waitForNonExistence(timeout: 10), "CG Gallery sheet did not dismiss")

        let choice = web.buttons.containing(NSPredicate(format: "label CONTAINS %@", "先看星图")).firstMatch
        for _ in 0..<3 where !choice.exists { restored.tap() }
        XCTAssertTrue(choice.waitForExistence(timeout: 10), "Missing star-map choice button")
        choice.tap()
        XCTAssertTrue(web.buttons["重置星图"].waitForExistence(timeout: 10), "Missing reset star-map button")
        attachScreenshot(app, "saved-offline-fixture-star-map")
        for _ in 0..<3 {
            closeLocation.tap()
            if web.waitForNonExistence(timeout: 6) { break }
        }
        XCTAssertTrue(play.waitForExistence(timeout: 15), app.debugDescription)
        XCTAssertFalse(web.exists, app.debugDescription)
    }
}
