import Foundation

public struct SSOExchangeResult: Decodable, Equatable, Sendable {
    public let ok: Bool
    public let ticket: String
    public let identityAssertion: String

    public init(ok: Bool, ticket: String, identityAssertion: String) {
        self.ok = ok
        self.ticket = ticket
        self.identityAssertion = identityAssertion
    }
}

public struct CloudbaseTokenResult: Decodable, Equatable, Sendable, CustomStringConvertible, CustomDebugStringConvertible {
    public let accessToken: String
    public let refreshToken: String
    public let expiresIn: Int
    public let subject: String
    public let tokenType: String

    public var description: String { "CloudbaseTokenResult(subject: \(subject), tokens: <redacted>)" }
    public var debugDescription: String { description }

    enum CodingKeys: String, CodingKey {
        case accessToken = "access_token"
        case refreshToken = "refresh_token"
        case expiresIn = "expires_in"
        case subject = "sub"
        case tokenType = "token_type"
    }

    public init(accessToken: String, refreshToken: String, expiresIn: Int, subject: String, tokenType: String = "Bearer") {
        self.accessToken = accessToken
        self.refreshToken = refreshToken
        self.expiresIn = expiresIn
        self.subject = subject
        self.tokenType = tokenType
    }

    func validate() throws {
        guard tokenType.caseInsensitiveCompare("Bearer") == .orderedSame,
              !subject.isEmpty, subject.count <= 128,
              !accessToken.isEmpty, accessToken.utf8.count <= 4096,
              !refreshToken.isEmpty, refreshToken.utf8.count <= 4096,
              !accessToken.contains(where: \.isWhitespace),
              !refreshToken.contains(where: \.isWhitespace),
              expiresIn > 0, expiresIn <= 7 * 24 * 3600
        else {
            throw IdentityError.server("Malformed CloudBase token payload")
        }
    }
}

public protocol IdentityNetworking: Sendable {
    func fetchJWKS() async throws -> IdentityAssertion.KeySet
    func exchangeCode(code: String, nonce: String, codeVerifier: String) async throws -> SSOExchangeResult
    func signInCustom(ticket: String, deviceID: String) async throws -> CloudbaseTokenResult
    func refreshToken(_ refreshToken: String, deviceID: String) async throws -> CloudbaseTokenResult
    func fetchProfile(accessToken: String, deviceID: String) async throws -> AccountProfile
    func signOut(accessToken: String, deviceID: String) async throws
    func callCloudFunction(name: String, body: Data, accessToken: String, deviceID: String) async throws -> Data
}

public final class EphemeralURLTransport: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    public static let shared = EphemeralURLTransport()

    private let session: URLSession

    private override init() {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpShouldSetCookies = false
        configuration.httpCookieAcceptPolicy = .never
        configuration.httpCookieStorage = nil
        configuration.urlCache = nil
        configuration.urlCredentialStorage = nil
        configuration.timeoutIntervalForRequest = 20
        configuration.timeoutIntervalForResource = 45
        self.session = URLSession(configuration: configuration)
        super.init()
    }

    public func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (data, response) = try await session.data(for: request, delegate: self)
        guard let httpResponse = response as? HTTPURLResponse else {
            throw IdentityError.network("Non-HTTP response")
        }
        return (data, httpResponse)
    }

    public func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        // Never leak PKCE verifiers, SSO tickets, or Bearer tokens across redirects.
        completionHandler(nil)
    }
}

public struct CloudbaseIdentityAPI: IdentityNetworking {
    public let configuration: SSOConfiguration
    private let sendRequest: @Sendable (URLRequest) async throws -> (Data, HTTPURLResponse)

    public init(
        configuration: SSOConfiguration,
        sendRequest: (@Sendable (URLRequest) async throws -> (Data, HTTPURLResponse))? = nil
    ) {
        self.configuration = configuration
        self.sendRequest = sendRequest ?? { request in
            try await EphemeralURLTransport.shared.send(request)
        }
    }

    public func fetchJWKS() async throws -> IdentityAssertion.KeySet {
        let data = try await send(url: configuration.exchangeURL, method: "GET")
        return try decode(IdentityAssertion.KeySet.self, from: data)
    }

    public func exchangeCode(code: String, nonce: String, codeVerifier: String) async throws -> SSOExchangeResult {
        let payload: [String: String] = [
            "action": "exchangeSsoCode",
            "clientId": configuration.clientID,
            "redirectUri": configuration.redirectURL.absoluteString,
            "scope": configuration.scope,
            "code": code,
            "nonce": nonce,
            "codeVerifier": codeVerifier,
        ]
        let body = try JSONEncoder().encode(payload)
        let data = try await send(
            url: configuration.exchangeURL,
            method: "POST",
            body: body,
            origin: configuration.origin
        )
        let result = try decode(SSOExchangeResult.self, from: data)
        guard result.ok, !result.ticket.isEmpty, result.ticket.utf8.count <= 16384 else {
            throw IdentityError.server("SSO ticket exchange rejected")
        }
        return result
    }

    public func signInCustom(ticket: String, deviceID: String) async throws -> CloudbaseTokenResult {
        let body = try JSONEncoder().encode([
            "provider_id": "custom",
            "ticket": ticket,
        ])
        let data = try await send(
            url: authURL("signin/custom"),
            method: "POST",
            body: body,
            deviceID: deviceID
        )
        let token = try decode(CloudbaseTokenResult.self, from: data)
        try token.validate()
        return token
    }

    public func refreshToken(_ refreshToken: String, deviceID: String) async throws -> CloudbaseTokenResult {
        let body = try JSONEncoder().encode([
            "grant_type": "refresh_token",
            "refresh_token": refreshToken,
        ])
        let data = try await send(
            url: authURL("token"),
            method: "POST",
            body: body,
            deviceID: deviceID
        )
        let token = try decode(CloudbaseTokenResult.self, from: data)
        try token.validate()
        return token
    }

    public func fetchProfile(accessToken: String, deviceID: String) async throws -> AccountProfile {
        let data = try await send(
            url: authURL("user/me"),
            method: "GET",
            accessToken: accessToken,
            deviceID: deviceID
        )
        return try decode(AccountProfile.self, from: data)
    }

    public func signOut(accessToken: String, deviceID: String) async throws {
        _ = try await send(
            url: authURL("user/signout"),
            method: "POST",
            body: Data("{}".utf8),
            accessToken: accessToken,
            deviceID: deviceID
        )
    }

    public func callCloudFunction(name: String, body: Data, accessToken: String, deviceID: String) async throws -> Data {
        let url = try gateway().appending(path: "v1/functions/\(name)")
        return try await send(
            url: url,
            method: "POST",
            body: body,
            accessToken: accessToken,
            deviceID: deviceID,
            requestID: UUID().uuidString
        )
    }

    private func gateway() throws -> URL {
        guard let url = configuration.authGateway else {
            throw IdentityError.server("Account gateway unavailable")
        }
        return url
    }

    private func authURL(_ path: String) throws -> URL {
        try gateway().appending(path: "auth/v1/\(path)")
    }

    private func send(
        url: URL,
        method: String,
        body: Data? = nil,
        accessToken: String? = nil,
        deviceID: String? = nil,
        origin: String? = nil,
        requestID: String? = nil
    ) async throws -> Data {
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
        if let body {
            request.httpBody = body
            request.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        }
        if let accessToken {
            request.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization")
        }
        if let deviceID {
            request.setValue(deviceID, forHTTPHeaderField: "x-device-id")
        }
        if let origin {
            request.setValue(origin, forHTTPHeaderField: "Origin")
        }
        if let requestID {
            request.setValue(requestID, forHTTPHeaderField: "X-Request-Id")
        }

        let data: Data
        let response: HTTPURLResponse
        do {
            (data, response) = try await sendRequest(request)
        }
        catch is CancellationError {
            throw CancellationError()
        }
        catch let urlError as URLError where urlError.code == .cancelled {
            throw CancellationError()
        }
        catch let identityError as IdentityError {
            throw identityError
        }
        catch {
            throw IdentityError.network(error.localizedDescription)
        }

        guard (200 ..< 300).contains(response.statusCode) else {
            throw mapHTTPError(statusCode: response.statusCode, data: data)
        }
        return data
    }

    private func mapHTTPError(statusCode: Int, data: Data) -> IdentityError {
        struct ErrorPayload: Decodable {
            let error: String?
            let reason: String?
            let message: String?
            let code: String?
        }

        let payload = try? JSONDecoder().decode(ErrorPayload.self, from: data)
        let code = payload?.reason ?? payload?.error ?? payload?.code
        switch code {
        case "invalid_grant", "invalid_token", "unauthenticated", "access_token_expired", "refresh_expired", "refresh_reused":
            return .sessionExpired
        case "account_banned", "account_deletion_pending", "account_deletion_finalizing", "invalid_status", "user_disabled":
            return .assertionInvalid("Account blocked or unavailable")
        case "access_denied":
            return .cancelled
        default:
            if statusCode == 401 {
                return .sessionExpired
            }
            if statusCode == 429 {
                return .server("Too many requests. Try again shortly.")
            }
            return .server(payload?.message ?? code ?? "HTTP \(statusCode)")
        }
    }

    private func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        do {
            return try JSONDecoder().decode(type, from: data)
        }
        catch {
            throw IdentityError.server("Invalid server JSON response")
        }
    }
}
