import Foundation
import StudioKit
import Testing

private struct ContentParseInput: Encodable, Sendable {
    let type: String
    let content: String
}

private struct ParsedScene: Decodable, Sendable {
    let id: String
    let name: String
    let type: String
}

private struct UnknownInput: Encodable, Sendable {
    let unexpected = true
}

@Suite("Engine bridge")
struct EngineBridgeTests {
    @Test("Starts once and reports the supported wire version")
    func startsAndHandshakes() async throws {
        let bridge = EngineBridge()
        let first = try await bridge.start()
        let second = try await bridge.start()
        #expect(first == second)
        let info = try #require(await bridge.info)
        #expect(info.apiVersion == EngineBridge.supportedAPIVersion)
        #expect(info.operations.contains("project.compile"))
        #expect(info.plugins == ["star-map": "1.0.0", "civilization": "1.0.0"])
        #expect(first.scriptBytes > 100_000)
    }

    @Test("Decodes typed results")
    func typedCall() async throws {
        let bridge = EngineBridge()
        try await bridge.start()
        let scene = try await bridge.call(
            "content.parse",
            input: ContentParseInput(type: "scene", content: "---\nid: room\n---\n房间。\n"),
            as: ParsedScene.self
        )
        #expect(scene.id == "room")
        #expect(scene.name == "room")
        #expect(scene.type == "image")
    }

    @Test("Maps engine failures to stable codes")
    func engineFailures() async throws {
        let bridge = EngineBridge()
        try await bridge.start()
        await #expect(throws: EngineError.engine(EngineFailure(code: "ENGINE_UNKNOWN_OPERATION", message: "Unknown operation: project.nope"))) {
            _ = try await bridge.call("project.nope", input: EmptyEngineInput(), as: EngineInfo.self)
        }
        do {
            _ = try await bridge.call("project.compile", input: UnknownInput(), as: EngineInfo.self)
            Issue.record("project.compile accepted input without files")
        } catch let EngineError.engine(failure) {
            #expect(failure.code == "ENGINE_INVALID_INPUT")
            #expect(failure.field == "files")
        }
    }

    @Test("Refuses calls after shutdown and restarts cleanly")
    func lifecycle() async throws {
        let bridge = EngineBridge()
        try await bridge.start()
        await bridge.shutdown()
        #expect(await bridge.isRunning == false)
        await #expect(throws: EngineError.notRunning) {
            _ = try await bridge.callRaw("engine.info", input: "{}")
        }
        try await bridge.start()
        #expect(await bridge.isRunning)
    }

    @Test("Reports a missing script")
    func missingScript() async {
        let bridge = EngineBridge(scriptURL: nil)
        await #expect(throws: EngineError.scriptMissing) {
            try await bridge.start()
        }
    }

    @Test("Builds story node AI context with canonical projectRevision")
    func storyNodeContext() async throws {
        let bridge = EngineBridge()
        try await bridge.start()
        let files: [String: String] = [
            "adv.config.json": #"{"id":"swift-ctx","root":"adv"}"#,
            "adv/settings/game.json": #"{"title":"Swift Context","entryChapterId":"ch1","chapters":[{"id":"ch1","sources":["chapters/ch1.adv.md"]}]}"#,
            "adv/chapters/ch1.adv.md": "---\ntitle: 第一章\nplotSummary: 桥接测试摘要\n---\n\n# 开场 {#start}\n\n> Hello Swift.\n",
        ]
        let ctx = try await bridge.storyNodeContext(files: files, chapterId: "ch1")
        #expect(ctx.schemaVersion == 1)
        #expect(ctx.projectRevision.hasPrefix("sha256:"))
        #expect(ctx.anchor.chapterId == "ch1")
        #expect(ctx.plotSummary == "桥接测试摘要")
        #expect(ctx.markdown.contains("# ADV.JS Story Context"))
        #expect(ctx.byteLength > 0)
    }

    @Test("Reviews Markdown story proposal and enforces revision gate")
    func reviewStoryProposal() async throws {
        let bridge = EngineBridge()
        try await bridge.start()
        let files: [String: String] = [
            "adv.config.json": #"{"id":"swift-prop","root":"adv"}"#,
            "adv/settings/game.json": #"{"title":"Swift Proposal","entryChapterId":"ch1","chapters":[{"id":"ch1","sources":["chapters/ch1.adv.md"]}]}"#,
            "adv/chapters/ch1.adv.md": "# 开场 {#start}\n\n> Old line.\n",
        ]
        let ctx = try await bridge.storyNodeContext(files: files, chapterId: "ch1")
        let proposal = EngineMarkdownStoryProposal(
            projectRevision: ctx.projectRevision,
            summary: "Update dialogue",
            patches: [.rawText(path: "adv/chapters/ch1.adv.md", content: "# 开场 {#start}\n\n> New line.\n")]
        )
        let review = try await bridge.reviewStoryProposal(files: files, proposal: proposal)
        #expect(review.schemaVersion == 1)
        #expect(review.canApply == true)
        #expect(review.writes.count == 1)
        #expect(!review.nodeChanges.isEmpty)

        let stale = EngineMarkdownStoryProposal(
            projectRevision: "sha256:\(String(repeating: "0", count: 64))",
            patches: [.rawText(path: "adv/chapters/ch1.adv.md", content: "# 开场 {#start}\n\n> New line.\n")]
        )
        let blocked = try await bridge.reviewStoryProposal(files: files, proposal: stale)
        #expect(blocked.canApply == false)
        #expect(blocked.writes.isEmpty)
        #expect(blocked.blockedReasons.first?.contains("ADV_STORY_PROPOSAL_REVISION_MISMATCH") == true)

        // Native project without adv.config.json must succeed via default native: true.
        let nativeFiles: [String: String] = [
            "adv/settings/game.json": #"{"title":"Native Swift","entryChapterId":"ch1","chapters":[{"id":"ch1","sources":["chapters/ch1.adv.md"]}]}"#,
            "adv/chapters/ch1.adv.md": "# 开场 {#start}\n\n> Native line.\n",
        ]
        let nativeCtx = try await bridge.storyNodeContext(files: nativeFiles, chapterId: "ch1")
        let nativeReview = try await bridge.reviewStoryProposal(
            files: nativeFiles,
            proposal: EngineMarkdownStoryProposal(
                projectRevision: nativeCtx.projectRevision,
                patches: [.rawText(path: "adv/chapters/ch1.adv.md", content: "# 开场 {#start}\n\n> Native updated.\n")]
            )
        )
        #expect(nativeReview.canApply == true)
        #expect(nativeReview.writes.count == 1)
    }
}
