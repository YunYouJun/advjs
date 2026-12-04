import CryptoKit
import CoreFoundation
import Foundation
import Security

/// One PKCE + nonce transaction for browser-based YunleFun SSO.
public struct SSOTransaction: Sendable, CustomStringConvertible, CustomDebugStringConvertible {
    public let id: UUID
    public let configuration: SSOConfiguration
    public let authorizationURL: URL
    public let codeVerifier: String
    public let codeChallenge: String
    public let nonce: String
    public let createdAt: Date

    public var description: String { "SSOTransaction(id: \(id.uuidString), <redacted>)" }
    public var debugDescription: String { description }

    public init(
        configuration: SSOConfiguration,
        now: Date = .now,
        codeVerifier: String? = nil,
        nonce: String? = nil,
        id: UUID = UUID()
    ) throws {
        let verifier = try codeVerifier ?? Self.generateRandomBase64URL(byteCount: 32)
        let nonceValue = try nonce ?? Self.generateRandomBase64URL(byteCount: 32)
        guard Self.matches(verifier, "^[A-Za-z0-9._~-]{43,128}$"),
              Self.matches(nonceValue, "^[A-Za-z0-9_-]{32,128}$")
        else {
            throw IdentityError.server("Invalid PKCE or nonce material")
        }

        let challenge = Self.challenge(verifier)
        var components = URLComponents(url: configuration.issuer.appending(path: "auth/sso"), resolvingAgainstBaseURL: false)!
        components.queryItems = [
            URLQueryItem(name: "client_id", value: configuration.clientID),
            URLQueryItem(name: "redirect_uri", value: configuration.redirectURL.absoluteString),
            URLQueryItem(name: "response_type", value: "code"),
            URLQueryItem(name: "scope", value: configuration.scope),
            URLQueryItem(name: "nonce", value: nonceValue),
            URLQueryItem(name: "code_challenge", value: challenge),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
            URLQueryItem(name: "prompt", value: "select_account"),
        ]
        guard let url = components.url else {
            throw IdentityError.server("Could not build authorization URL")
        }

        self.id = id
        self.configuration = configuration
        self.authorizationURL = url
        self.codeVerifier = verifier
        self.codeChallenge = challenge
        self.nonce = nonceValue
        self.createdAt = now
    }

    public func isFresh(at now: Date = .now) -> Bool {
        now >= createdAt && now.timeIntervalSince(createdAt) < 600
    }

    public func consume(_ callbackURL: URL, now: Date = .now) throws -> SSOCallbackAuthorization {
        guard isFresh(at: now) else {
            throw IdentityError.invalidCallback
        }
        let payload = try SSOCallbackPayload.parse(from: callbackURL, transaction: self)
        return SSOCallbackAuthorization(
            configuration: configuration,
            code: payload.code,
            nonce: nonce,
            codeVerifier: codeVerifier
        )
    }

    public static func challenge(_ verifier: String) -> String {
        Data(SHA256.hash(data: Data(verifier.utf8))).base64URLString
    }

    static func matches(_ text: String, _ pattern: String) -> Bool {
        text.range(of: pattern, options: .regularExpression) != nil
    }

    private static func generateRandomBase64URL(byteCount: Int) throws -> String {
        var bytes = [UInt8](repeating: 0, count: byteCount)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
            throw IdentityError.server("Secure random generator failed")
        }
        return Data(bytes).base64URLString
    }
}

public struct SSOCallbackPayload: Equatable, Sendable {
    public let ok: Bool
    public let code: String
    public let nonce: String
    public let issuer: String
    public let reason: String?

    public static func parse(from callbackURL: URL, transaction: SSOTransaction) throws -> SSOCallbackPayload {
        guard var components = URLComponents(url: callbackURL, resolvingAgainstBaseURL: false),
              let fragment = components.percentEncodedFragment,
              fragment.utf8.count <= 8192,
              fragment.hasPrefix("ylf_sso="),
              !fragment.contains("&")
        else {
            throw IdentityError.invalidCallback
        }
        components.fragment = nil
        guard Self.normalizedPathURL(components.url) == Self.normalizedPathURL(transaction.configuration.redirectURL),
              let encoded = String(fragment.dropFirst("ylf_sso=".count)).removingPercentEncoding,
              let data = Data(base64URL: encoded),
              let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              Set(payload.keys).isSubset(of: ["ok", "code", "nonce", "iss", "reason"]),
              let ok = payload["ok"] as? Bool,
              CFGetTypeID(payload["ok"] as CFTypeRef) == CFBooleanGetTypeID()
        else {
            throw IdentityError.invalidCallback
        }

        let payloadIssuer = (payload["iss"] as? String).map(Self.normalizeOrigin)
        let expectedIssuer = Self.normalizeOrigin(transaction.configuration.issuerString)
        guard let payloadIssuer, payloadIssuer == expectedIssuer else {
            throw IdentityError.issuerMismatch
        }

        guard let payloadNonce = payload["nonce"] as? String, payloadNonce == transaction.nonce else {
            throw IdentityError.nonceMismatch
        }

        let reason = payload["reason"] as? String
        if !ok {
            if reason == "access_denied" {
                throw IdentityError.cancelled
            }
            throw IdentityError.server(reason ?? "SSO callback rejected")
        }

        guard let code = payload["code"] as? String,
              SSOTransaction.matches(code, "^[A-Za-z0-9_-]{43}$")
        else {
            throw IdentityError.invalidCallback
        }

        return SSOCallbackPayload(ok: ok, code: code, nonce: payloadNonce, issuer: payloadIssuer, reason: reason)
    }

    private static func normalizeOrigin(_ value: String) -> String {
        value.hasSuffix("/") ? String(value.dropLast()) : value
    }

    private static func normalizedPathURL(_ url: URL?) -> String? {
        guard let url else { return nil }
        var string = url.absoluteString
        while string.count > 1, string.hasSuffix("/") {
            string.removeLast()
        }
        return string
    }
}

public struct SSOCallbackAuthorization: Sendable, CustomStringConvertible, CustomDebugStringConvertible {
    public let configuration: SSOConfiguration
    public let code: String
    public let nonce: String
    public let codeVerifier: String

    public var description: String { "SSOCallbackAuthorization(<redacted>)" }
    public var debugDescription: String { description }
}

extension Data {
    var base64URLString: String {
        base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    init?(base64URL: String) {
        guard !base64URL.isEmpty, SSOTransaction.matches(base64URL, "^[A-Za-z0-9_-]+$") else {
            return nil
        }
        let standard = base64URL
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        let padded = standard + String(repeating: "=", count: (4 - standard.count % 4) % 4)
        self.init(base64Encoded: padded)
    }
}
