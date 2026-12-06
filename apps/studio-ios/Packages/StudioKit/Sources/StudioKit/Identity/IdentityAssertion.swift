import CryptoKit
import Foundation

/// Ed25519 JWKS verification for `ylf-identity+jwt` returned by `https://api.yunle.fun/sso-ticket`.
public enum IdentityAssertion {
    public struct KeySet: Codable, Equatable, Sendable {
        public let keys: [Key]

        public init(keys: [Key]) {
            self.keys = keys
        }
    }

    public struct Key: Codable, Equatable, Sendable {
        public let kid: String
        public let kty: String
        public let crv: String
        public let x: String
        public let alg: String?
        public let use: String?

        public init(kid: String, kty: String, crv: String, x: String, alg: String? = nil, use: String? = nil) {
            self.kid = kid
            self.kty = kty
            self.crv = crv
            self.x = x
            self.alg = alg
            self.use = use
        }
    }

    public struct VerifiedClaims: Equatable, Sendable {
        public let subject: String
        public let issuer: String
        public let audience: String
        public let appID: String
        public let scope: [String]
        public let nonce: String
        public let phoneNumberVerified: Bool
        public let accountStatus: String
        public let jti: String
    }

    private struct Header: Decodable {
        let alg: String
        let typ: String
        let kid: String
        let crit: [String]?
        let b64: Bool?
    }

    private struct Claims: Decodable {
        let iss: String
        let sub: String
        let aud: String
        let app_id: String
        let scope: [String]
        let nonce: String
        let iat: Int
        let nbf: Int
        let exp: Int
        let jti: String
        let phone_number_verified: Bool
        let account_status: String
    }

    public static func verify(
        _ token: String,
        keys: KeySet,
        configuration: SSOConfiguration,
        nonce: String,
        expectedSubject: String? = nil,
        now: Date = .now
    ) throws -> VerifiedClaims {
        let parts = token.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
        guard token.utf8.count <= 16384,
              parts.count == 3,
              let headerData = Data(base64URL: parts[0]),
              let claimsData = Data(base64URL: parts[1]),
              let signature = Data(base64URL: parts[2]),
              signature.count == 64,
              let header = try? JSONDecoder().decode(Header.self, from: headerData),
              header.alg == "EdDSA",
              header.typ == "ylf-identity+jwt",
              !header.kid.isEmpty,
              header.crit == nil || header.crit?.isEmpty == true,
              header.b64 != false
        else {
            throw IdentityError.assertionInvalid("Malformed identity assertion header")
        }

        let matching = keys.keys.filter { $0.kid == header.kid }
        guard matching.count == 1,
              let key = matching.first,
              key.kty == "OKP",
              key.crv == "Ed25519",
              key.alg == nil || key.alg == "EdDSA",
              key.use == nil || key.use == "sig",
              let rawKey = Data(base64URL: key.x),
              let publicKey = try? Curve25519.Signing.PublicKey(rawRepresentation: rawKey)
        else {
            throw IdentityError.assertionInvalid("No matching Ed25519 verification key for \(header.kid)")
        }

        let signingInput = Data("\(parts[0]).\(parts[1])".utf8)
        guard publicKey.isValidSignature(signature, for: signingInput) else {
            throw IdentityError.assertionInvalid("Invalid Ed25519 signature")
        }

        guard let claims = try? JSONDecoder().decode(Claims.self, from: claimsData) else {
            throw IdentityError.assertionInvalid("Malformed identity assertion claims")
        }

        let timestamp = now.timeIntervalSince1970
        let normalizedIssuer = claims.iss.hasSuffix("/") ? String(claims.iss.dropLast()) : claims.iss
        guard normalizedIssuer == configuration.issuerString else {
            throw IdentityError.issuerMismatch
        }
        guard claims.nonce == nonce else {
            throw IdentityError.nonceMismatch
        }
        guard claims.aud == configuration.clientID,
              claims.app_id == configuration.appID,
              !claims.sub.isEmpty,
              expectedSubject == nil || claims.sub == expectedSubject,
              claims.scope.contains(configuration.scope),
              claims.phone_number_verified,
              claims.account_status == "active",
              !claims.jti.isEmpty,
              claims.iat > 0,
              claims.exp > claims.iat,
              claims.exp - claims.iat <= 600,
              Double(claims.iat) <= timestamp + 60,
              Double(claims.nbf) <= timestamp + 60,
              Double(claims.exp) > timestamp - 60
        else {
            throw IdentityError.assertionInvalid("Identity assertion claims rejected")
        }

        return VerifiedClaims(
            subject: claims.sub,
            issuer: claims.iss,
            audience: claims.aud,
            appID: claims.app_id,
            scope: claims.scope,
            nonce: claims.nonce,
            phoneNumberVerified: claims.phone_number_verified,
            accountStatus: claims.account_status,
            jti: claims.jti
        )
    }
}
