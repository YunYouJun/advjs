import CryptoKit
import Foundation
@testable import StudioKit
import Testing

private func makeJWTHelper(
    signingKey: Curve25519.Signing.PrivateKey,
    kid: String = "key-2026",
    issuer: String = "https://www.yunle.fun",
    audience: String = "advjs-studio-ios",
    appID: String = "advjs-studio",
    subject: String = "uid_12345",
    nonce: String,
    scope: [String] = ["identity:bootstrap"],
    phoneVerified: Bool = true,
    accountStatus: String = "active",
    iatOffset: TimeInterval = -5,
    expOffset: TimeInterval = 120,
    now: Date = .now
) throws -> (jwt: String, keySet: IdentityAssertion.KeySet) {
    let headerObj: [String: Any] = ["alg": "EdDSA", "typ": "ylf-identity+jwt", "kid": kid]
    let iat = Int(now.addingTimeInterval(iatOffset).timeIntervalSince1970)
    let exp = Int(now.addingTimeInterval(expOffset).timeIntervalSince1970)
    let claimsObj: [String: Any] = [
        "iss": issuer,
        "sub": subject,
        "aud": audience,
        "app_id": appID,
        "scope": scope,
        "nonce": nonce,
        "iat": iat,
        "nbf": iat,
        "exp": exp,
        "jti": UUID().uuidString,
        "phone_number_verified": phoneVerified,
        "account_status": accountStatus,
    ]
    let headerB64 = try JSONSerialization.data(withJSONObject: headerObj).base64URLString
    let claimsB64 = try JSONSerialization.data(withJSONObject: claimsObj).base64URLString
    let signingInput = Data("\(headerB64).\(claimsB64)".utf8)
    let sig = try signingKey.signature(for: signingInput).base64URLString

    let keySet = IdentityAssertion.KeySet(keys: [
        IdentityAssertion.Key(
            kid: kid,
            kty: "OKP",
            crv: "Ed25519",
            x: signingKey.publicKey.rawRepresentation.base64URLString,
            alg: "EdDSA",
            use: "sig"
        ),
    ])
    return ("\(headerB64).\(claimsB64).\(sig)", keySet)
}

private final class MockIdentityNetworking: IdentityNetworking, @unchecked Sendable {
    let keySet: IdentityAssertion.KeySet
    var assertionToken: String
    var ticket: String = "ticket_valid_01"
    var profile: AccountProfile
    var nextRefreshToken = "refresh_rotated_02"
    var nextAccessToken = "access_rotated_02"
    var refreshError: Error?
    private(set) var signInCustomCalls = 0
    private(set) var signOutCalls = 0

    init(keySet: IdentityAssertion.KeySet, assertionToken: String, profile: AccountProfile) {
        self.keySet = keySet
        self.assertionToken = assertionToken
        self.profile = profile
    }

    func fetchJWKS() async throws -> IdentityAssertion.KeySet {
        keySet
    }

    func exchangeCode(code: String, nonce: String, codeVerifier: String) async throws -> SSOExchangeResult {
        SSOExchangeResult(ok: true, ticket: ticket, identityAssertion: assertionToken)
    }

    func signInCustom(ticket: String, deviceID: String) async throws -> CloudbaseTokenResult {
        signInCustomCalls += 1
        return CloudbaseTokenResult(
            accessToken: "access_secret_token_01",
            refreshToken: "refresh_secret_token_01",
            expiresIn: 300,
            subject: profile.uid
        )
    }

    func refreshToken(_ refreshToken: String, deviceID: String) async throws -> CloudbaseTokenResult {
        if let refreshError {
            throw refreshError
        }
        return CloudbaseTokenResult(
            accessToken: nextAccessToken,
            refreshToken: nextRefreshToken,
            expiresIn: 300,
            subject: profile.uid
        )
    }

    func fetchProfile(accessToken: String, deviceID: String) async throws -> AccountProfile {
        profile
    }

    func signOut(accessToken: String, deviceID: String) async throws {
        signOutCalls += 1
    }

    func callCloudFunction(name: String, body: Data, accessToken: String, deviceID: String) async throws -> Data {
        Data("{\"ok\":true}".utf8)
    }
}

@Suite("Identity & SSO")
struct IdentityTests {
    @Test("PKCE transaction generates S256 challenge and validates #ylf_sso callback")
    func pkceAndCallbackParsing() throws {
        let config = SSOConfiguration.studioProduction()
        let tx = try SSOTransaction(configuration: config)
        let components = URLComponents(url: tx.authorizationURL, resolvingAgainstBaseURL: false)!
        let query = Dictionary(uniqueKeysWithValues: (components.queryItems ?? []).map { ($0.name, $0.value ?? "") })
        #expect(query["client_id"] == "advjs-studio-ios")
        #expect(query["redirect_uri"] == "https://studio.advjs.org/auth/callback")
        #expect(query["code_challenge_method"] == "S256")
        #expect(query["code_challenge"] == SSOTransaction.challenge(tx.codeVerifier))
        #expect(query["nonce"] == tx.nonce)

        let code = String(repeating: "A", count: 43)
        let validPayload = try JSONSerialization.data(withJSONObject: [
            "ok": true,
            "code": code,
            "nonce": tx.nonce,
            "iss": "https://www.yunle.fun",
        ]).base64URLString
        let callbackURL = URL(string: "https://studio.advjs.org/auth/callback#ylf_sso=\(validPayload)")!
        let auth = try tx.consume(callbackURL)
        #expect(auth.code == code)
        #expect(auth.nonce == tx.nonce)

        // Wrong nonce rejects
        let badNoncePayload = try JSONSerialization.data(withJSONObject: [
            "ok": true,
            "code": code,
            "nonce": "wrong-nonce",
            "iss": "https://www.yunle.fun",
        ]).base64URLString
        let badNonceURL = URL(string: "https://studio.advjs.org/auth/callback#ylf_sso=\(badNoncePayload)")!
        #expect(throws: IdentityError.nonceMismatch) {
            _ = try tx.consume(badNonceURL)
        }

        // Wrong issuer rejects
        let badIssuerPayload = try JSONSerialization.data(withJSONObject: [
            "ok": true,
            "code": code,
            "nonce": tx.nonce,
            "iss": "https://evil.example",
        ]).base64URLString
        let badIssuerURL = URL(string: "https://studio.advjs.org/auth/callback#ylf_sso=\(badIssuerPayload)")!
        #expect(throws: IdentityError.issuerMismatch) {
            _ = try tx.consume(badIssuerURL)
        }
    }

    @Test("Ed25519 IdentityAssertion verification checks signature, audience, app_id, nonce, and expiry")
    func assertionVerification() throws {
        let config = SSOConfiguration.studioProduction()
        let key = Curve25519.Signing.PrivateKey()
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let (jwt, jwks) = try makeJWTHelper(signingKey: key, nonce: "nonce_abc_123456789012345678901234", now: now)

        let claims = try IdentityAssertion.verify(jwt, keys: jwks, configuration: config, nonce: "nonce_abc_123456789012345678901234", now: now)
        #expect(claims.subject == "uid_12345")
        #expect(claims.appID == "advjs-studio")

        // Tampered payload
        let parts = jwt.split(separator: ".").map(String.init)
        let tamperedClaims = try JSONSerialization.data(withJSONObject: [
            "iss": "https://www.yunle.fun",
            "sub": "uid_attacker",
            "aud": "advjs-studio-ios",
            "app_id": "advjs-studio",
            "scope": ["identity:bootstrap"],
            "nonce": "nonce_abc_123456789012345678901234",
            "iat": Int(now.timeIntervalSince1970),
            "nbf": Int(now.timeIntervalSince1970),
            "exp": Int(now.timeIntervalSince1970) + 120,
            "jti": "jti_2",
            "phone_number_verified": true,
            "account_status": "active",
        ]).base64URLString
        let tamperedJWT = "\(parts[0]).\(tamperedClaims).\(parts[2])"
        #expect(throws: IdentityError.self) {
            _ = try IdentityAssertion.verify(tamperedJWT, keys: jwks, configuration: config, nonce: "nonce_abc_123456789012345678901234", now: now)
        }

        // Wrong audience
        let (wrongAudJWT, _) = try makeJWTHelper(signingKey: key, audience: "other-client", nonce: "nonce_abc_123456789012345678901234", now: now)
        #expect(throws: IdentityError.self) {
            _ = try IdentityAssertion.verify(wrongAudJWT, keys: jwks, configuration: config, nonce: "nonce_abc_123456789012345678901234", now: now)
        }

        // Expired assertion
        let (expiredJWT, _) = try makeJWTHelper(signingKey: key, nonce: "nonce_abc_123456789012345678901234", iatOffset: -200, expOffset: -100, now: now)
        #expect(throws: IdentityError.self) {
            _ = try IdentityAssertion.verify(expiredJWT, keys: jwks, configuration: config, nonce: "nonce_abc_123456789012345678901234", now: now)
        }
    }

    @Test("Failed assertion never calls signInCustom or writes Keychain; valid login saves, rotates, and redacts descriptions")
    func accountLifecycleAndRedaction() async throws {
        let config = SSOConfiguration.studioProduction()
        let key = Curve25519.Signing.PrivateKey()
        let now = Date(timeIntervalSince1970: 1_800_000_000)

        let vault = InMemorySessionVault()
        let (_, emptyJWKS) = try makeJWTHelper(signingKey: key, nonce: "placeholder_nonce_1234567890123456", now: now)
        let profile = AccountProfile(uid: "uid_12345", displayName: "YunYou", accountStatus: "active")
        let api = MockIdentityNetworking(keySet: emptyJWKS, assertionToken: "bad.jwt.sig", profile: profile)
        let account = YunleAccount(configuration: config, api: api, vault: vault, now: { now })

        // 1. Bad assertion blocks before signInCustom or Keychain write
        let badTx = try await account.beginSignIn()
        let code = String(repeating: "B", count: 43)
        let badCbPayload = try JSONSerialization.data(withJSONObject: [
            "ok": true,
            "code": code,
            "nonce": badTx.nonce,
            "iss": "https://www.yunle.fun",
        ]).base64URLString
        let badCallback = URL(string: "https://studio.advjs.org/auth/callback#ylf_sso=\(badCbPayload)")!
        await #expect(throws: IdentityError.self) {
            _ = try await account.completeSignIn(callbackURL: badCallback, transaction: badTx)
        }
        #expect(api.signInCustomCalls == 0)
        #expect(try vault.loadSession() == nil)

        // 2. Valid assertion writes session, and descriptions redact secrets
        let goodTx = try await account.beginSignIn()
        let (validJWT, validJWKS) = try makeJWTHelper(signingKey: key, nonce: goodTx.nonce, now: now)
        let validAPI = MockIdentityNetworking(keySet: validJWKS, assertionToken: validJWT, profile: profile)
        let clock = LockedClock(now)
        let goodAccount = YunleAccount(configuration: config, api: validAPI, vault: vault, now: { clock.date })
        let goodCbPayload = try JSONSerialization.data(withJSONObject: [
            "ok": true,
            "code": code,
            "nonce": goodTx.nonce,
            "iss": "https://www.yunle.fun",
        ]).base64URLString
        let goodCallback = URL(string: "https://studio.advjs.org/auth/callback#ylf_sso=\(goodCbPayload)")!
        let signedProfile = try await goodAccount.completeSignIn(callbackURL: goodCallback, transaction: goodTx)
        #expect(signedProfile.uid == "uid_12345")

        let stored = try vault.loadSession()
        #expect(stored != nil)
        #expect(!stored!.description.contains("access_secret_token_01"))
        #expect(!stored!.description.contains("refresh_secret_token_01"))
        #expect(!stored!.debugDescription.contains("access_secret_token_01"))

        // 3. Token rotation near expiry persists new tokens
        clock.date = now.addingTimeInterval(250) // within 90s of 300s expiry
        let refreshedAccess = try await goodAccount.validAccessToken()
        #expect(refreshedAccess == "access_rotated_02")
        #expect(try vault.loadSession()?.refreshToken == "refresh_rotated_02")

        // 4. Expired refresh invalidates session cleanly
        validAPI.refreshError = IdentityError.sessionExpired
        await #expect(throws: IdentityError.sessionExpired) {
            _ = try await goodAccount.validAccessToken(forceRefresh: true)
        }
        #expect(try vault.loadSession() == nil)
    }
}

private final class LockedClock: @unchecked Sendable {
    private let lock = NSLock()
    private var value: Date

    init(_ initial: Date) {
        self.value = initial
    }

    var date: Date {
        get { lock.withLock { value } }
        set { lock.withLock { value = newValue } }
    }
}
