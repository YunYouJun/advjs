import CryptoKit
import Foundation
import YunleAuth
#if os(iOS)
import YunleAuthBrowser
#endif

public enum StudioLibraryError: LocalizedError, Equatable, Sendable {
    case conflict, invalidSource, quota, integrity, unavailable

    public var errorDescription: String? {
        switch self {
        case .conflict:
            String(localized: "The item changed in the cloud. Refresh and check the latest version.")
        case .invalidSource:
            String(localized: "The file path or content is invalid.")
        case .quota:
            String(localized: "This file is too large or your account storage is full.")
        case .integrity:
            String(localized: "The file could not be verified. Please try again.")
        case .unavailable:
            String(localized: "Cloud storage is temporarily unavailable. Check your connection and try again.")
        }
    }
}

public struct LibraryCharacter: Decodable, Equatable, Identifiable, Sendable {
    public let id: String
    public let name: String
    public let revision: String
    public let updatedAt: String
}

public struct LibraryCharacterFile: Decodable, Sendable {
    public let id: String
    public let name: String
    public let revision: String
    public let source: String
}

/// Native and Web Studio use the same account-scoped endpoints.
/// The SDK owns all tokens, including rotation and restoration from the Keychain.
public final class StudioLibraryClient: CloudAssetsService, Sendable {
    private let origin: URL
    private let auth: YunleAuthClient

    public var isLocal: Bool { origin != Self.apiOrigin }
    public var authConfig: YunleAuthConfig { auth.config }
    public var accountClient: YunleAccountClient {
        YunleAccountClient(
            config: auth.config,
            platformAPIOrigin: origin.absoluteString,
            transport: { request in try await EphemeralURLTransport.shared.send(request) }
        )
    }
    private static let apiOrigin = URL(string: "https://api.yunle.fun")!

    public static func production(ephemeral: Bool = false) -> StudioLibraryClient {
        StudioLibraryClient(origin: apiOrigin, ephemeral: ephemeral)
    }

    public convenience init?(localOrigin: String?, ephemeral: Bool = false) {
        guard let raw = localOrigin,
              let url = URL(string: raw),
              let host = url.host, ["127.0.0.1", "localhost"].contains(host),
              let scheme = url.scheme, ["http", "https"].contains(scheme),
              raw == "\(scheme)://\(host)" + (url.port.map { ":\($0)" } ?? "")
        else { return nil }
        self.init(origin: url, ephemeral: ephemeral)
    }

    private init(origin: URL, ephemeral: Bool) {
        self.origin = origin
        let local = origin != Self.apiOrigin
        let config = YunleAuthConfig(
            issuerURL: local ? "\(origin.absoluteString)/api/auth" : "https://auth.yunle.fun/api/auth",
            clientID: "advjs-studio-ios",
            redirect: .customScheme(scheme: "org.advjs.studio", path: "/oauth/callback"),
            resource: local ? "https://api.yunle.fun" : "https://advjs-api.yunle.fun",
            scopes: ["openid", "profile", "offline_access"],
            storageNamespace: "studio-library-\(origin.absoluteString)",
            // The production first-party client accepts explicit consent together with login.
            promptPolicy: local ? nil : AuthPromptPolicy(
                standard: [.login, .consent],
                switchAccount: [.login, .consent, .selectAccount]
            ),
            allowLocalhostHttp: local
        )
        auth = YunleAuthClient(
            config: config,
            storage: ephemeral ? InMemoryAuthStorage() : nil,
            transport: { request in try await EphemeralURLTransport.shared.send(request) }
        )
    }

    private func profile(_ snapshot: AuthSnapshot) throws -> AccountProfile {
        guard snapshot.status == .authenticated, let uid = snapshot.uid else { throw IdentityError.sessionExpired }
        return AccountProfile(
            uid: uid,
            displayName: snapshot.displayName ?? uid,
            avatarURL: snapshot.avatarURL.flatMap(URL.init(string:))
        )
    }

    static func resolveRestoreState(
        snapshot: AuthSnapshot,
        healthCheck: @Sendable () async throws -> Void
    ) async throws -> AccountState {
        if snapshot.status == .reauthRequired {
            return .expired(IdentityError.sessionExpired.errorDescription)
        }
        guard snapshot.status == .authenticated, let uid = snapshot.uid else {
            return .signedOut
        }
        let cachedProfile = AccountProfile(
            uid: uid,
            displayName: snapshot.displayName ?? uid,
            avatarURL: snapshot.avatarURL.flatMap(URL.init(string:))
        )
        do {
            try await healthCheck()
            return .signedIn(cachedProfile)
        }
        catch IdentityError.sessionExpired, IdentityError.unauthorized {
            return .expired(IdentityError.sessionExpired.errorDescription)
        }
        catch is URLError, StudioLibraryError.unavailable {
            // Keep the persisted Keychain session visible offline; requests revalidate when online.
            return .signedIn(cachedProfile)
        }
    }

    public func restoreSession() async throws -> AccountState {
        let snapshot = await auth.currentSnapshot()
        let resolved = try await Self.resolveRestoreState(snapshot: snapshot) {
            _ = try await health()
        }
        if case .signedIn = resolved {
            return .signedIn(try profile(await auth.currentSnapshot()))
        }
        return resolved
    }

    public func refreshProfile() async throws -> AccountProfile {
        _ = await auth.refreshProfileIfNeeded(force: true)
        return try profile(await auth.currentSnapshot())
    }

    public func signOut() async {
        _ = await auth.signOut()
    }

    #if os(iOS)
    @MainActor
    public func signIn(switchAccount: Bool = false) async throws -> AccountProfile {
        guard let anchor = YunleWebAuthSession.defaultPresentationAnchor() else { throw StudioLibraryError.unavailable }
        let browser = YunleWebAuthSession()
        return try await signIn(mode: switchAccount ? .switchAccount : .standard) { request in
            try await browser.authenticate(request: request, anchor: anchor, prefersEphemeralSession: true)
        }
    }
    #endif

    @MainActor
    func signIn(
        mode: AuthSignInMode = .standard,
        authorize: (PendingSignInRequest) async throws -> URL
    ) async throws -> AccountProfile {
        let request = try await auth.beginSignIn(mode: mode)
        do {
            let callback = try await authorize(request)
            let result = await auth.completeCallback(url: callback, attemptID: request.attemptID)
            return try profile(result.get())
        }
        catch {
            await auth.cancelSignIn(attemptID: request.attemptID)
            if case YunleAuthError.cancelled = error { throw IdentityError.cancelled }
            throw IdentityError.invalidCallback
        }
    }

    private func request(
        _ path: String, query: URLQueryItem? = nil, method: String = "GET",
        body: Data? = nil, type: String? = nil, digest: String? = nil
    ) async throws -> (Data, HTTPURLResponse) {
        let session = await auth.currentSnapshot()
        guard session.status == .authenticated, let uid = session.uid, let sessionID = session.sessionID
        else { throw IdentityError.sessionExpired }
        let token = try await auth.getAccessToken(expectedUID: uid, expectedSessionID: sessionID)
        var url = origin.appending(path: "v1/advjs").appending(path: path)
        if let query {
            // Foundation leaves literal '+' in URLQueryItem, but the API's form decoder
            // reads it as a space. Preserve both filenames as distinct project keys.
            guard var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
                throw StudioLibraryError.invalidSource
            }
            parts.queryItems = [query]
            parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
            guard let encoded = parts.url else { throw StudioLibraryError.invalidSource }
            url = encoded
        }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
        request.httpMethod = method
        request.httpBody = body
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        if let type { request.setValue(type, forHTTPHeaderField: "Content-Type") }
        if let digest { request.setValue(digest, forHTTPHeaderField: "X-Content-SHA256") }
        try Task.checkCancellation()
        let (data, response) = try await EphemeralURLTransport.shared.send(request)
        let current = await auth.currentSnapshot()
        guard current.status == .authenticated, current.uid == uid, current.sessionID == sessionID
        else { throw IdentityError.sessionExpired }
        try Task.checkCancellation()
        switch response.statusCode {
        case 200 ..< 300: return (data, response)
        case 401, 403: throw IdentityError.sessionExpired
        case 409: throw StudioLibraryError.conflict
        case 413: throw StudioLibraryError.quota
        case 422: throw StudioLibraryError.integrity
        default: throw StudioLibraryError.unavailable
        }
    }

    public func characters() async throws -> [LibraryCharacter] {
        struct Response: Decodable { let characters: [LibraryCharacter] }
        let (data, _) = try await request("characters")
        return try JSONDecoder().decode(Response.self, from: data).characters
    }

    private func characterPath(_ id: String) throws -> String {
        guard !id.isEmpty, !id.contains(where: { "./\\?#%".contains($0) }) else { throw StudioLibraryError.invalidSource }
        return "characters/\(id)"
    }

    public func character(_ selected: LibraryCharacter) async throws -> LibraryCharacterFile {
        let (data, _) = try await request(characterPath(selected.id))
        let file = try JSONDecoder().decode(LibraryCharacterFile.self, from: data)
        guard file.id == selected.id, file.name == selected.name, file.revision == selected.revision
        else { throw StudioLibraryError.conflict }
        return file
    }

    @discardableResult
    public func save(_ character: ProjectCharacterFile, expectedRevision: String?) async throws -> LibraryCharacter {
        // A missing key must not be mistaken for an explicit create.
        let body: [String: Any] = [
            "name": character.name, "source": character.source,
            "expectedRevision": (expectedRevision as Any?) ?? NSNull(),
        ]
        let (data, _) = try await request(
            characterPath(character.id), method: "PUT",
            body: JSONSerialization.data(withJSONObject: body), type: "application/json"
        )
        let saved = try JSONDecoder().decode(LibraryCharacter.self, from: data)
        guard saved.id == character.id, saved.name == character.name else { throw StudioLibraryError.integrity }
        return saved
    }

    public func health() async throws -> CloudAssetsHealth {
        struct Health: Decodable { let uid: String }
        let (data, _) = try await request("library")
        let snapshot = await auth.currentSnapshot()
        guard try JSONDecoder().decode(Health.self, from: data).uid == snapshot.uid else { throw IdentityError.sessionExpired }
        return CloudAssetsHealth()
    }

    public func listFiles(prefix: String) async throws -> [CloudFileInfo] {
        struct Response: Decodable { let files: [CloudFileInfo] }
        let (data, _) = try await request("files", query: URLQueryItem(name: "prefix", value: prefix))
        return try JSONDecoder().decode(Response.self, from: data).files
    }

    private func sha256(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    public func upload(key: String, data: Data, contentType: String) async throws -> CloudAssetPublishResult {
        struct Receipt: Decodable { let key: String; let sha256: String; let size: Int }
        let digest = sha256(data)
        let (body, _) = try await request(
            "files/content", query: URLQueryItem(name: "key", value: key), method: "PUT",
            body: data, type: contentType.isEmpty ? "application/octet-stream" : contentType, digest: digest
        )
        let receipt = try JSONDecoder().decode(Receipt.self, from: body)
        guard receipt.key == key, receipt.sha256 == digest, receipt.size == data.count else { throw StudioLibraryError.integrity }
        return CloudAssetPublishResult(key: key, assetID: nil, bytes: data.count, contentType: contentType)
    }

    public func download(key: String) async throws -> Data {
        let (data, response) = try await request("files/content", query: URLQueryItem(name: "key", value: key))
        guard sha256(data) == response.value(forHTTPHeaderField: "X-Content-SHA256") else { throw StudioLibraryError.integrity }
        return data
    }

    public func deleteAsset(key: String) async throws {
        _ = try await request("files/content", query: URLQueryItem(name: "key", value: key), method: "DELETE")
    }
}
