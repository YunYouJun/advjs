import XCTest

@MainActor
final class AccountAgentCloudUITests: XCTestCase {
    func testAccountAICreditsProposalApplyAndUndo() throws {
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

        // 1. Check signed-in account and read-only AI Service & Credits page (App Review 3.1.1)
        let meTab = app.tabBars.buttons["Me"]
        if meTab.waitForExistence(timeout: 15) {
            meTab.tap()
        }
        else {
            let settingsItem = app.descendants(matching: .any)["Settings"].firstMatch
            XCTAssertTrue(settingsItem.waitForExistence(timeout: 15))
            settingsItem.tap()
        }

        let displayName = app.descendants(matching: .any)["account-display-name"].firstMatch
        XCTAssertTrue(displayName.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(displayName.label.contains("Yunle Creator") || displayName.value as? String == "Yunle Creator")

        let creditsLink = app.buttons["settings-ai-credits"].firstMatch
        XCTAssertTrue(creditsLink.waitForExistence(timeout: 10))
        creditsLink.tap()

        XCTAssertTrue(app.descendants(matching: .any)["ai-points-available"].firstMatch.waitForExistence(timeout: 10))
        XCTAssertTrue(app.descendants(matching: .any)["ai-points-reserved"].firstMatch.exists)
        XCTAssertTrue(app.descendants(matching: .any)["ai-points-charged"].firstMatch.exists)

        // Ensure zero purchase/top-up UI exists (App Review 3.1.1)
        let purchasePredicate = NSPredicate(format: "label CONTAINS[c] 'Buy' OR label CONTAINS[c] 'Purchase' OR label CONTAINS[c] 'Top Up'")
        XCTAssertFalse(app.buttons.matching(purchasePredicate).firstMatch.exists)
        attachScreenshot(app, "native-ai-credits-readonly")

        // 2. Switch to Workspace, create project, and exercise AI task -> diff review -> apply -> undo
        if app.tabBars.buttons.firstMatch.exists {
            app.tabBars.buttons.firstMatch.tap()
        }
        let newProject = app.buttons["new-project"].firstMatch
        XCTAssertTrue(newProject.waitForExistence(timeout: 20))
        newProject.tap()
        let projectName = app.textFields["project-name"]
        XCTAssertTrue(projectName.waitForExistence(timeout: 10))
        projectName.tap()
        projectName.typeText("Agent Fixture")
        dismissKeyboardIntroduction(in: app)
        app.buttons["template-school-romance"].tap()
        app.buttons["create-project"].tap()

        let aiButton = app.buttons["project-ai-button"].firstMatch
        XCTAssertTrue(aiButton.waitForExistence(timeout: 20), app.debugDescription)

        let documents = try studioUITestingDocuments()
        let outlineURL = documents.appending(path: "Agent Fixture/adv/outline.md")
        let originalOutline = try String(contentsOf: outlineURL, encoding: .utf8)

        aiButton.tap()
        let goalField = app.textFields["agent-goal-input"].firstMatch
        let goalTextView = app.textViews["agent-goal-input"].firstMatch
        let goalControl = goalField.waitForExistence(timeout: 10) ? goalField : goalTextView
        XCTAssertTrue(goalControl.waitForExistence(timeout: 10))
        goalControl.tap()
        goalControl.typeText("Rainy Finale")

        let runButton = app.buttons["agent-run-task"].firstMatch
        XCTAssertTrue(runButton.waitForExistence(timeout: 10))
        runButton.tap()

        let reviewButton = app.buttons["agent-review-proposal"].firstMatch
        XCTAssertTrue(reviewButton.waitForExistence(timeout: 15), app.debugDescription)
        // Unconfirmed proposal must not touch disk
        XCTAssertEqual(try String(contentsOf: outlineURL, encoding: .utf8), originalOutline)
        attachScreenshot(app, "native-ai-task-rail-completed")

        reviewButton.tap()
        let applyButton = app.buttons["proposal-apply"].firstMatch
        XCTAssertTrue(applyButton.waitForExistence(timeout: 10), app.debugDescription)
        attachScreenshot(app, "native-ai-proposal-diff")
        applyButton.tap()

        let undoButton = app.buttons["proposal-undo"].firstMatch
        XCTAssertTrue(undoButton.waitForExistence(timeout: 10), app.debugDescription)
        let appliedOutline = try String(contentsOf: outlineURL, encoding: .utf8)
        XCTAssertTrue(appliedOutline.contains("Rainy Finale"), appliedOutline)

        undoButton.tap()
        let banner = app.descendants(matching: .any)["proposal-applied-banner"].firstMatch
        XCTAssertTrue(banner.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertEqual(try String(contentsOf: outlineURL, encoding: .utf8), originalOutline)
    }

    func testAgentReconnectRecoveryAndCloudSync() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = [
            "-studioUITesting",
            "-studioResetData",
            "-studioMockAccount",
            "-studioMockAgentDisconnect",
            "-studioMockCloudConflict",
            "-AppleLanguages", "(en)",
            "-AppleLocale", "en_US",
        ]
        app.launch()

        if app.tabBars.buttons.firstMatch.exists {
            app.tabBars.buttons.firstMatch.tap()
        }
        let newProject = app.buttons["new-project"].firstMatch
        XCTAssertTrue(newProject.waitForExistence(timeout: 20))
        newProject.tap()
        let projectName = app.textFields["project-name"]
        XCTAssertTrue(projectName.waitForExistence(timeout: 10))
        projectName.tap()
        projectName.typeText("Sync Fixture")
        dismissKeyboardIntroduction(in: app)
        app.buttons["template-school-romance"].tap()
        app.buttons["create-project"].tap()

        // 1. Verify automatic SSE reconnect recovers from simulated transient disconnect
        let aiButton = app.buttons["project-ai-button"].firstMatch
        XCTAssertTrue(aiButton.waitForExistence(timeout: 20))
        aiButton.tap()

        let runButton = app.buttons["agent-run-task"].firstMatch
        XCTAssertTrue(runButton.waitForExistence(timeout: 10))
        runButton.tap()

        let reviewButton = app.buttons["agent-review-proposal"].firstMatch
        XCTAssertTrue(reviewButton.waitForExistence(timeout: 15), app.debugDescription)
        app.buttons["agent-done"].firstMatch.tap()

        // 2. Exercise Cloud Sync & Conflict Resolution
        let overviewRow = app.descendants(matching: .any)["project-section-overview"].firstMatch
        if overviewRow.waitForExistence(timeout: 5) {
            overviewRow.tap()
        }
        let cloudSyncButton = app.buttons["overview-cloud-sync"].firstMatch
        XCTAssertTrue(cloudSyncButton.waitForExistence(timeout: 10), app.debugDescription)
        cloudSyncButton.tap()

        let syncNow = app.buttons["cloud-sync-now"].firstMatch
        XCTAssertTrue(syncNow.waitForExistence(timeout: 10))
        // First sync establishes baseline
        syncNow.tap()
        XCTAssertTrue(app.descendants(matching: .any)["cloud-sync-uploaded"].firstMatch.waitForExistence(timeout: 15), app.debugDescription)

        // Advance local README.md mtime past baseline so second sync detects a dual-sided conflict
        RunLoop.current.run(until: Date().addingTimeInterval(1.1))
        let documents = try studioUITestingDocuments()
        let readmeURL = documents.appending(path: "Sync Fixture/README.md")
        try coordinatedWrite(Data("# Local Edit\nEdited locally after sync.\n".utf8), to: readmeURL)

        syncNow.tap()
        let resolveButton = app.buttons["cloud-sync-resolve"].firstMatch
        XCTAssertTrue(resolveButton.waitForExistence(timeout: 15), app.debugDescription)
        attachScreenshot(app, "native-cloud-sync-conflict")
        resolveButton.tap()

        let notFound = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: resolveButton)
        XCTAssertEqual(XCTWaiter.wait(for: [notFound], timeout: 10), .completed)
    }
}
