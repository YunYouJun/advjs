import Foundation
import StudioKit
import Testing

@Suite("Playtest save store")
struct PlaytestSaveStoreTests {
    @Test("Saves, lists, overwrites, deletes, and isolates slots per project across store instances")
    func roundTripAndIsolation() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let store = PlaytestSaveStore(directories: studio.directories)
        let projectA = UUID()
        let projectB = UUID()
        let snapshotA = Data(#"{"schemaVersion":1,"programId":"p1","state":{"cursor":{"chapterId":"01","nodeId":"n3"}}}"#.utf8)
        let snapshotB = Data(#"{"schemaVersion":1,"programId":"p2","state":{"cursor":{"chapterId":"02","nodeId":"n1"}}}"#.utf8)

        let slot1 = PlaytestSaveSlot(
            slot: 1,
            savedAt: Date(timeIntervalSince1970: 1_760_000_000),
            chapterId: "01",
            nodeId: "n3",
            chapterTitle: "Opening",
            previewText: "Lanterns along the quay.",
            programDigest: "digest-a",
            snapshotJSON: snapshotA
        )
        try await store.save(slot1, projectID: projectA)
        try await store.save(
            PlaytestSaveSlot(
                slot: 1,
                savedAt: Date(timeIntervalSince1970: 1_760_000_050),
                chapterId: "02",
                nodeId: "n1",
                chapterTitle: "Harbor",
                previewText: "Sea fog.",
                programDigest: "digest-b",
                snapshotJSON: snapshotB
            ),
            projectID: projectB
        )

        #expect(try await store.list(projectID: projectA) == [slot1])
        #expect(try await store.load(slot: 1, projectID: projectA) == slot1)
        #expect(try await store.load(slot: 1, projectID: projectB)?.chapterId == "02")
        #expect(try await store.load(slot: 2, projectID: projectA) == nil)

        let reopened = PlaytestSaveStore(directories: studio.directories)
        let updated = PlaytestSaveSlot(
            slot: 1,
            savedAt: Date(timeIntervalSince1970: 1_760_000_100),
            chapterId: "01",
            nodeId: "n5",
            chapterTitle: "Opening",
            previewText: "Bell tower.",
            programDigest: "digest-a",
            snapshotJSON: snapshotA
        )
        try await reopened.save(updated, projectID: projectA)
        #expect(try await reopened.load(slot: 1, projectID: projectA) == updated)

        try await reopened.delete(slot: 1, projectID: projectA)
        #expect(try await reopened.list(projectID: projectA).isEmpty)
        #expect(try await reopened.list(projectID: projectB).count == 1)

        try await reopened.clearAll(projectID: projectB)
        #expect(try await reopened.list(projectID: projectB).isEmpty)
    }

    @Test("Rejects out-of-range slot numbers")
    func rejectsInvalidSlot() async throws {
        let studio = try TemporaryStudio()
        defer { studio.remove() }
        let store = PlaytestSaveStore(directories: studio.directories)
        let bad = PlaytestSaveSlot(
            slot: 9,
            chapterId: "01",
            nodeId: "n1",
            chapterTitle: nil,
            previewText: nil,
            programDigest: "digest",
            snapshotJSON: Data("{}".utf8)
        )
        await #expect(throws: PlaytestSaveError.invalidSlot) {
            try await store.save(bad, projectID: UUID())
        }
        await #expect(throws: PlaytestSaveError.invalidSlot) {
            _ = try await store.load(slot: 0, projectID: UUID())
        }
        await #expect(throws: PlaytestSaveError.invalidSlot) {
            try await store.delete(slot: 7, projectID: UUID())
        }
    }
}
