import Foundation

/// File access that cooperates with the Files App, iCloud and other
/// processes through `NSFileCoordinator`. Pass the caller's own presenter so
/// its writes do not come back to it as external changes.
public enum CoordinatedFiles {
    public enum WriteError: Error {
        case sourceChanged
    }
    enum ReadError: Error { case sizeLimit }

    public static func read(_ url: URL, filePresenter: NSFilePresenter? = nil) throws -> Data {
        try read(url, filePresenter: filePresenter, maximumBytes: nil)
    }

    static func read(_ url: URL, filePresenter: NSFilePresenter?, maximumBytes: Int?) throws -> Data {
        try coordinate(filePresenter: filePresenter) { coordinator, error in
            var result: Result<Data, Error> = .failure(CocoaError(.fileReadUnknown))
            coordinator.coordinate(readingItemAt: url, options: [], error: error) { readURL in
                result = Result { try readBytes(readURL, maximumBytes: maximumBytes) }
            }
            return result
        }
    }

    static func readBytes(_ url: URL, maximumBytes: Int?) throws -> Data {
        if let maximumBytes, let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size > maximumBytes {
            throw ReadError.sizeLimit
        }
        let data = try Data(contentsOf: url)
        if let maximumBytes, data.count > maximumBytes { throw ReadError.sizeLimit }
        return data
    }

    /// Replace `url` atomically: the new bytes go to a temporary file in the
    /// same directory, which then replaces the original in one step.
    public static func write(_ data: Data, to url: URL, filePresenter: NSFilePresenter? = nil) throws {
        try replace(data, at: url, filePresenter: filePresenter) { _ in }
    }

    static func write(
        _ data: Data,
        to url: URL,
        matching baseSHA256: String?,
        strict: Bool = false,
        filePresenter: NSFilePresenter?
    ) throws {
        try replace(data, at: url, filePresenter: filePresenter) { url in
            let existing: Data?
            do { existing = try Data(contentsOf: url) }
            catch let error as CocoaError where error.code == .fileReadNoSuchFile { existing = nil }
            let matchesBase = existing.map(DraftStore.sha256) == baseSHA256
            guard strict ? matchesBase : (existing == data || matchesBase) else {
                throw WriteError.sourceChanged
            }
        }
    }

    private static func replace(_ data: Data, at url: URL, filePresenter: NSFilePresenter?, verify: (URL) throws -> Void) throws {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try coordinate(filePresenter: filePresenter) { coordinator, error in
            var result: Result<Void, Error> = .failure(CocoaError(.fileWriteUnknown))
            coordinator.coordinate(writingItemAt: url, options: .forReplacing, error: error) { writeURL in
                result = Result {
                    try verify(writeURL)
                    try data.write(to: writeURL, options: .atomic)
                }
            }
            return result
        }
    }

    public static func move(_ source: URL, to destination: URL, filePresenter: NSFilePresenter? = nil) throws {
        try coordinate(filePresenter: filePresenter) { coordinator, error in
            var result: Result<Void, Error> = .failure(CocoaError(.fileWriteUnknown))
            coordinator.coordinate(writingItemAt: source, options: .forMoving, writingItemAt: destination, options: .forReplacing, error: error) { from, to in
                result = Result {
                    try FileManager.default.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true)
                    try FileManager.default.moveItem(at: from, to: to)
                    coordinator.item(at: from, didMoveTo: to)
                }
            }
            return result
        }
    }

    /// Move within the same folder. A change of letter case only goes through an
    /// intermediate name, since a case-insensitive volume sees the target as taken.
    public static func rename(_ source: URL, to destination: URL, filePresenter: NSFilePresenter? = nil) throws {
        guard source.lastPathComponent.lowercased() == destination.lastPathComponent.lowercased(),
              source.deletingLastPathComponent() == destination.deletingLastPathComponent() else {
            try move(source, to: destination, filePresenter: filePresenter)
            return
        }
        let intermediate = source.deletingLastPathComponent().appending(path: ".rename-\(UUID().uuidString)")
        try move(source, to: intermediate, filePresenter: filePresenter)
        try move(intermediate, to: destination, filePresenter: filePresenter)
    }

    public static func copy(_ source: URL, to destination: URL, filePresenter: NSFilePresenter? = nil) throws {
        try coordinate(filePresenter: filePresenter) { coordinator, error in
            var result: Result<Void, Error> = .failure(CocoaError(.fileWriteUnknown))
            coordinator.coordinate(readingItemAt: source, options: [], writingItemAt: destination, options: .forReplacing, error: error) { from, to in
                result = Result {
                    try FileManager.default.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true)
                    try FileManager.default.copyItem(at: from, to: to)
                }
            }
            return result
        }
    }

    public static func delete(_ url: URL, filePresenter: NSFilePresenter? = nil) throws {
        try coordinate(filePresenter: filePresenter) { coordinator, error in
            var result: Result<Void, Error> = .failure(CocoaError(.fileWriteUnknown))
            coordinator.coordinate(writingItemAt: url, options: .forDeleting, error: error) { deleteURL in
                result = Result { try FileManager.default.removeItem(at: deleteURL) }
            }
            return result
        }
    }

    static func delete(_ url: URL, matching expectedSHA256: String, filePresenter: NSFilePresenter?) throws {
        try coordinate(filePresenter: filePresenter) { coordinator, error in
            var result: Result<Void, Error> = .failure(CocoaError(.fileWriteUnknown))
            coordinator.coordinate(writingItemAt: url, options: .forDeleting, error: error) { deleteURL in
                result = Result {
                    let existing = try Data(contentsOf: deleteURL)
                    guard DraftStore.sha256(existing) == expectedSHA256 else {
                        throw WriteError.sourceChanged
                    }
                    try FileManager.default.removeItem(at: deleteURL)
                }
            }
            return result
        }
    }

    static func coordinate<T>(
        filePresenter: NSFilePresenter?,
        _ body: (NSFileCoordinator, NSErrorPointer) -> Result<T, Error>
    ) throws -> T {
        let coordinator = NSFileCoordinator(filePresenter: filePresenter)
        var coordinationError: NSError?
        let result = body(coordinator, &coordinationError)
        if let coordinationError {
            throw coordinationError
        }
        return try result.get()
    }
}
