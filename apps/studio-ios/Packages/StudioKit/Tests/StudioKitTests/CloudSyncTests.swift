import Foundation
@testable import StudioKit
import Testing

@Suite("Cloud Sync & Assets", .serialized)
struct CloudSyncTests {
    @Test("classifySyncCandidates matches Web Studio conflict rules with and without baseline")
    func classificationParity() {
        // Without baseline: newer wins
        let firstSync = CloudSyncClassifier.classify(
            localPaths: ["adv/world.md": 2000, "adv/old.md": 1000, "local-only.md": 500],
            cloudPaths: ["adv/world.md": 1000, "adv/old.md": 2000, "cloud-only.md": 500],
            baselineMs: nil
        )
        let decisionsFirst = Dictionary(uniqueKeysWithValues: firstSync.map { ($0.path, $0.decision) })
        #expect(decisionsFirst["adv/world.md"] == .upload)
        #expect(decisionsFirst["adv/old.md"] == .download)
        #expect(decisionsFirst["local-only.md"] == .upload)
        #expect(decisionsFirst["cloud-only.md"] == .download)

        // With baseline: both changed -> conflict; unchanged -> noop
        let withBaseline = CloudSyncClassifier.classify(
            localPaths: ["a.md": 1500, "b.md": 900, "c.md": 1500, "d.md": 900],
            cloudPaths: ["a.md": 1600, "b.md": 1600, "c.md": 900, "d.md": 900],
            baselineMs: 1000
        )
        let decisions = Dictionary(uniqueKeysWithValues: withBaseline.map { ($0.path, $0.decision) })
        #expect(decisions["a.md"] == .conflict)
        #expect(decisions["b.md"] == .download)
        #expect(decisions["c.md"] == .upload)
        #expect(decisions["d.md"] == .noop)
    }

    @Test("ManagedCloudAssetsClient executes reserveUpload -> PUT -> finalizeUpload and createPreview -> GET")
    func assetUploadAndDownloadPipeline() async throws {
        final class State: @unchecked Sendable {
            var actions: [String] = []
            var uploadedBytes: Data?
            var putStatus = 200
        }
        let state = State()

        let client = ManagedCloudAssetsClient(
            invokeFunction: { name, body in
                #expect(name == "advjsAssets")
                let json = try JSONSerialization.jsonObject(with: body) as? [String: Any]
                let action = json?["action"] as? String ?? ""
                state.actions.append(action)
                switch action {
                case "reserveUpload":
                    return Data("""
                    {"ok":true,"upload":{"uploadId":"upl_1","url":"https://cos.example/staging","headers":{"x-cos-acl":"private"},"expiresAt":"2026-12-31T00:00:00Z"}}
                    """.utf8)
                case "finalizeUpload":
                    return Data("""
                    {"ok":true,"asset":{"id":"ast_1"}}
                    """.utf8)
                case "createPreview":
                    return Data("""
                    {"ok":true,"preview":{"url":"https://cos.example/preview"}}
                    """.utf8)
                default:
                    return Data("{\"ok\":true}".utf8)
                }
            },
            transferRequest: { request in
                if request.httpMethod == "PUT" {
                    state.uploadedBytes = request.httpBody
                    let response = HTTPURLResponse(url: request.url!, statusCode: state.putStatus, httpVersion: nil, headerFields: nil)!
                    return (Data(), response)
                }
                let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
                return (Data("downloaded-scene".utf8), response)
            }
        )

        let payload = Data("fake-png-bytes".utf8)
        let published = try await client.upload(key: "adv-projects/demo/bg.png", data: payload, contentType: "image/png")
        #expect(published.assetID == "ast_1")
        #expect(state.actions == ["reserveUpload", "finalizeUpload"])
        #expect(state.uploadedBytes == payload)

        let downloaded = try await client.download(key: "adv-projects/demo/bg.png")
        #expect(String(data: downloaded, encoding: .utf8) == "downloaded-scene")
        #expect(state.actions == ["reserveUpload", "finalizeUpload", "createPreview"])

        // Error propagation when PUT fails with 403
        state.putStatus = 403
        await #expect(throws: CloudSyncError.self) {
            _ = try await client.upload(key: "adv-projects/demo/bg.png", data: payload, contentType: "image/png")
        }
    }
}
