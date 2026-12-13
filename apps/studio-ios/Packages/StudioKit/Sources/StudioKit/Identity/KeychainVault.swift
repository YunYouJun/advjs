import Foundation
import Security

/// Abstraction over Keychain persistence so tests never touch device Keychain.
public protocol SessionVault: Sendable {
    func loadSession() throws -> IdentitySession?
    func saveSession(_ session: IdentitySession) throws
    func clearSession() throws
    func loadOrCreateDeviceID() throws -> String
}

/// Device-local Keychain vault. Credentials never enter iCloud Backup or CloudKit sync.
public struct KeychainVault: SessionVault {
    public let service: String
    private static let sessionAccount = "session-v1"
    private static let deviceAccount = "device-id-v1"

    public init(service: String) {
        self.service = service
    }

    public init(configuration: SSOConfiguration) {
        self.service = "org.advjs.studio.yunle.\(configuration.storageNamespace)"
    }

    public func loadSession() throws -> IdentitySession? {
        guard let data = try readData(account: Self.sessionAccount) else { return nil }
        do {
            let session = try JSONDecoder().decode(IdentitySession.self, from: data)
            guard !session.subject.isEmpty, session.subject == session.profile.uid else {
                throw IdentityError.keychain(errSecDecode)
            }
            return session
        }
        catch let error as IdentityError {
            throw error
        }
        catch {
            throw IdentityError.keychain(errSecDecode)
        }
    }

    public func saveSession(_ session: IdentitySession) throws {
        guard let data = try? JSONEncoder().encode(session) else {
            throw IdentityError.keychain(errSecParam)
        }
        try upsertData(data, account: Self.sessionAccount)
    }

    public func clearSession() throws {
        let query = baseQuery(account: Self.sessionAccount)
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw IdentityError.keychain(status)
        }
    }

    public func loadOrCreateDeviceID() throws -> String {
        if let existingData = try readData(account: Self.deviceAccount),
           let value = String(data: existingData, encoding: .utf8),
           UUID(uuidString: value) != nil {
            return value
        }
        let created = UUID().uuidString
        try upsertData(Data(created.utf8), account: Self.deviceAccount)
        return created
    }

    private func baseQuery(account: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecAttrSynchronizable as String: kCFBooleanFalse as Any,
        ]
    }

    private func readData(account: String) throws -> Data? {
        var query = baseQuery(account: account)
        query[kSecReturnData as String] = kCFBooleanTrue as Any
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound {
            return nil
        }
        guard status == errSecSuccess, let data = result as? Data else {
            throw IdentityError.keychain(status)
        }
        return data
    }

    private func upsertData(_ data: Data, account: String) throws {
        let query = baseQuery(account: account)
        let attributes: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        // Atomic update keeps existing credentials intact on transient Keychain failure.
        let status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
        if status == errSecItemNotFound {
            let insert = query.merging(attributes) { _, new in new }
            let addStatus = SecItemAdd(insert as CFDictionary, nil)
            guard addStatus == errSecSuccess else {
                throw IdentityError.keychain(addStatus)
            }
        }
        else if status != errSecSuccess {
            throw IdentityError.keychain(status)
        }
    }
}

/// Deterministic in-memory vault for Swift unit tests and UI test launches.
public final class InMemorySessionVault: SessionVault, @unchecked Sendable {
    private let lock = NSLock()
    private var session: IdentitySession?
    private var deviceID: String
    public var failWritesWith: OSStatus?

    public init(initialSession: IdentitySession? = nil, deviceID: String = UUID().uuidString) {
        self.session = initialSession
        self.deviceID = deviceID
    }

    public func loadSession() throws -> IdentitySession? {
        lock.withLock { session }
    }

    public func saveSession(_ session: IdentitySession) throws {
        try lock.withLock {
            if let status = failWritesWith {
                throw IdentityError.keychain(status)
            }
            self.session = session
        }
    }

    public func clearSession() throws {
        lock.withLock {
            session = nil
        }
    }

    public func loadOrCreateDeviceID() throws -> String {
        lock.withLock { deviceID }
    }
}
