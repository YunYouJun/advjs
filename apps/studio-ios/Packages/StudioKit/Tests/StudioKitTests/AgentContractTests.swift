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

    @Test("Rain-night-station applyProposal enforces project identity, revision match, zero-error compile gate, and safe undo (M2/M3)")
    @MainActor
    func rainNightStationApplyProposalGuards() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let library = ProjectLibrary(directories: studio.directories)
        let recordA = try await library.create(name: "RainNightStationA", templateID: "school-romance")
        let recordB = try await library.create(name: "RainNightStationB", templateID: "school-romance")

        let fixtureFiles: [String: String] = [
            "adv.config.json": "{\"schemaVersion\": 1, \"id\": \"rain-night-station-v2\", \"format\": \"adv-md\", \"root\": \"adv\"}\n",
            "adv/world.md": "# 雨夜车站\n封闭的末班车站。时钟停在 23:17，下一班车可能带走一段记忆。\n",
            "adv/outline.md": "# 创作目标\n两位主要人物，雨夜车站悬疑短篇。\n",
            "adv/characters/lin.character.md": "---\nid: lin\nname: 林舟\n---\n失物招领员。\n",
            "adv/characters/qiao.character.md": "---\nid: qiao\nname: 乔雨\n---\n末班车乘客。\n",
            "adv/chapters/station.adv.md": "# 雨夜车站 {#arrival}\n\n林舟：「你在等谁？」\n\n乔雨：「一个还没回来的人。」\n\n- [留下线索](stay#ending-stay)\n- [登上末班车](leave#ending-leave)\n",
            "adv/chapters/stay.adv.md": "# 留下 {#ending-stay}\n\n乔雨留下了姐姐的名字。\n",
            "adv/chapters/leave.adv.md": "# 离开 {#ending-leave}\n\n车门合上，林舟还拿着那封信。\n",
            "adv/settings/game.json": "{\"entryChapterId\": \"station\"}\n",
        ]

        let sessionA = ProjectSession(id: recordA.id, name: recordA.name, store: library.store, directories: studio.directories)
        let sessionB = ProjectSession(id: recordB.id, name: recordB.name, store: library.store, directories: studio.directories)
        await sessionA.open()
        await sessionB.open()
        defer {
            Task {
                await sessionA.close()
                await sessionB.close()
            }
        }
        // Replace template files with exact byte-identical rain-night-station-v2 fixtures.
        for session in [sessionA, sessionB] {
            for existingPath in Array((session.snapshot?.files ?? [:]).keys) where fixtureFiles[existingPath] == nil {
                try CoordinatedFiles.delete(try session.fileURL(existingPath))
            }
            for (path, content) in fixtureFiles {
                try CoordinatedFiles.write(Data(content.utf8), to: try session.fileURL(path))
            }
            await session.reload()
        }

        let stationPath = "adv/chapters/station.adv.md"
        let filesA = try #require(sessionA.snapshot?.files)
        let filesB = try #require(sessionB.snapshot?.files)
        let canonicalA = try await sessionA.engine.canonicalProjectRevision(files: filesA)
        let canonicalB = try await sessionB.engine.canonicalProjectRevision(files: filesB)
        #expect(canonicalA == canonicalB)

        let revised = fixtureFiles[stationPath]!.replacingOccurrences(of: "一个还没回来的人。", with: "一个我必须等的人。")
        let validPatch: [AgentPatch] = [.rawText(path: stationPath, content: revised)]

        // Cross-project guard (M3): identical bytes, different project IDs must be rejected.
        await #expect(throws: ProjectSession.StoryProposalApplyError.projectMismatch) {
            _ = try await sessionB.applyProposal(
                summary: "Refine dialogue",
                patches: validPatch,
                expectedProjectRevision: canonicalA,
                expectedProjectID: sessionA.id
            )
        }

        // Stale revision guard.
        await #expect(throws: ProjectSession.StoryProposalApplyError.revisionMismatch) {
            _ = try await sessionA.applyProposal(
                summary: "Stale dialogue",
                patches: validPatch,
                expectedProjectRevision: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
                expectedProjectID: sessionA.id
            )
        }

        // Zero-error compile gate (M2).
        let broken = "# 雨夜车站 {#arrival}\n\n- [断链](missing#nowhere)\n"
        await #expect(throws: ProjectSession.StoryProposalApplyError.cannotApply) {
            _ = try await sessionA.applyProposal(
                summary: "Broken branch",
                patches: [.rawText(path: stationPath, content: broken)],
                expectedProjectRevision: canonicalA,
                expectedProjectID: sessionA.id
            )
        }

        // Valid apply succeeds and records appliedSHA256 for conditional undo.
        let applied = try await sessionA.applyProposal(
            summary: "Refine Qiao Yu dialogue",
            patches: validPatch,
            expectedProjectRevision: canonicalA,
            expectedProjectID: sessionA.id
        )
        #expect(applied == [stationPath])
        let stationURL = try sessionA.fileURL(stationPath)
        #expect(try String(contentsOf: stationURL, encoding: .utf8) == revised)

        // Post-apply external edit must block destructive undo.
        let laterEdit = revised.replacingOccurrences(of: "你在等谁？", with: "雨停之前会来车吗？")
        try CoordinatedFiles.write(Data(laterEdit.utf8), to: stationURL)
        await #expect(throws: ProjectSession.StoryProposalApplyError.undoBlocked(stationPath)) {
            try await sessionA.undoLastProposal()
        }
        #expect(try String(contentsOf: stationURL, encoding: .utf8) == laterEdit)
    }

    @Test("Persists pre-POST idempotency key and fingerprint per account and blocks dispatch during reconcile or reservation (M6)")
    func pendingRequestPersistenceAndAdmissionGuards() throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let storeURL = studio.directories.support.appending(path: "agent-pending-requests.json")
        let store = FileAgentPendingRequestStore(fileURL: storeURL)
        let projectID = UUID()

        let requestA = CreateTaskRequest(
            capability: .generateOutline,
            locale: "zh-CN",
            input: ["hint": .string("雨夜车站"), "premise": .string("末班车")],
            project: AgentProjectContext(id: projectID.uuidString, revision: "rev1", files: ["adv/world.md": "# World", "adv/outline.md": "# Outline"])
        )
        let requestAReordered = CreateTaskRequest(
            capability: .generateOutline,
            locale: "zh-CN",
            input: ["premise": .string("末班车"), "hint": .string("雨夜车站")],
            project: AgentProjectContext(id: projectID.uuidString, revision: "rev1", files: ["adv/outline.md": "# Outline", "adv/world.md": "# World"])
        )
        let fp1 = try AgentRequestFingerprint.compute(for: requestA, applicationID: "advjs-studio-web", accountID: "acct-a")
        let fp2 = try AgentRequestFingerprint.compute(for: requestAReordered, applicationID: "advjs-studio-web", accountID: "acct-a")
        let fpOtherAccount = try AgentRequestFingerprint.compute(for: requestA, applicationID: "advjs-studio-web", accountID: "acct-b")
        #expect(fp1.hasPrefix("sha256:"))
        #expect(fp1 == fp2)
        #expect(fp1 != fpOtherAccount)

        // Pre-POST persistence survives reload and isolates accounts.
        let pending = AgentPendingRequest(
            idempotencyKey: "idem-crash-001",
            requestFingerprint: fp1,
            accountID: "acct-a",
            applicationID: "advjs-studio-web",
            projectID: projectID,
            projectRevision: "rev1",
            capability: .generateOutline,
            status: .submitting
        )
        try store.save(pending)
        let reloadedStore = FileAgentPendingRequestStore(fileURL: storeURL)
        #expect(try reloadedStore.load(accountID: "acct-a") == pending)
        #expect(try reloadedStore.load(accountID: "acct-b") == nil)

        // Independent admission blocks (M6).
        #expect(AgentDispatchAdmission.evaluate(
            isSignedIn: true,
            isGenerationEnabled: true,
            activeTaskStatus: .reconcileRequired,
            activeTaskId: "task_rec",
            activeBillingStatus: AgentBillingStatus.none,
            pendingRequest: nil,
            points: nil
        ) == .reconcileRequired(taskId: "task_rec"))
        #expect(AgentDispatchAdmission.evaluate(
            isSignedIn: true,
            isGenerationEnabled: true,
            activeTaskStatus: .failed,
            activeTaskId: "task_bill",
            activeBillingStatus: .reconcileRequired,
            pendingRequest: nil,
            points: nil
        ) == .reconcileRequired(taskId: "task_bill"))
        #expect(AgentDispatchAdmission.evaluate(
            isSignedIn: true,
            isGenerationEnabled: true,
            activeTaskStatus: nil,
            activeTaskId: nil,
            activeBillingStatus: nil,
            pendingRequest: pending,
            points: nil
        ) == .pendingRequestUnreconciled(idempotencyKey: "idem-crash-001", status: .submitting))
        #expect(AgentDispatchAdmission.evaluate(
            isSignedIn: true,
            isGenerationEnabled: true,
            activeTaskStatus: nil,
            activeTaskId: nil,
            activeBillingStatus: nil,
            pendingRequest: nil,
            points: ManagedAgentPointsAccount(availableMicroPoints: 1000, reservedMicroPoints: 500, chargedMicroPoints: 0, activeTask: nil, activeReservationCount: 0)
        ) == .serverReservationPending(activeTask: nil, activeReservationCount: 0, reservedMicroPoints: 500))
        #expect(AgentDispatchAdmission.evaluate(
            isSignedIn: true,
            isGenerationEnabled: false,
            activeTaskStatus: nil,
            activeTaskId: nil,
            activeBillingStatus: nil,
            pendingRequest: nil,
            points: nil
        ) == .generationDisabled)

        // Rejection classification keeps ambiguous outcomes persisted (#3).
        #expect(AgentPendingRequestRecovery.isDefinitivePreAcceptanceRejection(
            AgentError(code: .balanceInsufficient, message: "no points", origin: .serverRejection, httpStatus: 402)
        ))
        #expect(AgentPendingRequestRecovery.isDefinitivePreAcceptanceRejection(
            AgentError(code: .capabilityDisabled, message: "disabled", origin: .serverRejection, httpStatus: 403)
        ))
        #expect(!AgentPendingRequestRecovery.isDefinitivePreAcceptanceRejection(
            AgentError(code: .protocolUnsupported, message: "bad 2xx decode", origin: .responseDecoding, httpStatus: 200)
        ))
        #expect(!AgentPendingRequestRecovery.isDefinitivePreAcceptanceRejection(
            AgentError(code: .invalidRequest, message: "server 500", origin: .serverRejection, httpStatus: 500)
        ))
        #expect(!AgentPendingRequestRecovery.isDefinitivePreAcceptanceRejection(
            AgentError(code: .balanceInsufficient, message: "unknown origin", origin: .unknown)
        ))
        #expect(!AgentPendingRequestRecovery.isDefinitivePreAcceptanceRejection(
            AgentError(code: .upstreamError, message: "timeout", retryable: true, origin: .clientTransport)
        ))
        #expect(!AgentPendingRequestRecovery.isDefinitivePreAcceptanceRejection(
            AgentError(code: .reconcileRequired, message: "ledger", origin: .serverRejection, httpStatus: 409)
        ))
        #expect(!AgentPendingRequestRecovery.isDefinitivePreAcceptanceRejection(
            AgentError(code: .conflict, message: "idem conflict", origin: .serverRejection, httpStatus: 409)
        ))

        let reconcileSnapshot = AgentTaskSnapshot(
            taskId: "task_rec",
            capability: .generateOutline,
            status: .completed,
            billingStatus: .reconcileRequired,
            projectId: projectID.uuidString,
            projectRevision: "rev1",
            streamText: "",
            streamRevision: 0,
            reservedMicroPoints: 100,
            points: AgentPointsSummary(reservedMicroPoints: 100, chargedMicroPoints: 0),
            createdAt: 1,
            updatedAt: 2
        )
        #expect(!AgentPendingRequestRecovery.canClearPendingRequest(snapshot: reconcileSnapshot, points: nil))

        let settledSnapshot = AgentTaskSnapshot(
            taskId: "task_done",
            capability: .generateOutline,
            status: .completed,
            billingStatus: .settled,
            projectId: projectID.uuidString,
            projectRevision: "rev1",
            streamText: "ok",
            streamRevision: 1,
            reservedMicroPoints: 100,
            points: AgentPointsSummary(reservedMicroPoints: 0, chargedMicroPoints: 80),
            createdAt: 1,
            updatedAt: 2
        )
        let pendingPoints = ManagedAgentPointsAccount(availableMicroPoints: 900, reservedMicroPoints: 100, chargedMicroPoints: 80, activeReservationCount: 1)
        let omittedCountPoints = ManagedAgentPointsAccount(availableMicroPoints: 920, reservedMicroPoints: 0, chargedMicroPoints: 80, activeReservationCount: nil)
        let clearPoints = ManagedAgentPointsAccount(availableMicroPoints: 920, reservedMicroPoints: 0, chargedMicroPoints: 80, activeReservationCount: 0)
        #expect(!AgentPendingRequestRecovery.canClearPendingRequest(snapshot: settledSnapshot, points: nil))
        #expect(!AgentPendingRequestRecovery.canClearPendingRequest(snapshot: settledSnapshot, points: pendingPoints))
        #expect(!AgentPendingRequestRecovery.canClearPendingRequest(snapshot: settledSnapshot, points: omittedCountPoints, requireExplicitZeroReservations: true))
        #expect(AgentPendingRequestRecovery.canClearPendingRequest(snapshot: settledSnapshot, points: clearPoints))

        try reloadedStore.clear(accountID: "acct-a")
        #expect(try reloadedStore.load(accountID: "acct-a") == nil)
    }

    @Test("Aligns SSE text.delta offsets in UTF-16 code units across emoji, CJK, and combining characters (S3)")
    func sseUTF16OffsetsAndMultibyteResume() throws {
        #expect(AgentSSEParser.textDeltaOffsetUnit == "utf16-code-unit")
        let chunk1 = "雨夜车站🚂"      // 6 UTF-16 units, 5 grapheme clusters
        let chunk2 = "e\u{0301}🌧️"   // 5 UTF-16 units, 2 grapheme clusters
        let chunk3 = "👨‍👩‍👧‍👦继续" // 13 UTF-16 units, 3 grapheme clusters
        #expect(chunk1.utf16.count == 6)
        #expect(chunk1.count == 5)
        #expect(chunk2.utf16.count == 5)
        #expect(chunk2.count == 2)
        #expect(chunk3.utf16.count == 13)
        #expect(chunk3.count == 3)

        var streamText = ""
        guard case .applied(let after1) = AgentSSEParser.applyTextDelta(current: streamText, delta: chunk1, offset: 0) else {
            Issue.record("Expected chunk1 to apply at offset 0")
            return
        }
        streamText = after1

        // Grapheme-cluster offset (5) MUST be rejected as offsetMismatch, not silently appended.
        #expect(AgentSSEParser.applyTextDelta(current: streamText, delta: chunk2, offset: chunk1.count) == .offsetMismatch(expectedUTF16Offset: 6))

        guard case .applied(let after2) = AgentSSEParser.applyTextDelta(current: streamText, delta: chunk2, offset: 6) else {
            Issue.record("Expected chunk2 to apply at UTF-16 offset 6")
            return
        }
        streamText = after2

        // Overlapping / duplicate delta after combining mark MUST also be rejected.
        #expect(AgentSSEParser.applyTextDelta(current: streamText, delta: "dup", offset: streamText.count) == .offsetMismatch(expectedUTF16Offset: 11))

        guard case .applied(let after3) = AgentSSEParser.applyTextDelta(current: streamText, delta: chunk3, offset: 11) else {
            Issue.record("Expected chunk3 to apply at UTF-16 offset 11")
            return
        }
        #expect(after3 == chunk1 + chunk2 + chunk3)

        // Split UTF-8 bytes right inside the 4-byte emoji and combining mark across SSE chunks.
        let frame1 = "id: evt_1\ndata: {\"protocolVersion\":1,\"id\":\"evt_1\",\"cursor\":\"1:6\",\"event\":{\"type\":\"text.delta\",\"taskId\":\"t_u16\",\"delta\":\"\(chunk1)\",\"offset\":0}}\n\n"
        let frame2 = "id: evt_2\ndata: {\"protocolVersion\":1,\"id\":\"evt_2\",\"cursor\":\"2:11\",\"event\":{\"type\":\"text.delta\",\"taskId\":\"t_u16\",\"delta\":\"\(chunk2)\",\"offset\":6}}\r\n\r\n"
        let frame3 = "id: evt_3\ndata: {\"protocolVersion\":1,\"id\":\"evt_3\",\"cursor\":\"3:24\",\"event\":{\"type\":\"text.delta\",\"taskId\":\"t_u16\",\"delta\":\"\(chunk3)\",\"offset\":11}}\n\n"
        let rawBytes = Array((frame1 + frame2 + frame3).utf8)

        var parser = AgentSSEParser(protocolMode: .v1)
        var parsed: [AgentEventEnvelope] = []
        var idx = 0
        while idx < rawBytes.count {
            let end = min(idx + 5, rawBytes.count) // forces splits inside multi-byte UTF-8 sequences
            parsed.append(contentsOf: try parser.append(Data(rawBytes[idx ..< end])))
            idx = end
        }
        parsed.append(contentsOf: try parser.finish())
        #expect(parsed.count == 3)

        var reassembled = ""
        for envelope in parsed {
            if case .textDelta(_, let delta, let offset) = envelope.event {
                guard case .applied(let next) = AgentSSEParser.applyTextDelta(current: reassembled, delta: delta, offset: offset) else {
                    Issue.record("Failed to apply parsed UTF-16 delta at offset \(offset)")
                    return
                }
                reassembled = next
            }
        }
        #expect(reassembled == chunk1 + chunk2 + chunk3)
    }

    @Test("Normalizes v2 ending UTF-16 offsets, preserves SSE id for Last-Event-ID, and projects all five capabilities (S3/#8/#9/#10)")
    func v2OffsetsSSEIDAndAllCapabilities() throws {
        // Real Runtime v2 wire frame: SSE `id:` holds the cursor; JSON `id` is `job:text.delta:1`; `offset` is ending UTF-16 offset.
        var parser = AgentSSEParser(protocolMode: .v2(applicationId: "advjs-studio-web"))
        let frame1 = "id: v2:1:3\ndata: {\"protocolVersion\":2,\"id\":\"job:text.delta:1\",\"cursor\":\"v2:1:3\",\"event\":{\"type\":\"text.delta\",\"taskId\":\"t_v2\",\"delta\":\"雨🚂\",\"offset\":3}}\n\n"
        let frame2 = "id: v2:1:8\ndata: {\"protocolVersion\":2,\"id\":\"job:text.delta:2\",\"cursor\":\"v2:1:8\",\"event\":{\"type\":\"text.delta\",\"taskId\":\"t_v2\",\"delta\":\"hello\",\"offset\":8}}\n\n"
        let parsed = try parser.append(Data((frame1 + frame2).utf8)) + parser.finish()
        #expect(parsed.count == 2)
        #expect(parsed[0].id == "job:text.delta:1")
        #expect(parsed[0].cursor == "v2:1:3")
        #expect(parsed[0].sseEventID == "v2:1:3")
        if case .textDelta(_, let delta, let offset) = parsed[0].event {
            #expect(delta == "雨🚂")
            #expect(offset == 0)
        }
        else {
            Issue.record("Expected normalized v2 text.delta")
        }
        if case .textDelta(_, let delta, let offset) = parsed[1].event {
            #expect(delta == "hello")
            #expect(offset == 3)
        }
        else {
            Issue.record("Expected normalized ASCII v2 text.delta")
        }

        // Illegal ending offset (< delta UTF-16 length) must throw responseDecoding protocolUnsupported.
        let badOffset = "{\"protocolVersion\":2,\"id\":\"job:text.delta:bad\",\"cursor\":\"v2:1:2\",\"event\":{\"type\":\"text.delta\",\"taskId\":\"t_v2\",\"delta\":\"雨🚂\",\"offset\":2}}"
        #expect(throws: AgentError.self) {
            _ = try AgentV2Projector.projectEventEnvelope(from: Data(badOffset.utf8), applicationId: "advjs-studio-web")
        }

        // Patch capabilities decode proposals and reject non-patch `{ streamText }`.
        for cap in [AgentCapability.generateOutline, .generateChapterDraft, .checkConsistency] {
            let validJSON = """
            {
              "protocolVersion": 2,
              "applicationId": "advjs-studio-web",
              "taskId": "task_\(cap.rawValue)",
              "capability": "\(cap.rawValue)",
              "status": "completed",
              "billingStatus": "settled",
              "context": { "projectId": "11111111-1111-1111-1111-111111111111", "projectRevision": "rev_1" },
              "streamText": "",
              "streamRevision": 1,
              "reservedMicroPoints": 100,
              "chargedMicroPoints": 50,
              "result": {
                "summary": "OK",
                "projectRevision": "rev_1",
                "patches": [],
                "diagnostics": []
              },
              "createdAt": 1,
              "updatedAt": 2
            }
            """
            let snap = try AgentV2Projector.projectTaskSnapshot(from: Data(validJSON.utf8), applicationId: "advjs-studio-web")
            #expect(snap.capability == cap)
            #expect(snap.applicationId == "advjs-studio-web")
            #expect(snap.proposal?.summary == "OK")

            let badJSON = validJSON.replacingOccurrences(
                of: "\"summary\": \"OK\",\n    \"projectRevision\": \"rev_1\",\n    \"patches\": [],\n    \"diagnostics\": []",
                with: "\"streamText\": \"unexpected\""
            )
            #expect(throws: AgentError.self) {
                _ = try AgentV2Projector.projectTaskSnapshot(from: Data(badJSON.utf8), applicationId: "advjs-studio-web")
            }
        }

        // Non-patch capabilities decode `{ streamText }` without throwing and keep `proposal == nil`.
        for (cap, payloadText) in [
            (AgentCapability.suggestPlot, #"{"suggestions":[{"label":"A","synopsis":"B","hook":"C"}]}"#),
            (AgentCapability.simulateRoleplay, #"{"lines":[{"speakerId":"lin","speakerName":"Lin","content":"Hi"}]}"#),
        ] {
            let escaped = payloadText.replacingOccurrences(of: "\"", with: "\\\"")
            let snapJSON = """
            {
              "protocolVersion": 2,
              "applicationId": "advjs-studio-web",
              "taskId": "task_\(cap.rawValue)",
              "capability": "\(cap.rawValue)",
              "status": "completed",
              "billingStatus": "settled",
              "context": { "projectId": "11111111-1111-1111-1111-111111111111", "projectRevision": "rev_1" },
              "streamText": "",
              "streamRevision": 1,
              "reservedMicroPoints": 100,
              "chargedMicroPoints": 50,
              "result": { "streamText": "\(escaped)" },
              "createdAt": 1,
              "updatedAt": 2
            }
            """
            let snap = try AgentV2Projector.projectTaskSnapshot(from: Data(snapJSON.utf8), applicationId: "advjs-studio-web")
            #expect(snap.capability == cap)
            #expect(snap.proposal == nil)
            #expect(snap.streamText == payloadText)

            let eventJSON = """
            {
              "protocolVersion": 2,
              "id": "job:result.ready:1",
              "cursor": "v2:1:9",
              "event": {
                "type": "result.ready",
                "taskId": "task_\(cap.rawValue)",
                "result": { "streamText": "\(escaped)" }
              }
            }
            """
            let env = try AgentV2Projector.projectEventEnvelope(from: Data(eventJSON.utf8), applicationId: "advjs-studio-web", sseEventID: "v2:1:9")
            #expect(env.sseEventID == "v2:1:9")
            if case .resultText(let tid, let text) = env.event {
                #expect(tid == "task_\(cap.rawValue)")
                #expect(text == payloadText)
            }
            else {
                Issue.record("Expected resultText for non-patch capability \(cap.rawValue)")
            }
        }
    }
}
