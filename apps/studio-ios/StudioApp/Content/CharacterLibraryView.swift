import StudioKit
import SwiftUI

struct CharacterLibraryView: View {
    let session: ProjectSession
    let library: StudioLibraryClient
    let entries: [ContentEntry]
    let account: AccountController
    @Environment(\.dismiss) private var dismiss
    @State private var characters: [LibraryCharacter]?
    @State private var confirmation: Replacement?
    @State private var message: LocalizedStringKey?
    @State private var query = ""
    @State private var working = false
    @State private var task: Task<Void, Never>?

    private enum Replacement {
        case upload(ContentEntry, LibraryCharacter)
        case download(CharacterImportPlan)

        var title: LocalizedStringKey {
            switch self {
            case .upload(_, let existing):
                "Replace “\(existing.name)” (\(existing.id)) in your library?"
            case .download(let plan):
                "Replace “\(plan.previousName ?? plan.character.name)” (\(plan.character.id)) in this project?"
            }
        }
    }

    var body: some View {
        NavigationStack {
            Group {
                if let profile = account.profile {
                    list(profile)
                        .searchable(text: $query)
                        .searchPresentationToolbarBehavior(.avoidHidingContent)
                        .refreshable { await load() }
                        .task(id: profile.uid) { await load() }
                }
                else if account.state == .signingIn {
                    ProgressView("Signing in with YunleFun…")
                }
                else {
                    ContentUnavailableView {
                        Label("My Characters", systemImage: "person.2")
                    } description: {
                        Text("Sign in to use your personal character library across projects.")
                    } actions: {
                        Button("Sign In with YunleFun") {
                            perform { try await account.signIn() }
                        }
                        .accessibilityIdentifier("library-sign-in")
                    }
                }
            }
            .navigationTitle("My Characters")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                        .accessibilityIdentifier("library-done")
                }
                if account.isSignedIn {
                    ToolbarItem(placement: .topBarLeading) {
                        Button("Refresh", systemImage: "arrow.clockwise") {
                            Task { await load() }
                        }
                        .disabled(working)
                        .accessibilityIdentifier("library-refresh")
                    }
                }
            }
            .confirmationDialog(
                confirmation?.title ?? "Replace Character",
                isPresented: Binding(get: { confirmation != nil }, set: { if !$0 { confirmation = nil } }),
                titleVisibility: .visible,
                presenting: confirmation
            ) { replacement in
                Button("Replace Character", role: .destructive) {
                    switch replacement {
                    case .upload(let entry, let existing): save(entry, existing: existing)
                    case .download(let plan):
                        perform {
                            try await session.applyCharacterImport(plan, replace: true)
                            message = "Character imported into this project."
                        }
                    }
                }
                .accessibilityIdentifier("library-replace")
            }
            .alert("My Characters", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) {
                Button("OK") { message = nil }
                    .accessibilityIdentifier("library-message-ok")
            } message: {
                if let message { Text(message) }
            }
        }
        .onChange(of: account.accountID) {
            characters = nil
            confirmation = nil
            query = ""
        }
        .onDisappear { task?.cancel() }
    }

    private func list(_ profile: AccountProfile) -> some View {
        let saved = characters?.filter { matches($0.name, $0.id) }
        let project = entries.filter { matches($0.name, $0.contentID ?? "") }
        return List {
            Section {
                if let saved {
                    if saved.isEmpty && query.isEmpty {
                        Text("Save a project character to start your library.")
                            .foregroundStyle(.secondary)
                    }
                    ForEach(saved) { character in
                        Button {
                            importCharacter(character)
                        } label: {
                            row(character.name, character.id, "Import")
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("library-import-\(character.id)")
                    }
                }
                else if working {
                    ProgressView()
                }
                else {
                    Button("Try Again") { Task { await load() } }
                        .accessibilityIdentifier("library-retry")
                }
            } header: {
                Text("Library for \(profile.displayName)")
            } footer: {
                Text("Only the character Markdown is transferred. Portraits and audio stay in their projects.")
            }

            Section("Current Project") {
                if entries.isEmpty && query.isEmpty { Text("No Entries").foregroundStyle(.secondary) }
                ForEach(project) { entry in
                    let existing = characters?.first { $0.id == entry.contentID }
                    let blocked = session.hasDraft(entry.path) || session.conflicts.contains { $0.path == entry.path }
                    Button {
                        if let existing { confirmation = .upload(entry, existing) }
                        else { save(entry, existing: nil) }
                    } label: {
                        row(entry.name, entry.contentID ?? entry.path, blocked ? "Draft" : existing == nil ? "Save to Library" : "Update Library")
                    }
                    .buttonStyle(.plain)
                    .disabled(blocked || characters == nil || entry.contentID == nil)
                    .accessibilityIdentifier("library-save-\(entry.contentID ?? entry.path)")
                }
            }
        }
        .disabled(working)
        .overlay {
            if !query.isEmpty, saved?.isEmpty == true, project.isEmpty {
                ContentUnavailableView.search(text: query)
                    .background(.background)
            }
        }
    }

    private func row(_ name: String, _ id: String, _ action: LocalizedStringKey) -> some View {
        LabeledContent {
            Text(action).foregroundStyle(.tint)
        } label: {
            VStack(alignment: .leading) {
                Text(name).foregroundStyle(.primary)
                Text(id).font(.caption).foregroundStyle(.secondary)
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private func matches(_ name: String, _ id: String) -> Bool {
        query.isEmpty || name.localizedCaseInsensitiveContains(query) || id.localizedCaseInsensitiveContains(query)
    }

    private func load() async {
        guard !working else { return }
        let owner = account.accountID
        working = true
        defer { working = false }
        do {
            let result = try await library.characters()
            guard owner == account.accountID, !Task.isCancelled else { return }
            characters = result
        }
        catch is CancellationError {}
        catch {
            characters = nil
            present(error)
        }
    }

    private func save(_ entry: ContentEntry, existing: LibraryCharacter?) {
        perform {
            let owner = account.accountID
            let file = try await session.savedCharacter(entry)
            guard owner == account.accountID else { throw CancellationError() }
            let saved = try await library.save(file, expectedRevision: existing?.revision)
            guard owner == account.accountID else { return }
            characters = [saved] + (characters ?? []).filter { $0.id != saved.id }
            message = "Character saved to your library."
        }
    }

    private func importCharacter(_ selected: LibraryCharacter) {
        perform {
            let owner = account.accountID
            let file = try await library.character(selected)
            let plan = try await session.planCharacterImport(file)
            guard owner == account.accountID else { throw CancellationError() }
            if plan.needsConfirmation {
                confirmation = .download(plan)
                return
            }
            try await session.applyCharacterImport(plan)
            message = "Character imported into this project."
        }
    }

    private func perform(_ action: @escaping @MainActor () async throws -> Void) {
        guard !working else { return }
        working = true
        task = Task {
            defer { working = false }
            do { try await action() }
            catch is CancellationError {}
            catch { present(error) }
        }
    }

    private func present(_ error: Error) {
        switch error {
        case StudioLibraryError.conflict:
            characters = nil
            message = "This character changed elsewhere. Refresh the library and check the latest version."
        case StudioLibraryError.quota:
            message = "This file is too large or your account storage is full."
        case ContentAuthoringError.sourceChanged:
            message = "Resolve drafts or external changes before transferring this character."
        case IdentityError.sessionExpired:
            account.markExpired(nil)
            message = "Sign in again to access your character library."
        default:
            message = "Check your connection and the character file, then try again."
        }
    }
}
