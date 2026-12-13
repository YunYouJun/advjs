import AppIntents
import Foundation
import StudioKit

enum StudioIntentError: Error, CustomLocalizedStringResourceConvertible {
    case appUnavailable
    case projectNotFound(String)

    var localizedStringResource: LocalizedStringResource {
        switch self {
        case .appUnavailable:
            "ADV.JS Studio is still starting up."
        case .projectNotFound(let name):
            if name.isEmpty {
                "No project is available in your library yet."
            }
            else {
                "Couldn’t find a project named “\(name)”."
            }
        }
    }
}

@MainActor
private func resolveProject(named query: String?, in model: AppModel) async throws -> ProjectSummary {
    if !model.library.hasLoaded {
        try await model.library.refresh()
    }
    let trimmed = query?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    if trimmed.isEmpty {
        if let first = model.library.projects.first {
            return first
        }
        throw StudioIntentError.projectNotFound("")
    }
    if let exact = model.library.projects.first(where: { $0.name.localizedCaseInsensitiveCompare(trimmed) == .orderedSame }) {
        return exact
    }
    if let partial = model.library.projects.first(where: { $0.name.localizedStandardContains(trimmed) }) {
        return partial
    }
    throw StudioIntentError.projectNotFound(trimmed)
}

struct OpenProjectIntent: AppIntent {
    static let title: LocalizedStringResource = "Open Project in ADV.JS Studio"
    static let description = IntentDescription("Opens an ADV.JS visual novel project.")
    static let openAppWhenRun = true

    @Parameter(title: "Project Name")
    var projectName: String?

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard let model = AppModel.current else { throw StudioIntentError.appUnavailable }
        let project = try await resolveProject(named: projectName, in: model)
        model.pendingOpenedProjectID = project.id
        return .result(dialog: "Opened “\(project.name)”.")
    }
}

struct CreateChapterIntent: AppIntent {
    static let title: LocalizedStringResource = "New Chapter in ADV.JS Studio"
    static let description = IntentDescription("Creates a new Markdown chapter in an ADV.JS project.")
    static let openAppWhenRun = true

    @Parameter(title: "Chapter Title", default: "New Chapter")
    var chapterTitle: String

    @Parameter(title: "Project Name")
    var projectName: String?

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard let model = AppModel.current else { throw StudioIntentError.appUnavailable }
        let project = try await resolveProject(named: projectName, in: model)
        let session = model.session(for: project.id)
        if session.state == .loading || session.state == .closed {
            await session.open()
        }
        let cleanTitle = chapterTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        let rawFilename = cleanTitle.isEmpty ? "chapter" : cleanTitle
        let path = try await session.chapterPath(filename: rawFilename)
        let resolvedForm = try await session.chapterForm(path: path, source: "")
        let targetTitle = cleanTitle.isEmpty ? resolvedForm.title : cleanTitle
        let contents = try await session.chapterSource(path: path, form: ChapterForm(title: targetTitle), source: "", initialBody: "")
        try await session.createFile(path, contents: contents)
        model.pendingOpenedProjectID = project.id
        return .result(dialog: "Created chapter “\(targetTitle)” in “\(project.name)”.")
    }
}

struct StartPlaytestIntent: AppIntent {
    static let title: LocalizedStringResource = "Playtest Project in ADV.JS Studio"
    static let description = IntentDescription("Opens an ADV.JS project and starts the offline playtester.")
    static let openAppWhenRun = true

    @Parameter(title: "Project Name")
    var projectName: String?

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard let model = AppModel.current else { throw StudioIntentError.appUnavailable }
        let project = try await resolveProject(named: projectName, in: model)
        model.pendingOpenedProjectID = project.id
        model.pendingPlaytestProjectID = project.id
        return .result(dialog: "Starting playtest for “\(project.name)”.")
    }
}

struct StudioShortcutsProvider: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: OpenProjectIntent(),
            phrases: [
                "Open project in \(.applicationName)",
                "Open story in \(.applicationName)",
            ],
            shortTitle: "Open Project",
            systemImageName: "doc.richtext"
        )
        AppShortcut(
            intent: CreateChapterIntent(),
            phrases: [
                "New chapter in \(.applicationName)",
                "Create chapter in \(.applicationName)",
            ],
            shortTitle: "New Chapter",
            systemImageName: "book.pages"
        )
        AppShortcut(
            intent: StartPlaytestIntent(),
            phrases: [
                "Playtest in \(.applicationName)",
                "Start playtest in \(.applicationName)",
            ],
            shortTitle: "Start Playtest",
            systemImageName: "play.fill"
        )
    }
}
