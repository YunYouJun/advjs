import XCTest

@MainActor
final class ShareAndUniversalLinkUITests: XCTestCase {
    func testProjectShareCanonicalLinkQRCardAndCommunityHub() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = [
            "-studioUITesting",
            "-studioResetData",
            "-studioMockAccount",
            "-appearance", "light",
            "-AppleLanguages", "(en)",
            "-AppleLocale", "en_US",
        ]
        app.launch()

        if app.tabBars.buttons.firstMatch.exists {
            app.tabBars.buttons.firstMatch.tap()
        }

        // Create a project and open its Share sheet from Overview
        let newProject = app.buttons["new-project"].firstMatch
        XCTAssertTrue(newProject.waitForExistence(timeout: 20), app.debugDescription)
        newProject.tap()
        let projectName = app.textFields["project-name"]
        XCTAssertTrue(projectName.waitForExistence(timeout: 10))
        projectName.tap()
        projectName.typeText("Harbor Light")
        dismissKeyboardIntroduction(in: app)
        app.buttons["template-school-romance"].tap()
        app.buttons["create-project"].tap()

        let shareButton = app.buttons["overview-share"].firstMatch
        if !shareButton.waitForExistence(timeout: 4) {
            let isPad = UIDevice.current.userInterfaceIdiom == .pad
            let overview = app.buttons[isPad ? "project-section-overview" : "Overview"].firstMatch
            XCTAssertTrue(overview.waitForExistence(timeout: 15), app.debugDescription)
            overview.tap()
        }
        XCTAssertTrue(shareButton.waitForExistence(timeout: 15), app.debugDescription)
        shareButton.tap()

        let urlText = app.staticTexts["share-canonical-url"].firstMatch
        XCTAssertTrue(urlText.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(urlText.label.hasPrefix("https://studio.advjs.org/share/"), urlText.label)

        let qrImage = app.images["share-qr-image"].firstMatch
        XCTAssertTrue(qrImage.waitForExistence(timeout: 10), app.debugDescription)
        attachScreenshot(app, "p6-project-share-card")

        let shortButton = app.buttons["share-generate-shortlink"].firstMatch
        XCTAssertTrue(shortButton.waitForExistence(timeout: 10), app.debugDescription)
        shortButton.tap()

        let shortCode = app.descendants(matching: .any)["share-shortlink-code"].firstMatch
        XCTAssertTrue(shortCode.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(urlText.label.hasPrefix("https://studio.advjs.org/s/"), urlText.label)

        app.buttons["share-done"].firstMatch.tap()
        XCTAssertTrue(urlText.waitForNonExistence(timeout: 10))

        // Open Community Hub from Me -> Community & Portfolio (works uniformly on iPhone & iPad)
        let meTab = app.tabBars.buttons["Me"]
        if meTab.waitForExistence(timeout: 5) {
            meTab.tap()
        }
        else {
            let settingsItem = app.descendants(matching: .any)["Settings"].firstMatch
            XCTAssertTrue(settingsItem.waitForExistence(timeout: 10), app.debugDescription)
            settingsItem.tap()
        }
        let communityButton = app.buttons["settings-community"].firstMatch
        XCTAssertTrue(communityButton.waitForExistence(timeout: 10), app.debugDescription)
        communityButton.tap()

        let marketWork = app.buttons["market-work-lighthouse"].firstMatch
        XCTAssertTrue(marketWork.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.descendants(matching: .any)["collaboration-boundary-info"].firstMatch.exists)
        attachScreenshot(app, "p6-community-hub")
        app.buttons["community-done"].firstMatch.tap()
    }

    func testUniversalLinksOpenNativeDestinations() throws {
        continueAfterFailure = false

        for (urlString, expectedRouteID, expectedText) in [
            ("https://studio.advjs.org/share/lighthouse", "universal-link-route-share", "lighthouse"),
            ("https://studio.advjs.org/s/lght1", "universal-link-open-resolved", "https://studio.advjs.org/share/lighthouse"),
            ("https://studio.advjs.org/creator/uid_mock_creator", "universal-link-creator", "Yunle Creator"),
        ] {
            let app = XCUIApplication()
            app.launchArguments = [
                "-studioUITesting",
                "-studioResetData",
                "-studioMockAccount",
                "-studioOpenURL", urlString,
                "-AppleLanguages", "(en)",
                "-AppleLocale", "en_US",
            ]
            app.launch()

            let target = app.descendants(matching: .any)[expectedRouteID].firstMatch
            XCTAssertTrue(target.waitForExistence(timeout: 15), "Missing \(expectedRouteID) for \(urlString)\n\(app.debugDescription)")
            XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", expectedText, expectedText)).firstMatch.exists)
            app.terminate()
        }
    }
}
