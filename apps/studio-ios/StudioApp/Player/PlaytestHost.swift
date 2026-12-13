import Observation
import OSLog
import StudioKit
import SwiftUI

enum PlaytestStart {
    case project
    case chapter(String)
    case source(SourceLocation)
    case node(RuntimeAddress, SourceLocation)

    var path: String? {
        switch self {
        case .project: nil
        case .chapter(let path): path
        case .source(let location), .node(_, let location): location.path
        }
    }

    var location: SourceLocation? {
        switch self {
        case .source(let location), .node(_, let location): location
        case .project, .chapter: nil
        }
    }
}

@Observable
final class PlaytestCoordinator {
    struct Request {
        let session: ProjectSession
        let start: PlaytestStart
    }

    var pending: Request?
    var launch: PlayerLaunch?
    var issues: [PlayerIssue] = []
    var showIssues = false
    var issueSession: ProjectSession?
    private(set) var isPreparing = false
    private let logger = Logger(subsystem: "org.advjs.studio", category: "OfflinePlayer")

    func offer(_ session: ProjectSession, start: PlaytestStart) {
        guard !isPreparing, launch == nil else { return }
        let request = Request(session: session, start: start)
        if session.drafts.isEmpty {
            begin(request, version: .saved, save: false)
        }
        else {
            pending = request
        }
    }

    func begin(_ request: Request, version: ProjectSourceVersion, save: Bool) {
        guard !isPreparing, launch == nil else { return }
        isPreparing = true
        logger.info("Preparing playtest snapshot")
        issueSession = request.session
        pending = nil
        Task {
            defer { isPreparing = false }
            do {
                let session = request.session
                if version == .saved {
                    try await session.reloadSavedVersion()
                }
                if save {
                    guard session.conflicts.isEmpty else { throw CoordinatedFiles.WriteError.sourceChanged }
                    let drafts = session.drafts
                    for draft in drafts {
                        guard session.drafts.first(where: { $0.path == draft.path }) == draft else {
                            throw CoordinatedFiles.WriteError.sourceChanged
                        }
                        try await session.saveDraft(draft.path)
                    }
                    guard session.drafts.isEmpty else { throw CoordinatedFiles.WriteError.sourceChanged }
                }
                guard let root = session.root else { throw ProjectLibraryError.unavailable }
                let source = try session.sourceInput(version)
                logger.info("Compiling playtest snapshot")
                let result = try await session.buildPlayer(source, baseURL: PlayerSchemeHandler.baseURL)
                logger.info("Compiled playtest snapshot")
                let errors = result.diagnostics.filter { $0.severity == .error }
                guard errors.isEmpty, result.program != nil, result.gameConfigJSON != nil else {
                    reject(errors.map(PlayerIssue.init))
                    return
                }
                let address: RuntimeAddress?
                if case .node(let node, let location) = request.start {
                    let current = result.sourceMap.nodes?["\(node.chapterId)#\(node.nodeId)"]
                    address = current == location && result.program?.chapters[node.chapterId]?.order.contains(node.nodeId) == true ? node : nil
                }
                else {
                    address = result.startAddress(chapterPath: request.start.path, location: request.start.location)
                }
                guard let start = address else {
                    reject([PlayerIssue(code: "PLAYER_START", message: String(localized: "There’s no executable node at or after this position."),
                                        location: request.start.location)])
                    return
                }
                let galleryItems = StoryGalleryItem.decode(from: result.gameConfigJSON)
                let indexedChapters = session.index?.chapters ?? []
                let chapterSources: [StoryChapterSource] = if !indexedChapters.isEmpty {
                    indexedChapters.compactMap { chapter in
                        source.files[chapter.file].map {
                            StoryChapterSource(path: chapter.file, title: chapter.title ?? chapter.name, source: $0)
                        }
                    }
                }
                else {
                    source.paths.filter { $0.hasSuffix(".adv.md") }.sorted().compactMap { path in
                        source.files[path].map {
                            let title = URL(filePath: path).deletingPathExtension().lastPathComponent
                            return StoryChapterSource(path: path, title: title, source: $0)
                        }
                    }
                }
                let programNodes = result.program?.chapters.values.reduce(0) { $0 + $1.order.count } ?? 0
                let knowledgeCount = source.paths.filter { $0.hasPrefix("adv/knowledge/") && $0.hasSuffix(".md") }.count
                let stats = StoryStatsSummary(
                    chapters: result.program?.chapters.count ?? chapterSources.count,
                    programNodes: programNodes,
                    characters: session.index?.characters.count ?? 0,
                    scenes: session.index?.scenes.count ?? 0,
                    locations: session.index?.locations.count ?? 0,
                    audios: session.index?.audios.count ?? 0,
                    knowledge: knowledgeCount,
                    diagnostics: result.diagnostics.count,
                    galleryItems: galleryItems.count
                )
                launch = PlayerLaunch(
                    projectID: session.id,
                    projectName: session.name,
                    projectRoot: root,
                    paths: source.paths,
                    build: result,
                    start: start,
                    chapterSources: chapterSources,
                    stats: stats,
                    galleryItems: galleryItems
                )
            }
            catch {
                reject([PlayerIssue(code: "PROJECT_PLAYTEST", message: StudioAlert.describe(error))])
            }
        }
    }

    private func reject(_ diagnostics: [PlayerIssue]) {
        issues = diagnostics.isEmpty
            ? [PlayerIssue(code: "PLAYER_BUILD", message: String(localized: "The project couldn’t be prepared for playback."))]
            : diagnostics
        showIssues = true
    }
}

struct PlaytestHost: ViewModifier {
    @State private var coordinator = PlaytestCoordinator()

    func body(content: Content) -> some View {
        @Bindable var coordinator = coordinator
        content
            .disabled(coordinator.isPreparing)
            .alert("Playtest with Unsaved Changes", isPresented: Binding(
                get: { coordinator.pending != nil },
                set: { if !$0 { coordinator.pending = nil } }
            ), presenting: coordinator.pending) { request in
                Button("Save and Playtest") { coordinator.begin(request, version: .saved, save: true) }
                Button("Playtest Draft") { coordinator.begin(request, version: .draft, save: false) }
                Button("Cancel", role: .cancel) {}
            }
            .fullScreenCover(item: $coordinator.launch) { launch in
                PlayerView(launch: launch)
            }
            .sheet(isPresented: $coordinator.showIssues) {
                NavigationStack {
                    List(coordinator.issues) { issue in
                        if let location = issue.location, let session = coordinator.issueSession,
                           session.text(at: location.path) != nil {
                            NavigationLink {
                                FileDetailView(session: session, path: location.path, location: location)
                            } label: { issueRow(issue) }
                            .accessibilityIdentifier("player-issue-\(issue.code)")
                        }
                        else {
                            issueRow(issue)
                        }
                    }
                    .navigationTitle("Can’t Start Playtest")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Done") { coordinator.showIssues = false }
                        }
                    }
                }
            }
            .environment(coordinator)
    }
    private func issueRow(_ issue: PlayerIssue) -> some View {
        IssueRow(isError: true, message: issue.message, location: issue.location?.display ?? issue.code)
    }
}
