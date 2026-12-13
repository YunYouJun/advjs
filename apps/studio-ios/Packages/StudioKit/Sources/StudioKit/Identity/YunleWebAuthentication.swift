#if canImport(UIKit)
import AuthenticationServices
import UIKit

/// System-browser authentication session bound to `https://studio.advjs.org/auth/callback`.
@MainActor
public final class YunleWebAuthentication: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?
    private var continuation: CheckedContinuation<URL, Error>?
    private var anchorWindow: UIWindow?
    private var attemptID: UUID?

    public override init() {
        super.init()
    }

    public func authenticate(_ transaction: SSOTransaction, anchor: UIWindow? = nil) async throws -> URL {
        let redirectURL = transaction.configuration.redirectURL
        guard let host = redirectURL.host, redirectURL.scheme == "https" else {
            throw IdentityError.server("Redirect URL must use HTTPS")
        }
        guard session == nil else {
            throw IdentityError.server("Another sign-in flow is already active")
        }

        let resolvedAnchor = anchor ?? Self.activeKeyWindow()
        guard let resolvedAnchor else {
            throw IdentityError.server("No active window available for sign-in")
        }

        let currentAttempt = UUID()
        return try await withTaskCancellationHandler {
            try Task.checkCancellation()
            return try await withCheckedThrowingContinuation { continuation in
                self.anchorWindow = resolvedAnchor
                self.attemptID = currentAttempt
                self.continuation = continuation

                let authSession = ASWebAuthenticationSession(
                    url: transaction.authorizationURL,
                    callback: .https(host: host, path: redirectURL.path)
                ) { [weak self] callbackURL, error in
                    Task { @MainActor in
                        guard let self, self.attemptID == currentAttempt else { return }
                        if let callbackURL {
                            self.finish(.success(callbackURL))
                        }
                        else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
                            // iOS also uses ASWebAuthenticationSessionError Code=1 (canceledLogin) when
                            // Associated Domains / AASA verification fails, attaching NSLocalizedFailureReason.
                            let nsError = error as NSError?
                            if let reason = nsError?.localizedFailureReason, !reason.isEmpty {
                                self.finish(.failure(IdentityError.server(reason)))
                            }
                            else {
                                self.finish(.failure(IdentityError.cancelled))
                            }
                        }
                        else {
                            self.finish(.failure(IdentityError.network(error?.localizedDescription ?? "Sign-in failed")))
                        }
                    }
                }
                authSession.presentationContextProvider = self
                // Share Safari SSO session cookies; app API calls use ephemeral cookie-free sessions.
                authSession.prefersEphemeralWebBrowserSession = false
                self.session = authSession
                if !authSession.start() {
                    self.finish(.failure(IdentityError.server("Could not launch web sign-in session")))
                }
            }
        } onCancel: {
            Task { @MainActor [weak self] in
                guard let self, self.attemptID == currentAttempt else { return }
                self.cancel()
            }
        }
    }

    public func cancel() {
        let currentSession = session
        finish(.failure(IdentityError.cancelled))
        currentSession?.cancel()
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        anchorWindow ?? Self.activeKeyWindow() ?? ASPresentationAnchor()
    }

    private func finish(_ result: Result<URL, Error>) {
        let waiting = continuation
        continuation = nil
        session = nil
        anchorWindow = nil
        attemptID = nil
        waiting?.resume(with: result)
    }

    private static func activeKeyWindow() -> UIWindow? {
        let scenes = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
        return scenes
            .filter { $0.activationState == .foregroundActive }
            .flatMap(\.windows)
            .first(where: \.isKeyWindow)
            ?? scenes.flatMap(\.windows).first(where: \.isKeyWindow)
            ?? scenes
            .filter { $0.activationState == .foregroundActive || $0.activationState == .foregroundInactive }
            .flatMap(\.windows)
            .first
    }
}
#endif
