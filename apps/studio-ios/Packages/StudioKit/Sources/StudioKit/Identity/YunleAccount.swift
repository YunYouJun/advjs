import Foundation
import os

private let authLog = Logger(subsystem: "org.advjs.studio", category: "auth")

/// Thread-safe account coordinator backed by Keychain + YunleFun SSO + CloudBase Auth Gateway.
public actor YunleAccount {
    public nonisolated let configuration: SSOConfiguration
    private let api: any IdentityNetworking
    private let vault: any SessionVault
    private let now: @Sendable () -> Date

    private var cachedSession: IdentitySession?
    private var deviceID: String?
    private var activeTransaction: SSOTransaction?
    private var refreshTask: Task<IdentitySession, Error>?

    public init(
        configuration: SSOConfiguration = .studioProduction(),
        api: (any IdentityNetworking)? = nil,
        vault: (any SessionVault)? = nil,
        now: @escaping @Sendable () -> Date = { .now }
    ) {
        self.configuration = configuration
        self.api = api ?? CloudbaseIdentityAPI(configuration: configuration)
        self.vault = vault ?? KeychainVault(configuration: configuration)
        self.now = now
    }

    /// Loads any saved session from Keychain without hitting the network.
    public func restoreSession() throws -> AccountState {
        if let cachedSession {
            return .signedIn(cachedSession.profile)
        }
        guard let loaded = try vault.loadSession() else {
            return .signedOut
        }
        cachedSession = loaded
        return .signedIn(loaded.profile)
    }

    public func currentProfile() throws -> AccountProfile? {
        if let cachedSession {
            return cachedSession.profile
        }
        if case .signedIn(let profile) = try restoreSession() {
            return profile
        }
        return nil
    }

    public func beginSignIn() throws -> SSOTransaction {
        _ = try ensureDeviceID()
        let transaction = try SSOTransaction(configuration: configuration, now: now())
        activeTransaction = transaction
        authLog.info("sso.begin")
        return transaction
    }

    public func cancelSignIn() {
        activeTransaction = nil
    }

    /// Consumes callback, exchanges code, verifies Ed25519 assertion BEFORE custom sign-in/Keychain write,
    /// signs into CloudBase Auth Gateway, fetches profile, and persists session.
    public func completeSignIn(callbackURL: URL, transaction: SSOTransaction? = nil) async throws -> AccountProfile {
        let tx = transaction ?? activeTransaction
        guard let tx else {
            authLog.error("sso.failed reason=missing_transaction")
            throw IdentityError.invalidCallback
        }
        activeTransaction = nil

        do {
            let authorization = try tx.consume(callbackURL, now: now())
            let exchange = try await api.exchangeCode(
                code: authorization.code,
                nonce: authorization.nonce,
                codeVerifier: authorization.codeVerifier
            )
            authLog.info("sso.exchange.ok")

            // Verify the Ed25519 identity assertion against JWKS BEFORE calling signInCustom or writing Keychain.
            let jwks = try await api.fetchJWKS()
            let claims = try IdentityAssertion.verify(
                exchange.identityAssertion,
                keys: jwks,
                configuration: configuration,
                nonce: authorization.nonce,
                now: now()
            )
            authLog.info("sso.jwks.verified")

            let devID = try ensureDeviceID()
            let tokens = try await api.signInCustom(ticket: exchange.ticket, deviceID: devID)
            guard tokens.subject == claims.subject else {
                try? await api.signOut(accessToken: tokens.accessToken, deviceID: devID)
                throw IdentityError.assertionInvalid("CloudBase subject mismatch")
            }
            authLog.info("sso.signin_custom.ok")

            let profile: AccountProfile
            do {
                let fetched = try await api.fetchProfile(accessToken: tokens.accessToken, deviceID: devID)
                try fetched.validate(subject: claims.subject)
                profile = fetched
            }
            catch {
                try? await api.signOut(accessToken: tokens.accessToken, deviceID: devID)
                throw error
            }
            authLog.info("sso.profile.ok")

            let session = IdentitySession(
                accessToken: tokens.accessToken,
                refreshToken: tokens.refreshToken,
                expiresAt: now().addingTimeInterval(TimeInterval(tokens.expiresIn)),
                subject: claims.subject,
                profile: profile
            )
            try vault.saveSession(session)
            let previousToken = cachedSession?.accessToken
            cachedSession = session
            refreshTask = nil
            authLog.info("sso.session.saved")

            if let previousToken, previousToken != session.accessToken {
                try? await api.signOut(accessToken: previousToken, deviceID: devID)
            }
            return profile
        }
        catch {
            authLog.error("sso.failed stage=complete error=\(Self.redactedErrorTag(error), privacy: .public)")
            throw error
        }
    }

    /// Returns a valid Bearer token, proactively refreshing within 90 seconds of expiration.
    public func validAccessToken(forceRefresh: Bool = false) async throws -> String {
        if cachedSession == nil {
            cachedSession = try vault.loadSession()
        }
        guard let session = cachedSession else {
            throw IdentityError.unauthorized
        }

        if !forceRefresh, session.expiresAt.timeIntervalSince(now()) > 90 {
            return session.accessToken
        }

        let refreshed = try await refreshSession(using: session)
        return refreshed.accessToken
    }

    @discardableResult
    public func refreshProfile() async throws -> AccountProfile {
        let token = try await validAccessToken()
        let devID = try ensureDeviceID()
        guard var session = cachedSession else {
            throw IdentityError.unauthorized
        }
        do {
            let profile = try await api.fetchProfile(accessToken: token, deviceID: devID)
            try profile.validate(subject: session.subject)
            session.profile = profile
            try vault.saveSession(session)
            cachedSession = session
            return profile
        }
        catch {
            if Self.shouldInvalidateSession(error) {
                try? clearLocalSession()
            }
            throw error
        }
    }

    /// Clears local Keychain state first, then best-effort revokes server session.
    @discardableResult
    public func signOut() async throws -> Bool {
        let existing = cachedSession ?? (try? vault.loadSession())
        let devID = try? ensureDeviceID()
        try clearLocalSession()
        guard let existing, let devID else {
            authLog.info("sso.signout.done remote=skipped")
            return true
        }
        do {
            try await api.signOut(accessToken: existing.accessToken, deviceID: devID)
            authLog.info("sso.signout.done remote=ok")
            return true
        }
        catch {
            authLog.info("sso.signout.done remote=failed")
            return false
        }
    }

    /// Calls a CloudBase HTTP function with Bearer auth and retries once after a forced token refresh on expiry.
    public func callCloudFunction(name: String, body: Data) async throws -> Data {
        let devID = try ensureDeviceID()
        let token = try await validAccessToken()
        do {
            return try await api.callCloudFunction(name: name, body: body, accessToken: token, deviceID: devID)
        }
        catch IdentityError.sessionExpired {
            let refreshed = try await validAccessToken(forceRefresh: true)
            return try await api.callCloudFunction(name: name, body: body, accessToken: refreshed, deviceID: devID)
        }
    }

    // MARK: - Private

    private func refreshSession(using current: IdentitySession) async throws -> IdentitySession {
        if let existingTask = refreshTask {
            return try await existingTask.value
        }

        let devID = try ensureDeviceID()
        let currentNow = now()
        let api = self.api
        let task = Task<IdentitySession, Error> {
            let tokens = try await api.refreshToken(current.refreshToken, deviceID: devID)
            guard tokens.subject == current.subject else {
                throw IdentityError.assertionInvalid("Refreshed token subject mismatch")
            }
            return IdentitySession(
                accessToken: tokens.accessToken,
                refreshToken: tokens.refreshToken,
                expiresAt: currentNow.addingTimeInterval(TimeInterval(tokens.expiresIn)),
                subject: current.subject,
                profile: current.profile
            )
        }
        refreshTask = task
        defer { refreshTask = nil }

        do {
            let updated = try await task.value
            try vault.saveSession(updated)
            cachedSession = updated
            return updated
        }
        catch {
            if Self.shouldInvalidateSession(error) {
                try? clearLocalSession()
            }
            throw error
        }
    }

    private func ensureDeviceID() throws -> String {
        if let deviceID {
            return deviceID
        }
        let loaded = try vault.loadOrCreateDeviceID()
        deviceID = loaded
        return loaded
    }

    private func clearLocalSession() throws {
        try vault.clearSession()
        cachedSession = nil
        activeTransaction = nil
        refreshTask = nil
    }

    private static func shouldInvalidateSession(_ error: Error) -> Bool {
        guard let identityError = error as? IdentityError else { return false }
        switch identityError {
        case .sessionExpired, .assertionInvalid:
            return true
        default:
            return false
        }
    }

    private static func redactedErrorTag(_ error: Error) -> String {
        guard let identityError = error as? IdentityError else {
            return String(describing: type(of: error))
        }
        switch identityError {
        case .cancelled: return "cancelled"
        case .invalidCallback: return "invalidCallback"
        case .nonceMismatch: return "nonceMismatch"
        case .issuerMismatch: return "issuerMismatch"
        case .assertionInvalid: return "assertionInvalid"
        case .unauthorized: return "unauthorized"
        case .sessionExpired: return "sessionExpired"
        case .keychain(let status): return "keychain(\(status))"
        case .network: return "network"
        case .server: return "server"
        }
    }
}
