import XCTest

@MainActor
final class AccessibilityAndPerformanceUITests: XCTestCase {
    func testAccessibilityXXXLAndDarkModeCoreFlow() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = [
            "-studioUITesting",
            "-studioResetData",
            "-appearance", "dark",
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityExtraExtraExtraLarge",
            "-AppleLanguages", "(en)",
            "-AppleLocale", "en_US",
        ]
        app.launch()

        let newProject = app.buttons["new-project"].firstMatch
        if UIDevice.current.userInterfaceIdiom == .pad, !newProject.exists {
            let showSidebar = app.buttons["Show Sidebar"].firstMatch
            if showSidebar.waitForExistence(timeout: 8) { showSidebar.tap() }
        }
        XCTAssertTrue(newProject.waitForExistence(timeout: 20), app.debugDescription)
        attachScreenshot(app, "n11-xxxl-dark-library")
        newProject.tap()

        let projectName = app.textFields["project-name"]
        XCTAssertTrue(projectName.waitForExistence(timeout: 15))
        projectName.tap()
        projectName.typeText("Accessible Novel")
        dismissKeyboardIntroduction(in: app)
        app.buttons["template-visual-novel-starter"].tap()
        app.buttons["create-project"].tap()

        if UIDevice.current.userInterfaceIdiom == .pad {
            let chapters = app.buttons["project-section-chapters"].firstMatch
            XCTAssertTrue(chapters.waitForExistence(timeout: 20), app.debugDescription)
            chapters.tap()
        }
        else {
            let overview = app.buttons["Overview"].firstMatch
            XCTAssertTrue(overview.waitForExistence(timeout: 20), app.debugDescription)
            overview.tap()
            let tile = app.buttons["overview-chapters"].firstMatch
            XCTAssertTrue(tile.waitForExistence(timeout: 20), app.debugDescription)
            tile.tap()
        }

        let newChapter = app.buttons["new-chapter"]
        XCTAssertTrue(newChapter.waitForExistence(timeout: 15), app.debugDescription)
        newChapter.tap()
        let filenameField = app.alerts.textFields.firstMatch
        XCTAssertTrue(filenameField.waitForExistence(timeout: 5))
        filenameField.typeText("02")
        let createChapter = app.alerts.buttons["Create"]
        createChapter.tap()
        XCTAssertTrue(createChapter.waitForNonExistence(timeout: 8))

        let chapter = app.buttons["chapter-adv/chapters/02.adv.md"]
        XCTAssertTrue(chapter.waitForExistence(timeout: 10), app.debugDescription)
        chapter.tap()

        let titleField = app.textFields["chapter-title"]
        XCTAssertTrue(titleField.waitForExistence(timeout: 10), app.debugDescription)
        titleField.tap()
        titleField.typeText(" Accessible Scene")
        attachScreenshot(app, "n11-xxxl-dark-chapter-editor")

        let saveButton = app.buttons["save-chapter"]
        XCTAssertTrue(saveButton.waitForExistence(timeout: 10))
        saveButton.tap()

        let playMenu = app.buttons["play-chapter"].firstMatch
        XCTAssertTrue(playMenu.waitForExistence(timeout: 15), app.debugDescription)
        playMenu.tap()
        let playStart = app.buttons["play-chapter-start"].firstMatch
        if playStart.waitForExistence(timeout: 5) {
            playStart.tap()
        }

        let closePlayer = app.buttons["close-player"].firstMatch
        XCTAssertTrue(closePlayer.waitForExistence(timeout: 30), app.debugDescription)
        attachScreenshot(app, "n11-xxxl-dark-playtest")
        closePlayer.tap()
        XCTAssertTrue(closePlayer.waitForNonExistence(timeout: 15))
    }

    func testColdLaunchPerformance() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-studioUITesting", "-studioResetData"]
        let options = XCTMeasureOptions()
        options.iterationCount = 3
        measure(metrics: [XCTApplicationLaunchMetric()], options: options) {
            app.launch()
            XCTAssertTrue(app.buttons["new-project"].firstMatch.waitForExistence(timeout: 20))
        }
    }

    func testPlaytestCycleClockAndMemory() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-studioUITesting", "-studioResetData", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()

        let newProject = app.buttons["new-project"].firstMatch
        if UIDevice.current.userInterfaceIdiom == .pad, !newProject.exists {
            let showSidebar = app.buttons["Show Sidebar"].firstMatch
            if showSidebar.waitForExistence(timeout: 8) { showSidebar.tap() }
        }
        XCTAssertTrue(newProject.waitForExistence(timeout: 20))
        newProject.tap()
        let projectName = app.textFields["project-name"]
        XCTAssertTrue(projectName.waitForExistence(timeout: 10))
        projectName.tap()
        projectName.typeText("Perf Novel")
        dismissKeyboardIntroduction(in: app)
        app.buttons["template-visual-novel-starter"].tap()
        app.buttons["create-project"].tap()

        if UIDevice.current.userInterfaceIdiom != .pad {
            let overview = app.buttons["Overview"].firstMatch
            XCTAssertTrue(overview.waitForExistence(timeout: 20))
            overview.tap()
        }

        let playButton = app.buttons["overview-play"].firstMatch
        XCTAssertTrue(playButton.waitForExistence(timeout: 20), app.debugDescription)

        let options = XCTMeasureOptions()
        options.iterationCount = 2
        measure(metrics: [XCTClockMetric(), XCTMemoryMetric(application: app)], options: options) {
            playButton.tap()
            let closePlayer = app.buttons["close-player"].firstMatch
            XCTAssertTrue(closePlayer.waitForExistence(timeout: 30))
            closePlayer.tap()
            XCTAssertTrue(closePlayer.waitForNonExistence(timeout: 15))
        }
    }
}
