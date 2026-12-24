import Foundation

public enum AgentTextDeltaApplyResult: Equatable, Sendable {
    case applied(String)
    case offsetMismatch(expectedUTF16Offset: Int)
}

/// Chunk-safe Server-Sent Events parser for `@advjs/agent` v1/v2 event streams.
public struct AgentSSEParser: Sendable {
    /// `text.delta.offset` is measured in UTF-16 code units, matching JS `String.prototype.length`.
    public static let textDeltaOffsetUnit = "utf16-code-unit"

    public let protocolMode: AgentProtocolMode
    private var byteBuffer = Data()

    public init(protocolMode: AgentProtocolMode = .v1) {
        self.protocolMode = protocolMode
    }

    /// Applies a `text.delta` payload using strict UTF-16 code unit offset equality.
    /// Any gap or overlap (including grapheme-count mismatches) requires snapshot recovery.
    public static func applyTextDelta(current: String, delta: String, offset: Int) -> AgentTextDeltaApplyResult {
        let expected = current.utf16.count
        guard offset == expected else {
            return .offsetMismatch(expectedUTF16Offset: expected)
        }
        return .applied(current + delta)
    }

    public mutating func append(_ chunk: Data) throws -> [AgentEventEnvelope] {
        byteBuffer.append(chunk)
        var envelopes: [AgentEventEnvelope] = []
        while let (frameData, remainderStart) = nextFrameRange(in: byteBuffer) {
            byteBuffer.removeSubrange(0 ..< remainderStart)
            if let envelope = try parseFrame(frameData) {
                envelopes.append(envelope)
            }
        }
        return envelopes
    }

    public mutating func finish() throws -> [AgentEventEnvelope] {
        guard !byteBuffer.isEmpty else { return [] }
        let trailing = byteBuffer
        byteBuffer.removeAll(keepingCapacity: false)
        if let envelope = try parseFrame(trailing) {
            return [envelope]
        }
        return []
    }

    private func nextFrameRange(in data: Data) -> (Data, Int)? {
        let lf = Data("\n\n".utf8)
        let crlf = Data("\r\n\r\n".utf8)

        let lfRange = data.range(of: lf)
        let crlfRange = data.range(of: crlf)

        let chosen: Range<Data.Index>?
        switch (lfRange, crlfRange) {
        case (let a?, let b?):
            chosen = a.lowerBound <= b.lowerBound ? a : b
        case (let a?, nil):
            chosen = a
        case (nil, let b?):
            chosen = b
        case (nil, nil):
            chosen = nil
        }

        guard let delimiterRange = chosen else { return nil }
        let frame = Data(data[data.startIndex ..< delimiterRange.lowerBound])
        let consumed = data.distance(from: data.startIndex, to: delimiterRange.upperBound)
        return (frame, consumed)
    }

    private func parseFrame(_ frameData: Data) throws -> AgentEventEnvelope? {
        guard !frameData.isEmpty else { return nil }
        guard let frameString = String(data: frameData, encoding: .utf8) else {
            throw AgentError(code: .protocolUnsupported, message: "Event stream contained invalid UTF-8")
        }

        var dataLines: [String] = []
        var frameID: String?
        let normalized = frameString.replacingOccurrences(of: "\r\n", with: "\n")
        for line in normalized.split(separator: "\n", omittingEmptySubsequences: false).map(String.init) {
            if line.isEmpty || line.hasPrefix(":") {
                continue
            }
            if let colonIndex = line.firstIndex(of: ":") {
                let field = String(line[..<colonIndex])
                var value = String(line[line.index(after: colonIndex)...])
                if value.hasPrefix(" ") {
                    value.removeFirst()
                }
                switch field {
                case "data":
                    dataLines.append(value)
                case "id":
                    frameID = value
                default:
                    break
                }
            }
        }

        guard !dataLines.isEmpty else { return nil }
        let jsonString = dataLines.joined(separator: "\n")
        let jsonData = Data(jsonString.utf8)

        switch protocolMode {
        case .v1:
            do {
                let decoded = try JSONDecoder().decode(AgentEventEnvelope.self, from: jsonData)
                guard decoded.protocolVersion == 1 else {
                    throw AgentError(code: .protocolUnsupported, message: "Unsupported v1 event version \(decoded.protocolVersion)")
                }
                if decoded.id.isEmpty, let frameID, !frameID.isEmpty {
                    return AgentEventEnvelope(protocolVersion: decoded.protocolVersion, id: frameID, cursor: decoded.cursor, event: decoded.event)
                }
                return decoded
            }
            catch let error as AgentError {
                throw error
            }
            catch {
                throw AgentError(code: .protocolUnsupported, message: "Invalid v1 event payload")
            }
        case .v2(let applicationId):
            return try AgentV2Projector.projectEventEnvelope(
                from: jsonData,
                applicationId: applicationId,
                sseEventID: frameID
            )
        }
    }
}
