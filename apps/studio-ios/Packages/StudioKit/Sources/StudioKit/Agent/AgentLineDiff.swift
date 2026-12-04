import Foundation

/// Pure Swift line-level diff for native proposal review.
public struct AgentDiffLine: Equatable, Hashable, Identifiable, Sendable {
    public enum Kind: Equatable, Hashable, Sendable {
        case unchanged
        case removed
        case added
    }

    public let id: Int
    public let kind: Kind
    public let oldLine: Int?
    public let newLine: Int?
    public let text: String

    public init(id: Int, kind: Kind, oldLine: Int?, newLine: Int?, text: String) {
        self.id = id
        self.kind = kind
        self.oldLine = oldLine
        self.newLine = newLine
        self.text = text
    }
}

public enum AgentLineDiff {
    public static func diff(before: String, after: String) -> [AgentDiffLine] {
        let oldLines = splitLines(before)
        let newLines = splitLines(after)

        let n = oldLines.count
        let m = newLines.count
        if n == 0, m == 0 {
            return []
        }

        // Guard against quadratic memory blowup on enormous chapters by diffing around common prefix/suffix.
        var prefix = 0
        while prefix < n, prefix < m, oldLines[prefix] == newLines[prefix] {
            prefix += 1
        }
        var suffix = 0
        while suffix < (n - prefix), suffix < (m - prefix),
              oldLines[n - 1 - suffix] == newLines[m - 1 - suffix] {
            suffix += 1
        }

        var result: [AgentDiffLine] = []
        var nextID = 0

        for idx in 0 ..< prefix {
            result.append(AgentDiffLine(id: nextID, kind: .unchanged, oldLine: idx + 1, newLine: idx + 1, text: oldLines[idx]))
            nextID += 1
        }

        let midOld = Array(oldLines[prefix ..< (n - suffix)])
        let midNew = Array(newLines[prefix ..< (m - suffix)])

        let middleOps = lcsDiff(old: midOld, new: midNew, oldOffset: prefix, newOffset: prefix)
        for op in middleOps {
            result.append(AgentDiffLine(id: nextID, kind: op.kind, oldLine: op.oldLine, newLine: op.newLine, text: op.text))
            nextID += 1
        }

        for idx in 0 ..< suffix {
            let oldIdx = n - suffix + idx
            let newIdx = m - suffix + idx
            result.append(AgentDiffLine(id: nextID, kind: .unchanged, oldLine: oldIdx + 1, newLine: newIdx + 1, text: oldLines[oldIdx]))
            nextID += 1
        }

        return result
    }

    private struct RawOp {
        let kind: AgentDiffLine.Kind
        let oldLine: Int?
        let newLine: Int?
        let text: String
    }

    private static func lcsDiff(old: [String], new: [String], oldOffset: Int, newOffset: Int) -> [RawOp] {
        let n = old.count
        let m = new.count
        if n * m > 200_000 {
            var ops: [RawOp] = []
            for (idx, line) in old.enumerated() {
                ops.append(RawOp(kind: .removed, oldLine: oldOffset + idx + 1, newLine: nil, text: line))
            }
            for (idx, line) in new.enumerated() {
                ops.append(RawOp(kind: .added, oldLine: nil, newLine: newOffset + idx + 1, text: line))
            }
            return ops
        }

        var dp = Array(repeating: Array(repeating: 0, count: m + 1), count: n + 1)
        if n > 0, m > 0 {
            for i in stride(from: n - 1, through: 0, by: -1) {
                for j in stride(from: m - 1, through: 0, by: -1) {
                    if old[i] == new[j] {
                        dp[i][j] = dp[i + 1][j + 1] + 1
                    }
                    else {
                        dp[i][j] = max(dp[i + 1][j], dp[i][j + 1])
                    }
                }
            }
        }

        var ops: [RawOp] = []
        var i = 0
        var j = 0
        while i < n, j < m {
            if old[i] == new[j] {
                ops.append(RawOp(kind: .unchanged, oldLine: oldOffset + i + 1, newLine: newOffset + j + 1, text: old[i]))
                i += 1
                j += 1
            }
            else if dp[i + 1][j] >= dp[i][j + 1] {
                ops.append(RawOp(kind: .removed, oldLine: oldOffset + i + 1, newLine: nil, text: old[i]))
                i += 1
            }
            else {
                ops.append(RawOp(kind: .added, oldLine: nil, newLine: newOffset + j + 1, text: new[j]))
                j += 1
            }
        }
        while i < n {
            ops.append(RawOp(kind: .removed, oldLine: oldOffset + i + 1, newLine: nil, text: old[i]))
            i += 1
        }
        while j < m {
            ops.append(RawOp(kind: .added, oldLine: nil, newLine: newOffset + j + 1, text: new[j]))
            j += 1
        }
        return ops
    }

    private static func splitLines(_ text: String) -> [String] {
        guard !text.isEmpty else { return [] }
        var lines = text.replacingOccurrences(of: "\r\n", with: "\n")
            .split(separator: "\n", omittingEmptySubsequences: false)
            .map(String.init)
        if text.hasSuffix("\n"), lines.last == "" {
            lines.removeLast()
        }
        return lines
    }
}
