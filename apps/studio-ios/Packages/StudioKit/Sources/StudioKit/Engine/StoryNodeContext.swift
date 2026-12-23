import Foundation

/// Shared AI context package for one chapter, story node, or choice (`project.storyNodeContext`).
/// Mirrors `StoryNodeContextResult` from `@advjs/core/project`.
public struct EngineStoryNodeContext: Decodable, Equatable, Sendable {
    public struct Address: Codable, Equatable, Sendable {
        public let chapterId: String
        public let nodeId: String
    }

    public struct SourceLocation: Codable, Equatable, Sendable {
        public let path: String
        public let line: Int
        public let column: Int
    }

    public struct Anchor: Decodable, Equatable, Sendable {
        public let chapterId: String
        public let chapterTitle: String
        public let nodeId: String?
        public let nodeKind: String?
        public let choiceId: String?
        public let choiceLabel: String?
        public let source: SourceLocation?
    }

    public struct SourceWindow: Decodable, Equatable, Sendable {
        public let path: String
        public let startLine: Int
        public let endLine: Int
        public let focusLine: Int
        public let text: String
        public let truncated: Bool
    }

    public struct Edge: Decodable, Equatable, Sendable {
        public let direction: String
        public let from: Address
        public let to: Address
        public let kind: String
        public let label: String?
        public let choiceId: String?
        public let conditional: Bool?
        public let crossChapter: Bool
    }

    public let schemaVersion: Int
    public let projectRevision: String
    public let anchor: Anchor
    public let plotSummary: String?
    public let sourceWindow: SourceWindow?
    public let incoming: [Edge]
    public let outgoing: [Edge]
    public let omittedIncoming: Int
    public let omittedOutgoing: Int
    public let diagnostics: [EngineDiagnostic]
    public let markdown: String
    public let byteLength: Int
    public let truncated: Bool
}

extension EngineBridge {
    /// Build a bounded Markdown context package for a chapter, story node, or choice.
    public func storyNodeContext(
        files: [String: String],
        chapterId: String,
        nodeId: String? = nil,
        choiceId: String? = nil,
        contextLines: Int? = nil,
        native: Bool = true
    ) throws -> EngineStoryNodeContext {
        struct Input: Encodable {
            let files: [String: String]
            let chapterId: String
            let nodeId: String?
            let choiceId: String?
            let contextLines: Int?
            let native: Bool
        }
        return try call(
            "project.storyNodeContext",
            input: Input(
                files: files,
                chapterId: chapterId,
                nodeId: nodeId,
                choiceId: choiceId,
                contextLines: contextLines,
                native: native
            ),
            as: EngineStoryNodeContext.self
        )
    }
}

extension ProjectSession {
    /// Build AI context for the target chapter, node, or choice using the session's current draft files.
    public func storyNodeContext(
        chapterId: String,
        nodeId: String? = nil,
        choiceId: String? = nil,
        contextLines: Int? = nil
    ) async throws -> EngineStoryNodeContext {
        let files = (try? sourceInput(.draft).files) ?? snapshot?.files ?? [:]
        return try await engine.storyNodeContext(
            files: files,
            chapterId: chapterId,
            nodeId: nodeId,
            choiceId: choiceId,
            contextLines: contextLines
        )
    }
}
