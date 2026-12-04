import Foundation

public struct CloudAssetsHealth: Equatable, Sendable {
    public let bucket: String?
    public let region: String?

    public init(bucket: String? = nil, region: String? = nil) {
        self.bucket = bucket
        self.region = region
    }
}

public protocol CloudAssetsService: Sendable {
    func health() async throws -> CloudAssetsHealth
    func listFiles(prefix: String) async throws -> [CloudFileInfo]
    func upload(key: String, data: Data, contentType: String) async throws -> CloudAssetPublishResult
    func download(key: String) async throws -> Data
    func deleteAsset(key: String) async throws
}

/// Calls CloudBase function `advjsAssets` (`health`, `listFiles`, `reserveUpload`, `finalizeUpload`,
/// `createPreview`, `deleteAsset`) with signed COS transfers and zero permanent credentials on device.
public struct ManagedCloudAssetsClient: CloudAssetsService, Sendable {
    private let invokeFunction: @Sendable (String, Data) async throws -> Data
    private let transferRequest: @Sendable (URLRequest) async throws -> (Data, HTTPURLResponse)

    public init(
        account: YunleAccount,
        transferRequest: (@Sendable (URLRequest) async throws -> (Data, HTTPURLResponse))? = nil
    ) {
        self.init(
            invokeFunction: { name, body in
                try await account.callCloudFunction(name: name, body: body)
            },
            transferRequest: transferRequest
        )
    }

    public init(
        invokeFunction: @escaping @Sendable (String, Data) async throws -> Data,
        transferRequest: (@Sendable (URLRequest) async throws -> (Data, HTTPURLResponse))? = nil
    ) {
        self.invokeFunction = invokeFunction
        self.transferRequest = transferRequest ?? { request in
            try await EphemeralURLTransport.shared.send(request)
        }
    }

    public func health() async throws -> CloudAssetsHealth {
        let envelope = try await callAdvjsAssets(["action": "health"])
        return CloudAssetsHealth(bucket: envelope.bucket, region: envelope.region)
    }

    public func listFiles(prefix: String) async throws -> [CloudFileInfo] {
        let envelope = try await callAdvjsAssets([
            "action": "listFiles",
            "prefix": prefix,
        ])
        return envelope.files ?? []
    }

    public func upload(key: String, data: Data, contentType: String) async throws -> CloudAssetPublishResult {
        let resolvedType = contentType.isEmpty ? Self.inferContentType(for: key, isText: false) : contentType
        let reservation = try await callAdvjsAssets([
            "action": "reserveUpload",
            "key": key,
            "bytes": data.count,
            "contentType": resolvedType,
        ])
        guard let upload = reservation.upload,
              let putURL = URL(string: upload.url)
        else {
            throw CloudSyncError.uploadFailed("Asset service did not return an upload grant.")
        }

        var putRequest = URLRequest(url: putURL)
        putRequest.httpMethod = "PUT"
        putRequest.httpBody = data
        for (headerKey, headerValue) in upload.headers {
            putRequest.setValue(headerValue, forHTTPHeaderField: headerKey)
        }
        if putRequest.value(forHTTPHeaderField: "Content-Type") == nil {
            putRequest.setValue(resolvedType, forHTTPHeaderField: "Content-Type")
        }

        let (_, putResponse) = try await transferRequest(putRequest)
        guard (200 ..< 300).contains(putResponse.statusCode) else {
            throw CloudSyncError.uploadFailed("COS storage PUT returned HTTP \(putResponse.statusCode).")
        }

        let completion = try await callAdvjsAssets([
            "action": "finalizeUpload",
            "uploadId": upload.uploadId,
        ])
        return CloudAssetPublishResult(
            key: key,
            assetID: completion.finalizedAsset?.resolvedID,
            bytes: data.count,
            contentType: resolvedType
        )
    }

    public func download(key: String) async throws -> Data {
        let result = try await callAdvjsAssets([
            "action": "createPreview",
            "key": key,
        ])
        guard let preview = result.preview,
              let getURL = URL(string: preview.url)
        else {
            throw CloudSyncError.downloadFailed("Asset service did not return a download capability.")
        }

        var getRequest = URLRequest(url: getURL)
        getRequest.httpMethod = "GET"
        let (data, response) = try await transferRequest(getRequest)
        guard (200 ..< 300).contains(response.statusCode) else {
            throw CloudSyncError.downloadFailed("COS storage GET returned HTTP \(response.statusCode).")
        }
        return data
    }

    public func deleteAsset(key: String) async throws {
        _ = try await callAdvjsAssets([
            "action": "deleteAsset",
            "key": key,
        ])
    }

    public static func inferContentType(for key: String, isText: Bool) -> String {
        let ext = (key as NSString).pathExtension.lowercased()
        switch ext {
        case "avif": return "image/avif"
        case "css": return "text/css; charset=utf-8"
        case "flac": return "audio/flac"
        case "gif": return "image/gif"
        case "heic": return "image/heic"
        case "jpeg", "jpg": return "image/jpeg"
        case "json": return "application/json"
        case "m4a": return "audio/mp4"
        case "md": return "text/markdown; charset=utf-8"
        case "mp3": return "audio/mpeg"
        case "mp4": return "video/mp4"
        case "ogg": return "audio/ogg"
        case "png": return "image/png"
        case "svg": return "image/svg+xml"
        case "txt": return "text/plain; charset=utf-8"
        case "wav": return "audio/wav"
        case "webm": return "video/webm"
        case "webp": return "image/webp"
        case "yaml", "yml": return "application/yaml"
        default:
            return isText ? "text/plain; charset=utf-8" : "application/octet-stream"
        }
    }

    // MARK: - Function Envelope

    private struct GatewayWrapper: Decodable {
        let responseData: String?

        enum CodingKeys: String, CodingKey {
            case responseData = "response_data"
        }
    }

    private struct FunctionError: Decodable {
        let code: String?
        let message: String?
    }

    private struct UploadGrant: Decodable {
        let uploadId: String
        let url: String
        let headers: [String: String]
        let expiresAt: String?

        enum CodingKeys: String, CodingKey {
            case uploadId
            case url
            case headers
            case expiresAt
        }

        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            self.uploadId = try container.decode(String.self, forKey: .uploadId)
            self.url = try container.decode(String.self, forKey: .url)
            self.headers = try container.decodeIfPresent([String: String].self, forKey: .headers) ?? [:]
            if let str = try? container.decode(String.self, forKey: .expiresAt) {
                self.expiresAt = str
            }
            else if let num = try? container.decode(Int64.self, forKey: .expiresAt) {
                self.expiresAt = String(num)
            }
            else {
                self.expiresAt = nil
            }
        }
    }

    private struct PreviewGrant: Decodable {
        let url: String
    }

    private struct FinalizedAsset: Decodable {
        let id: String?
        let _id: String?

        var resolvedID: String? { id ?? _id }
    }

    private struct Envelope: Decodable {
        let ok: Bool?
        let error: FunctionError?
        let bucket: String?
        let region: String?
        let files: [CloudFileInfo]?
        let upload: UploadGrant?
        let preview: PreviewGrant?
        let finalizedAsset: FinalizedAsset?

        enum CodingKeys: String, CodingKey {
            case ok
            case error
            case bucket
            case region
            case files
            case upload
            case preview
            case finalizedAsset = "asset"
        }
    }

    private func callAdvjsAssets(_ payload: [String: Any]) async throws -> Envelope {
        let body = try JSONSerialization.data(withJSONObject: payload, options: [])
        let rawData = try await invokeFunction("advjsAssets", body)

        // CloudBase gateway responses may either be the function return value directly or `{ response_data: "<json>" }`.
        let effectiveData: Data
        if let wrapper = try? JSONDecoder().decode(GatewayWrapper.self, from: rawData),
           let inner = wrapper.responseData {
            effectiveData = Data(inner.utf8)
        }
        else {
            effectiveData = rawData
        }

        let envelope: Envelope
        do {
            envelope = try JSONDecoder().decode(Envelope.self, from: effectiveData)
        }
        catch {
            throw CloudSyncError.serviceRejected(code: nil, message: "AdvJS asset service returned an invalid response.")
        }

        if let error = envelope.error {
            throw CloudSyncError.serviceRejected(
                code: error.code,
                message: error.message ?? error.code ?? "AdvJS asset service failed."
            )
        }
        guard envelope.ok == true else {
            throw CloudSyncError.serviceRejected(code: nil, message: "AdvJS asset service rejected the request.")
        }
        return envelope
    }
}
