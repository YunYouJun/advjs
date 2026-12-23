import Foundation
@testable import StudioKit
import Testing

@Suite("Managed Agent Contracts & Proposals", .serialized)
struct AgentContractTests {
    @Test("Decodes packages/agent runtime-v1 fixture requests, responses, events, and snapshots")
    func decodesSharedRuntimeV1Fixture() throws {
        let url = try #require(Bundle.module.url(forResource: "agent-runtime-v1", withExtension: "json", subdirectory: "Fixtures"))
        let data = try Data(contentsOf: url)
        struct Fixture: Decodable {
            let protocolVersion: Int
            let createRequest: CreateTaskRequest
            let createResponse: CreateTaskResponse
            let events: [AgentEventEnvelope]
            let snapshot: AgentTaskSnapshot
            let cancelledSnapshot: AgentTaskSnapshot
            let failedEvent: AgentEventEnvelope
        }

        let fixture = try JSONDecoder().decode(Fixture.self, from: data)
        #expect(fixture.protocolVersion == 1)
        #expect(fixture.createRequest.capability == .generateOutline)
        #expect(fixture.createResponse.taskId == "task_fixture_001")
        #expect(fixture.events.count == 5)
        #expect(fixture.snapshot.status == .completed)
        #expect(fixture.snapshot.proposal?.patches.count == 1)
        #expect(fixture.cancelledSnapshot.status == .cancelled)
        if case .runFailed(_, let err) = fixture.failedEvent.event {
            #expect(err.code == .parseError)
        }
        else {
            Issue.record("Expected run.failed event")
        }
    }

    @Test("Projects protocol v2 tasks and result.ready events and rejects app boundary mismatches")
    func v2ProjectionAndBoundaryGuards() throws {
        let createJSON = """
        {
          "protocolVersion": 2,
          "taskId": "task_v2_01",
          "status": "queued",
          "reservedMicroPoints": 5000,
          "eventsUrl": "/ai/v2/apps/advjs-studio-web/tasks/task_v2_01/events"
        }
        """
        let created = try AgentV2Projector.projectCreateResponse(from: Data(createJSON.utf8), applicationId: "advjs-studio-web")
        #expect(created.taskId == "task_v2_01")

        let eventJSON = """
        {
          "protocolVersion": 2,
          "id": "evt_2",
          "cursor": "2:0",
          "event": {
            "type": "result.ready",
            "taskId": "task_v2_01",
            "result": {
              "summary": "Outline update",
              "projectRevision": "rev_1",
              "patches": [
                { "kind": "raw-text", "path": "adv/outline.md", "content": "# Updated Outline\\n" }
              ],
              "diagnostics": []
            }
          }
        }
        """
        let envelope = try AgentV2Projector.projectEventEnvelope(from: Data(eventJSON.utf8), applicationId: "advjs-studio-web")
        if case .proposalReady(let taskId, let proposal) = envelope.event {
            #expect(taskId == "task_v2_01")
            #expect(proposal.patches.count == 1)
        }
        else {
            Issue.record("Expected result.ready to project into proposalReady")
        }

        let badOriginTaskJSON = """
        {
          "protocolVersion": 2,
          "applicationId": "other-app",
          "taskId": "task_v2_01",
          "capability": "generate-outline",
          "status": "running",
          "billingStatus": "reserved",
          "context": { "projectId": "p1", "projectRevision": "r1" },
          "streamText": "",
          "streamRevision": 0,
          "reservedMicroPoints": 5000,
          "chargedMicroPoints": 0,
          "createdAt": 1,
          "updatedAt": 2
        }
        """
        #expect(throws: AgentError.self) {
            _ = try AgentV2Projector.projectTaskSnapshot(from: Data(badOriginTaskJSON.utf8), applicationId: "advjs-studio-web")
        }
    }

    @Test("SSE parser handles split UTF-8 chunks and maps server error codes")
    func sseChunkParsingAndErrorCodes() throws {
        var parser = AgentSSEParser(protocolMode: .v1)
        let frame1 = "id: evt_1\ndata: {\"protocolVersion\":1,\"id\":\"evt_1\",\"cursor\":\"1:0\",\"event\":{\"type\":\"run.started\",\"taskId\":\"t1\"}}\n\n"
        let frame2 = "data: {\"protocolVersion\":1,\"id\":\"evt_2\",\"cursor\":\"2:6\",\"event\":{\"type\":\"text.delta\",\"taskId\":\"t1\",\"delta\":\"你好世界\",\"offset\":0}}\r\n\r\n"
        let combined = Data((frame1 + frame2).utf8)
        let mid = combined.index(combined.startIndex, offsetBy: combined.count - 20)

        let firstBatch = try parser.append(combined[..<mid])
        let secondBatch = try parser.append(combined[mid...])
        let remaining = try parser.finish()
        let all = firstBatch + secondBatch + remaining
        #expect(all.count == 2)
        if case .textDelta(_, let delta, _) = all[1].event {
            #expect(delta == "你好世界")
        }
        else {
            Issue.record("Expected textDelta")
        }

        #expect(AgentErrorCode.fromServerCode("AUTH_REQUIRED") == .unauthenticated)
        #expect(AgentErrorCode.fromServerCode("POINTS_INSUFFICIENT") == .balanceInsufficient)
        #expect(AgentErrorCode.fromServerCode("ACTIVE_TASK_EXISTS") == .concurrencyLimit)
        #expect(AgentErrorCode.fromServerCode("AI_DISABLED") == .capabilityDisabled)
        #expect(AgentErrorCode.fromServerCode("CONTENT_BLOCKED_MODERATION") == .contentBlocked)
        #expect(AgentErrorCode.fromServerCode("RECONCILE_REQUIRED") == .reconcileRequired)
    }

    @Test("Line diff and transactional ProjectSession proposal preview, apply, and undo preserve disk invariants")
    @MainActor
    func proposalPreviewApplyAndUndo() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let library = ProjectLibrary(directories: studio.directories)
        let record = try await library.create(name: "ProposalStory", templateID: "school-romance")

        let session = ProjectSession(id: record.id, name: record.name, store: library.store, directories: studio.directories)
        await session.open()
        #expect(session.state == .ready)

        let originalOutline = try #require(session.text(at: "adv/outline.md"))
        let updatedOutline = originalOutline + "\n## Act II — Rainy Rooftop\nThe protagonist meets Akira.\n"

        // 1. Preview only: MUST NOT write to disk
        let patches: [AgentPatch] = [
            .rawText(path: "adv/outline.md", content: updatedOutline),
        ]
        let previews = try await session.previewProposal(patches: patches)
        #expect(previews.count == 1)
        #expect(previews[0].diffLines.contains { $0.kind == .added && $0.text.contains("Rainy Rooftop") })
        let diskBeforeApply = try String(contentsOf: try session.fileURL("adv/outline.md"), encoding: .utf8)
        #expect(diskBeforeApply == originalOutline)

        // 2. Apply writes atomically and records Undo
        let changed = try await session.applyProposal(summary: "Add Act II outline", patches: patches)
        #expect(changed == ["adv/outline.md"])
        #expect(session.lastProposalUndo?.changedPaths == ["adv/outline.md"])
        let diskAfterApply = try String(contentsOf: try session.fileURL("adv/outline.md"), encoding: .utf8)
        #expect(diskAfterApply == updatedOutline)

        // 3. Undo restores original byte-for-byte
        try await session.undoLastProposal()
        #expect(session.lastProposalUndo == nil)
        let diskAfterUndo = try String(contentsOf: try session.fileURL("adv/outline.md"), encoding: .utf8)
        #expect(diskAfterUndo == originalOutline)

        await session.close()
    }

    @Test("Story proposal apply repairs broken baselines, enforces strict SHA match, and blocks destructive undo")
    @MainActor
    func storyProposalRepairStrictAndConditionalUndo() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let library = ProjectLibrary(directories: studio.directories)
        let record = try await library.create(name: "StoryProposalSafe", templateID: "school-romance")

        let session = ProjectSession(id: record.id, name: record.name, store: library.store, directories: studio.directories)
        await session.open()
        #expect(session.state == .ready)

        let chapterPath = try #require(session.index?.chapters.first?.file)
        let broken = "# 开场 {#start}\n\n- [坏链接](#missing)\n"
        try await session.save(broken, to: chapterPath)

        let files = try #require(session.snapshot?.files)
        let brokenRevision = try await session.engine.canonicalProjectRevision(files: files)
        let fixed = "# 开场 {#start}\n\n> 已修复。\n"
        let review = try await session.reviewStoryProposal(
            EngineMarkdownStoryProposal(
                projectRevision: brokenRevision,
                summary: "Repair broken jump target",
                patches: [.rawText(path: chapterPath, content: fixed)]
            )
        )
        #expect(review.beforeErrorCount > 0)
        #expect(review.afterErrorCount == 0)
        #expect(review.canApply == true)

        // Strict write check: external writer installing identical proposed bytes must still fail with sourceChanged.
        let chapterURL = try session.fileURL(chapterPath)
        let brokenSHA = DraftStore.sha256(Data(broken.utf8))
        try CoordinatedFiles.write(Data(fixed.utf8), to: chapterURL)
        #expect(throws: CoordinatedFiles.WriteError.sourceChanged) {
            try CoordinatedFiles.write(Data(fixed.utf8), to: chapterURL, matching: brokenSHA, strict: true, filePresenter: nil)
        }
        await #expect(throws: ProjectSession.StoryProposalApplyError.revisionMismatch) {
            _ = try await session.applyStoryProposalReview(review)
        }

        // Restore broken baseline, apply cleanly, then verify conditional undo blocks overwriting post-apply edits.
        try CoordinatedFiles.write(Data(broken.utf8), to: chapterURL)
        await session.reload()
        let applied = try await session.applyStoryProposalReview(review)
        #expect(applied == [chapterPath])
        #expect(try String(contentsOf: chapterURL, encoding: .utf8) == fixed)

        let laterEdit = "# 开场 {#start}\n\n> 后续人工修改。\n"
        try CoordinatedFiles.write(Data(laterEdit.utf8), to: chapterURL)
        await #expect(throws: ProjectSession.StoryProposalApplyError.undoBlocked(chapterPath)) {
            try await session.undoLastProposal()
        }
        #expect(try String(contentsOf: chapterURL, encoding: .utf8) == laterEdit)
        #expect(session.lastProposalUndo != nil)

        await session.close()
    }
}
