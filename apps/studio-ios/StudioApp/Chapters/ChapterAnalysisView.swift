import StudioKit
import StudioUI
import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

struct ChapterAnalysisView: View {
    let session: ProjectSession
    @Environment(PlaytestCoordinator.self) private var playtest
    @State private var compilation: EngineCompilation?
    @State private var failed = false
    @State private var contextNotice: (text: String, isError: Bool)?
    @State private var copyGeneration = 0

    private var input: EngineProjectInput? { try? session.sourceInput(.draft) }

    private var chapterSources: [StoryChapterSource] {
        let files = (try? session.sourceInput(.draft).files) ?? session.snapshot?.files ?? [:]
        let indexed = session.index?.chapters ?? []
        if !indexed.isEmpty {
            return indexed.compactMap { chapter in
                files[chapter.file].map {
                    StoryChapterSource(path: chapter.file, title: chapter.title ?? chapter.name, source: $0)
                }
            }
        }
        return files.keys.filter { $0.hasSuffix(".adv.md") }.sorted().compactMap { path in
            files[path].map {
                let title = URL(filePath: path).deletingPathExtension().lastPathComponent
                return StoryChapterSource(path: path, title: title, source: $0)
            }
        }
    }

    private func insightsStats(_ compilation: EngineCompilation) -> StoryStatsSummary {
        let files = (try? session.sourceInput(.draft).files) ?? session.snapshot?.files ?? [:]
        let gallery = StoryGalleryItem.decode(from: files["adv/settings/game.json"].map { Data($0.utf8) })
        let programNodes = compilation.project.program?.chapters.values.reduce(0) { $0 + $1.order.count } ?? 0
        let knowledge = files.keys.filter { $0.hasPrefix("adv/knowledge/") && $0.hasSuffix(".md") }.count
        return StoryStatsSummary(
            chapters: compilation.project.program?.chapters.count ?? chapterSources.count,
            programNodes: programNodes,
            characters: session.index?.characters.count ?? 0,
            scenes: session.index?.scenes.count ?? 0,
            locations: session.index?.locations.count ?? 0,
            audios: session.index?.audios.count ?? 0,
            knowledge: knowledge,
            diagnostics: compilation.diagnostics.count,
            galleryItems: gallery.count
        )
    }

    var body: some View {
        List {
            if let compilation {
                Section("Story Insights") {
                    NavigationLink {
                        BranchGraphView(chapters: chapterSources) { source in
                            try await session.branchGraph(source: source)
                        }
                    } label: {
                        Label("Branch Graph", systemImage: "point.topleft.down.to.point.bottomright.curvepath")
                    }
                    .accessibilityIdentifier("analysis-branch-graph")
                    NavigationLink {
                        StoryStatsView(projectName: session.name, stats: insightsStats(compilation))
                    } label: {
                        Label("Story Stats", systemImage: "chart.bar")
                    }
                    .accessibilityIdentifier("analysis-story-stats")
                    NavigationLink {
                        StoryProposalReviewView(session: session)
                    } label: {
                        Label("Review Story Proposal", systemImage: "doc.text.magnifyingglass")
                    }
                    .accessibilityIdentifier("analysis-story-proposal")
                }
                if let contextNotice {
                    Section {
                        Label(
                            contextNotice.text,
                            systemImage: contextNotice.isError ? "exclamationmark.triangle" : "checkmark.circle"
                        )
                        .font(.caption)
                        .foregroundStyle(contextNotice.isError ? StudioTheme.danger : .secondary)
                    }
                }
                Section("Diagnostics") {
                    if compilation.diagnostics.isEmpty {
                        Text("No Problems Found").foregroundStyle(.secondary)
                    }
                    ForEach(Array(compilation.diagnostics.enumerated()), id: \.offset) { _, issue in
                        if let location = issue.location {
                            NavigationLink(value: location.path.hasSuffix(".adv.md") ? ProjectRoute.source(location) : ProjectRoute.file(location.path)) { row(issue) }
                                .accessibilityIdentifier("diagnostic-\(issue.code)")
                        }
                        else { row(issue) }
                    }
                }
                if let program = compilation.project.program {
                    Section("Program Nodes") {
                        ForEach(program.chapters.keys.sorted(), id: \.self) { chapter in
                            ForEach(program.chapters[chapter]?.order ?? [], id: \.self) { node in
                                if let location = compilation.sourceMap.nodes?["\(chapter)#\(node)"] {
                                    NavigationLink(value: location.path.hasSuffix(".adv.md") ? ProjectRoute.source(location) : ProjectRoute.file(location.path)) {
                                        LabeledContent(node, value: location.display)
                                    }
                                    .accessibilityIdentifier("program-node-\(chapter)-\(node)")
                                    .contextMenu {
                                        Button("Play from This Node", systemImage: "play") {
                                            playtest.offer(session, start: .node(RuntimeAddress(chapterId: chapter, nodeId: node), location))
                                        }
                                        Button("Copy AI Context", systemImage: "doc.on.doc") {
                                            Task {
                                                await copyNodeContext(chapterId: chapter, nodeId: node)
                                            }
                                        }
                                        .accessibilityIdentifier("copy-ai-context-\(chapter)-\(node)")
                                    }
                                }
                            }
                        }
                    }
                }
            }
            else if failed {
                Text("Check Unavailable")
            }
            else {
                ProgressView()
            }
        }
        .task(id: input) {
            copyGeneration += 1
            contextNotice = nil
            compilation = nil
            failed = false
            guard let input else { return }
            do {
                let result = try await session.compile(input)
                guard !Task.isCancelled, self.input == input else { return }
                compilation = result
            }
            catch { if !Task.isCancelled { failed = true } }
        }
        .onDisappear {
            copyGeneration += 1
        }
        .navigationTitle("Diagnostics and Program")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func row(_ issue: EngineDiagnostic) -> some View {
        IssueRow(isError: issue.severity == .error, message: issue.message, location: issue.location?.display ?? issue.code)
    }

    private func copyNodeContext(chapterId: String, nodeId: String) async {
        copyGeneration += 1
        let generation = copyGeneration
        let expectedInput = input
        do {
            let ctx = try await session.storyNodeContext(chapterId: chapterId, nodeId: nodeId)
            guard generation == copyGeneration, self.input == expectedInput else { return }
            #if canImport(UIKit)
            UIPasteboard.general.string = ctx.markdown
            #endif
            contextNotice = (String(localized: "Copied AI context (\(ctx.projectRevision.prefix(19)))"), false)
        }
        catch {
            guard generation == copyGeneration, self.input == expectedInput else { return }
            contextNotice = (StudioAlert.describe(error), true)
        }
    }
}
