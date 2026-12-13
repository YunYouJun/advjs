import SafariServices
import StudioKit
import SwiftUI

/// The Me tab: device preferences, local data and information about the App.
struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @Environment(\.locale) private var locale
    @State private var confirmingClear = false
    @State private var cleared = false
    @State private var showsPrivacy = false
    @State private var confirmingSignOut = false
    @State private var isSigningIn = false
    @State private var versionTaps = 0
    @State private var showsCommunity = false
    @AppStorage("developerOptions") private var developerOptions = false

    var body: some View {
        @Bindable var model = model
        Form {
            Section("Account") {
                switch model.account.state {
                case .signedOut:
                    Button {
                        signIn()
                    } label: {
                        Label("Sign In with YunleFun", systemImage: "person.crop.circle.badge.plus")
                    }
                    .disabled(isSigningIn)
                    .accessibilityIdentifier("account-sign-in")
                    Text("All local project authoring and offline playtesting remain available without signing in.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                case .signingIn:
                    HStack {
                        ProgressView()
                        Text("Signing in with YunleFun…")
                            .foregroundStyle(.secondary)
                    }
                case .signedIn(let profile):
                    VStack(alignment: .leading, spacing: 2) {
                        Text(profile.displayName)
                            .font(.headline)
                            .accessibilityIdentifier("account-display-name")
                        Text(profile.uid)
                            .font(.caption.monospaced())
                            .foregroundStyle(.secondary)
                    }
                    Button("Refresh Profile") {
                        Task {
                            do { try await model.account.refreshProfile() }
                            catch { model.report(error) }
                        }
                    }
                    .accessibilityIdentifier("account-refresh-profile")
                    Button("Sign Out", role: .destructive) {
                        confirmingSignOut = true
                    }
                    .accessibilityIdentifier("account-sign-out")
                case .expired(let reason):
                    Label(reason ?? "Your session expired.", systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.orange)
                    Button("Sign In Again") {
                        signIn()
                    }
                    .disabled(isSigningIn)
                    .accessibilityIdentifier("account-sign-in-again")
                }
            }

            Section("Cloud & AI") {
                NavigationLink {
                    AICreditsView()
                } label: {
                    LabeledContent("AI Service & Credits") {
                        if let points = model.account.points {
                            Text("\(PointsFormatter.string(fromMicroPoints: points.availableMicroPoints)) pts")
                                .foregroundStyle(.secondary)
                        }
                    }
                }
                .accessibilityIdentifier("settings-ai-credits")

                NavigationLink("Cloud Sync") {
                    CloudSyncSettingsView()
                }
                .accessibilityIdentifier("settings-cloud-sync")

                Button {
                    showsCommunity = true
                } label: {
                    Label("Community & Portfolio", systemImage: "sparkles.rectangle.stack")
                }
                .accessibilityIdentifier("settings-community")
            }

            Section("Appearance") {
                Picker("Appearance", selection: $model.appearance) {
                    ForEach(Appearance.allCases) { appearance in
                        Text(appearance.title).tag(appearance)
                    }
                }
                .pickerStyle(.inline)
                .labelsHidden()
            }

            Section {
                Button {
                    // iOS shows the App's language choice on its Settings page.
                    if let url = URL(string: UIApplication.openSettingsURLString) {
                        openURL(url)
                    }
                } label: {
                    LabeledContent("Language", value: languageName)
                }
                .foregroundStyle(.primary)
                .accessibilityIdentifier("language-settings")
            } footer: {
                Text("ADV.JS Studio follows the language you choose for it in Settings. Dates and numbers follow your region.")
            }

            Section("Local Data") {
                NavigationLink {
                    RecentlyDeletedView()
                } label: {
                    LabeledContent("Recently Deleted", value: model.library.recentlyDeleted.count, format: .number)
                }
                Button("Clear Local Data", role: .destructive) {
                    confirmingClear = true
                }
            }

            Section("About") {
                LabeledContent("Version", value: Bundle.main.versionDescription)
                    .contentShape(.rect)
                    .onTapGesture {
                        versionTaps += 1
                        if versionTaps >= 5 { developerOptions = true }
                    }
                    .accessibilityIdentifier("app-version")
                Link(destination: URL(string: "https://advjs.org")!) {
                    Label("ADV.JS Docs", systemImage: "book")
                }
                Link(destination: URL(string: "https://github.com/YunYouJun/advjs")!) {
                    Label("GitHub", systemImage: "chevron.left.forwardslash.chevron.right")
                }
                Button {
                    showsPrivacy = true
                } label: {
                    Label("Privacy Policy", systemImage: "hand.raised")
                }
                Link(destination: URL(string: "https://github.com/YunYouJun/advjs/issues/new")!) {
                    Label("Send Feedback", systemImage: "envelope")
                }
            }

            if developerOptions {
                Section("Developer Options") {
                    NavigationLink("Debug Info") {
                        DebugInfoView()
                    }
                }
            }
        }
        .navigationTitle("Me")
        .confirmationDialog("Clear local data?", isPresented: $confirmingClear, titleVisibility: .visible) {
            Button("Clear Local Data", role: .destructive) { clearLocalData() }
        } message: {
            Text("Preferences, unsaved drafts and caches on this device are removed. Your project files are kept.")
        }
        .confirmationDialog("Sign out of YunleFun?", isPresented: $confirmingSignOut, titleVisibility: .visible) {
            Button("Sign Out", role: .destructive) {
                Task { try? await model.account.signOut() }
            }
        } message: {
            Text("Your saved local projects stay on this device.")
        }
        .alert("Local data cleared", isPresented: $cleared) {
            Button("OK", role: .cancel) {}
        }
        .sheet(isPresented: $showsPrivacy) {
            SafariView(url: URL(string: "https://studio.advjs.org/privacy")!)
                .ignoresSafeArea()
        }
        .sheet(isPresented: $showsCommunity) {
            CommunityHubView()
        }
    }

    private var languageName: String {
        let code = Bundle.main.preferredLocalizations.first ?? "en"
        return locale.localizedString(forIdentifier: code) ?? code
    }

    private func signIn() {
        isSigningIn = true
        Task {
            defer { isSigningIn = false }
            do { try await model.account.signIn() }
            catch IdentityError.cancelled {}
            catch { model.report(error) }
        }
    }

    private func clearLocalData() {
        let directories = model.library.directories
        for url in [directories.drafts, directories.staging] {
            try? FileManager.default.removeItem(at: url)
        }
        if let domain = Bundle.main.bundleIdentifier {
            UserDefaults.standard.removePersistentDomain(forName: domain)
        }
        model.appearance = .system
        developerOptions = false
        try? directories.prepare()
        cleared = true
    }
}

/// Redacted diagnostics for bug reports (S11).
struct DebugInfoView: View {
    @Environment(AppModel.self) private var model
    @State private var engineInfo: EngineInfo?
    @State private var copied = false

    var body: some View {
        Form {
            Section {
                ForEach(lines, id: \.0) { line in
                    LabeledContent(line.0, value: line.1)
                }
            } footer: {
                Text("Contains no project names, file contents or account data.")
            }
            Button("Copy Debug Info") {
                UIPasteboard.general.string = lines.map { "\($0.0): \($0.1)" }.joined(separator: "\n")
                copied = true
            }
        }
        .navigationTitle("Debug Info")
        .task {
            _ = try? await model.library.engine.start()
            engineInfo = await model.library.engine.info
        }
        .alert("Copied to clipboard", isPresented: $copied) {
            Button("OK", role: .cancel) {}
        }
    }

    private var lines: [(String, String)] {
        [
            ("App", Bundle.main.versionDescription),
            ("System", "\(UIDevice.current.systemName) \(UIDevice.current.systemVersion)"),
            ("Device", UIDevice.current.model),
            ("Locale", Locale.current.identifier),
            ("Engine API", engineInfo.map { "v\($0.apiVersion), \($0.operations.count) operations" } ?? "—"),
            ("Plugins", engineInfo.map { $0.plugins.sorted { $0.key < $1.key }.map { "\($0.key)@\($0.value)" }.joined(separator: ", ") } ?? "—"),
            ("Projects", "\(model.library.projects.count)"),
        ]
    }
}

struct SafariView: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> SFSafariViewController {
        SFSafariViewController(url: url)
    }

    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}
}

extension Bundle {
    /// "1.0 (12)".
    var versionDescription: String {
        let version = object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "—"
        let build = object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "—"
        return "\(version) (\(build))"
    }
}
