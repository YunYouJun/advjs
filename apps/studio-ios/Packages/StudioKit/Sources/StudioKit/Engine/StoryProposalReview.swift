import Foundation

/// Structured patch operation accepted by `project.reviewStoryProposal`.
public struct EngineMarkdownStoryPatch: Encodable, Equatable, Sendable {
    public let kind: String
    public let path: String
    public let content: String?
    public let key: String?
    public let value: String?

    public static func rawText(path: String, content: String) -> EngineMarkdownStoryPatch {
        EngineMarkdownStoryPatch(kind: "raw-text", path: path, content: content, key: nil, value: nil)
    }

    public static func frontmatterSet(path: String, key: String, value: String?) -> EngineMarkdownStoryPatch {
        EngineMarkdownStoryPatch(kind: "frontmatter-set", path: path, content: nil, key: key, value: value)
    }

    private enum CodingKeys: String, CodingKey {
        case kind, path, content, key, value
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(kind, forKey: .kind)
        try container.encode(path, forKey: .path)
        if kind == "raw-text" {
            try container.encode(content ?? "", forKey: .content)
        } else {
            try container.encodeIfPresent(key, forKey: .key)
            if let value {
                try container.encode(value, forKey: .value)
            }
        }
    }
}

/// Proposal payload sent to `project.reviewStoryProposal`.
public struct EngineMarkdownStoryProposal: Encodable, Equatable, Sendable {
    public let schemaVersion: Int
    public let projectRevision: String
    public let summary: String?
    public let patches: [EngineMarkdownStoryPatch]

    public init(
        projectRevision: String,
        summary: String? = nil,
        patches: [EngineMarkdownStoryPatch]
    ) {
        self.schemaVersion = 1
        self.projectRevision = projectRevision
        self.summary = summary
        self.patches = patches
    }
}

/// Frozen review result returned by `project.reviewStoryProposal`.
/// Mirrors `MarkdownStoryProposalReview` from `@advjs/core/project`.
public struct EngineStoryProposalReview: Decodable, Equatable, Sendable {
    public struct SourceLocation: Codable, Equatable, Sendable {
        public let path: String
        public let line: Int
        public let column: Int
    }

    public struct NodeDiffEntry: Decodable, Equatable, Sendable {
        public let chapterId: String
        public let nodeId: String
        public let beforeNodeId: String?
        public let afterNodeId: String?
        public let kind: String
        public let status: String
        public let changedFields: [String]
        public let label: String
        public let detail: String?
        public let source: SourceLocation?
    }

    public struct ChapterDiffSummary: Decodable, Equatable, Sendable {
        public let chapterId: String
        public let status: String
        public let added: Int
        public let modified: Int
        public let removed: Int
        public let ambiguous: Int
    }

    public struct FileDiffLine: Decodable, Equatable, Sendable {
        public let type: String
        public let beforeLine: Int?
        public let afterLine: Int?
        public let text: String
    }

    public struct FileDiff: Decodable, Equatable, Sendable {
        public let path: String
        public let before: String
        public let after: String
        public let addedLines: Int
        public let removedLines: Int
        public let beforeLineEnding: String
        public let afterLineEnding: String
        public let lineEndingChanged: Bool
        public let lines: [FileDiffLine]
        public let truncated: Bool
    }

    public struct Counts: Decodable, Equatable, Sendable {
        public let added: Int
        public let modified: Int
        public let removed: Int
        public let ambiguous: Int
    }

    public struct WriteOperation: Decodable, Equatable, Sendable {
        public let path: String
        public let expected: String
        public let content: String
    }

    public let schemaVersion: Int
    public let projectRevision: String
    public let currentRevision: String
    public let afterRevision: String
    public let summary: String?
    public let canApply: Bool
    public let blockedReasons: [String]
    public let beforeDiagnostics: [EngineDiagnostic]
    public let afterDiagnostics: [EngineDiagnostic]
    public let beforeErrorCount: Int
    public let afterErrorCount: Int
    public let warningDelta: Int
    public let chapters: [ChapterDiffSummary]
    public let nodeChanges: [NodeDiffEntry]
    public let counts: Counts
    public let fileDiffs: [FileDiff]
    public let writes: [WriteOperation]
}

extension EngineBridge {
    /// Compute the canonical project revision independently of compilation errors.
    public func canonicalProjectRevision(
        files: [String: String],
        native: Bool = true
    ) throws -> String {
        struct Input: Encodable {
            let files: [String: String]
            let native: Bool
        }
        struct Response: Decodable {
            let projectRevision: String
        }
        return try call(
            "project.canonicalRevision",
            input: Input(files: files, native: native),
            as: Response.self
        ).projectRevision
    }

    /// Review a raw JSON `MarkdownStoryProposal` string against the provided project files.
    public func reviewStoryProposal(
        files: [String: String],
        proposalJSON: String,
        native: Bool = true
    ) throws -> EngineStoryProposalReview {
        struct Input: Encodable {
            let files: [String: String]
            let proposal: String
            let native: Bool
        }
        return try call(
            "project.reviewStoryProposal",
            input: Input(files: files, proposal: proposalJSON, native: native),
            as: EngineStoryProposalReview.self
        )
    }

    /// Review a typed `EngineMarkdownStoryProposal` against the provided project files.
    public func reviewStoryProposal(
        files: [String: String],
        proposal: EngineMarkdownStoryProposal,
        native: Bool = true
    ) throws -> EngineStoryProposalReview {
        struct Input: Encodable {
            let files: [String: String]
            let proposal: EngineMarkdownStoryProposal
            let native: Bool
        }
        return try call(
            "project.reviewStoryProposal",
            input: Input(files: files, proposal: proposal, native: native),
            as: EngineStoryProposalReview.self
        )
    }
}

extension ProjectSession {
    /// Review a raw JSON `MarkdownStoryProposal` using the session's current draft files.
    public func reviewStoryProposal(proposalJSON: String) async throws -> EngineStoryProposalReview {
        let files = (try? sourceInput(.draft).files) ?? snapshot?.files ?? [:]
        return try await engine.reviewStoryProposal(files: files, proposalJSON: proposalJSON)
    }

    /// Review a typed `EngineMarkdownStoryProposal` using the session's current draft files.
    public func reviewStoryProposal(_ proposal: EngineMarkdownStoryProposal) async throws -> EngineStoryProposalReview {
        let files = (try? sourceInput(.draft).files) ?? snapshot?.files ?? [:]
        return try await engine.reviewStoryProposal(files: files, proposal: proposal)
    }
}
