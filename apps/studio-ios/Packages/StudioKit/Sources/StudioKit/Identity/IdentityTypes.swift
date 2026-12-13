import CryptoKit
import Foundation

/// Endpoints and registered client metadata for YunleFun SSO + CloudBase + Managed AI.
public struct SSOConfiguration: Equatable, Sendable {
    public let issuer: URL
    public let redirectURL: URL
    public let exchangeURL: URL
    public let clientID: String
    public let appID: String
    public let scope: String
    public let authGateway: URL
    public let aiBaseURL: URL
    public let aiApplicationID: String

    public init(
        issuer: URL,
        redirectURL: URL,
        exchangeURL: URL,
        clientID: String,
        appID: String,
        scope: String = "identity:bootstrap",
        authGateway: URL,
        aiBaseURL: URL = URL(string: "https://ai.yunle.fun")!,
        aiApplicationID: String = "advjs-studio-web"
    ) throws {
        guard [issuer, redirectURL, exchangeURL, authGateway].allSatisfy(Self.isSecureHTTPS),
              Self.isValidServiceURL(aiBaseURL),
              issuer.query == nil, issuer.path.isEmpty || issuer.path == "/",
              authGateway.query == nil, authGateway.path.isEmpty || authGateway.path == "/",
              redirectURL.port == nil, redirectURL.query == nil, !redirectURL.path.isEmpty,
              exchangeURL.query == nil,
              !clientID.isEmpty,
              !appID.isEmpty,
              !scope.isEmpty,
              !aiApplicationID.isEmpty
        else {
            throw IdentityError.server("Invalid SSO configuration")
        }
        self.issuer = issuer
        self.redirectURL = redirectURL
        self.exchangeURL = exchangeURL
        self.clientID = clientID
        self.appID = appID
        self.scope = scope
        self.authGateway = authGateway
        self.aiBaseURL = aiBaseURL
        self.aiApplicationID = aiApplicationID
    }

    public static func studioProduction() -> SSOConfiguration {
        try! SSOConfiguration(
            issuer: URL(string: "https://www.yunle.fun")!,
            redirectURL: URL(string: "https://studio.advjs.org/auth/callback")!,
            exchangeURL: URL(string: "https://api.yunle.fun/sso-ticket")!,
            clientID: "advjs-studio-ios",
            appID: "advjs-studio",
            scope: "identity:bootstrap",
            authGateway: URL(string: "https://yunlefun-8g7ybcxc7345c490.api.tcloudbasegateway.com")!,
            aiBaseURL: URL(string: "https://ai.yunle.fun")!,
            aiApplicationID: "advjs-studio-web"
        )
    }

    var issuerString: String { Self.origin(issuer) }
    var origin: String { Self.origin(redirectURL) }
    var storageNamespace: String {
        let material = "\(issuerString)|\(clientID)|\(redirectURL.absoluteString)|\(authGateway.absoluteString)"
        return SHA256.hash(data: Data(material.utf8))
            .map { String(format: "%02x", $0) }
            .joined()
    }

    static func origin(_ url: URL) -> String {
        "https://\(url.host ?? "")" + (url.port.map { ":\($0)" } ?? "")
    }

    private static func isSecureHTTPS(_ url: URL) -> Bool {
        url.scheme == "https"
            && url.host?.isEmpty == false
            && url.host?.hasSuffix(".") == false
            && url.user == nil
            && url.password == nil
            && url.fragment == nil
    }

    private static func isValidServiceURL(_ url: URL) -> Bool {
        guard let host = url.host, !host.isEmpty else { return false }
        if url.scheme == "https" { return url.user == nil && url.password == nil }
        if url.scheme == "http", host == "localhost" || host == "127.0.0.1" || host.hasSuffix(".localhost") {
            return true
        }
        return false
    }
}

/// Authenticated user profile returned by CloudBase `/auth/v1/user/me`.
public struct AccountProfile: Codable, Equatable, Sendable, Identifiable {
    public let uid: String
    public let displayName: String
    public let phoneNumber: String?
    public let avatarURL: URL?
    public let accountStatus: String
    public let isAnonymous: Bool?

    public var id: String { uid }

    public init(
        uid: String,
        displayName: String,
        phoneNumber: String? = nil,
        avatarURL: URL? = nil,
        accountStatus: String = "active",
        isAnonymous: Bool? = false
    ) {
        self.uid = uid
        self.displayName = displayName
        self.phoneNumber = phoneNumber
        self.avatarURL = avatarURL
        self.accountStatus = accountStatus
        self.isAnonymous = isAnonymous
    }

    enum CodingKeys: String, CodingKey {
        case uid
        case sub
        case displayName
        case name
        case username
        case phoneNumber = "phone_number"
        case avatarURL
        case picture
        case accountStatus
        case status
        case isAnonymous = "is_anonymous"
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let uid = try container.decodeIfPresent(String.self, forKey: .uid)
            ?? container.decodeIfPresent(String.self, forKey: .sub)
            ?? ""
        let rawDisplayName = try container.decodeIfPresent(String.self, forKey: .displayName)
        let rawName = try container.decodeIfPresent(String.self, forKey: .name)
        let rawUsername = try container.decodeIfPresent(String.self, forKey: .username)
        let displayName = [rawDisplayName, rawName, rawUsername]
            .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .first(where: { !$0.isEmpty }) ?? "YunleFun Creator"
        let phoneNumber = try container.decodeIfPresent(String.self, forKey: .phoneNumber)
        let pictureString = try container.decodeIfPresent(String.self, forKey: .picture)
        let avatarURL = try container.decodeIfPresent(URL.self, forKey: .avatarURL)
            ?? pictureString.flatMap(URL.init(string:))
        let accountStatus = try container.decodeIfPresent(String.self, forKey: .accountStatus)
            ?? container.decodeIfPresent(String.self, forKey: .status)
            ?? "active"
        let isAnonymous = try container.decodeIfPresent(Bool.self, forKey: .isAnonymous)

        self.uid = uid
        self.displayName = displayName
        self.phoneNumber = phoneNumber
        self.avatarURL = avatarURL
        self.accountStatus = accountStatus
        self.isAnonymous = isAnonymous
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(uid, forKey: .uid)
        try container.encode(displayName, forKey: .displayName)
        try container.encodeIfPresent(phoneNumber, forKey: .phoneNumber)
        try container.encodeIfPresent(avatarURL, forKey: .avatarURL)
        try container.encode(accountStatus, forKey: .accountStatus)
        try container.encodeIfPresent(isAnonymous, forKey: .isAnonymous)
    }

    func validate(subject: String) throws {
        guard !uid.isEmpty, uid == subject, isAnonymous != true else {
            throw IdentityError.assertionInvalid("Subject mismatch or anonymous session")
        }
        let normalized = accountStatus.lowercased()
        guard ["active", "default"].contains(normalized) else {
            throw IdentityError.assertionInvalid("Account is not active (\(accountStatus))")
        }
    }
}

/// Persisted Keychain session. Custom string representations redact credentials.
public struct IdentitySession: Codable, Equatable, Sendable, CustomStringConvertible, CustomDebugStringConvertible {
    public let accessToken: String
    public let refreshToken: String
    public let expiresAt: Date
    public let subject: String
    public var profile: AccountProfile

    public var description: String {
        "IdentitySession(subject: \(subject), expiresAt: \(expiresAt.timeIntervalSince1970), tokens: <redacted>)"
    }

    public var debugDescription: String { description }

    public init(accessToken: String, refreshToken: String, expiresAt: Date, subject: String, profile: AccountProfile) {
        self.accessToken = accessToken
        self.refreshToken = refreshToken
        self.expiresAt = expiresAt
        self.subject = subject
        self.profile = profile
    }
}

public enum AccountState: Equatable, Sendable {
    case signedOut
    case signingIn
    case signedIn(AccountProfile)
    case expired(String?)
}

public enum IdentityError: LocalizedError, Equatable, Sendable {
    case cancelled
    case invalidCallback
    case nonceMismatch
    case issuerMismatch
    case assertionInvalid(String)
    case unauthorized
    case sessionExpired
    case keychain(OSStatus)
    case network(String)
    case server(String)

    public var errorDescription: String? {
        switch self {
        case .cancelled:
            String(localized: "Sign-in was cancelled.")
        case .invalidCallback:
            String(localized: "The sign-in callback was invalid or expired.")
        case .nonceMismatch:
            String(localized: "Sign-in verification failed because the security nonce did not match.")
        case .issuerMismatch:
            String(localized: "Sign-in verification failed because the issuer did not match.")
        case .assertionInvalid:
            String(localized: "Your account identity could not be verified.")
        case .unauthorized:
            String(localized: "Sign in with your YunleFun account to continue.")
        case .sessionExpired:
            String(localized: "Your session expired. Please sign in again.")
        case .keychain:
            String(localized: "Secure Keychain storage is currently unavailable.")
        case .network(let detail):
            detail
        case .server(let detail):
            detail
        }
    }
}
