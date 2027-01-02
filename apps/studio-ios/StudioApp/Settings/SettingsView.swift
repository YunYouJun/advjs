import SafariServices
import StudioKit
import StudioUI
import SwiftUI
import YunleAccountUI
import YunleSupportUI

/// The Me tab: account summary, cloud/AI, preferences, support, and about.
struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @Environment(\.locale) private var locale
    @State private var confirmingClear = false
    @State private var cleared = false
    @State private var isSigningIn = false
    @State private var showsCommunity = false
    @AppStorage("developerOptions") private var developerOptions = false

    var body: some View {
        @Bindable var model = model
        List {
            accountSection

            Section("Cloud & AI") {
                NavigationLink {
                    AICreditsView()
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "sparkles", color: StudioTheme.brand)
                        Text("AI Service & Credits")
                            .foregroundStyle(.primary)
                        Spacer()
                        if let points = model.account.points {
                            Text("\(PointsFormatter.string(fromMicroPoints: points.availableMicroPoints)) pts")
                                .font(.subheadline)
                                .monospacedDigit()
                                .foregroundStyle(.secondary)
                        }
                    }
                }
                .accessibilityIdentifier("settings-ai-credits")

                NavigationLink {
                    CloudSyncSettingsView()
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "icloud.fill", color: .blue)
                        Text("Cloud Sync")
                            .foregroundStyle(.primary)
                    }
                }
                .accessibilityIdentifier("settings-cloud-sync")

                Button {
                    showsCommunity = true
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "sparkles.rectangle.stack", color: .indigo)
                        Text("Community & Portfolio")
                            .foregroundStyle(.primary)
                    }
                }
                .foregroundStyle(.primary)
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
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "globe", color: .teal)
                        Text("Language")
                            .foregroundStyle(.primary)
                        Spacer()
                        Text(languageName)
                            .foregroundStyle(.secondary)
                        SettingsExternalLinkTrailing()
                    }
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
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "trash.fill", color: .orange)
                        Text("Recently Deleted")
                            .foregroundStyle(.primary)
                        Spacer()
                        Text(model.library.recentlyDeleted.count, format: .number)
                            .monospacedDigit()
                            .foregroundStyle(.secondary)
                    }
                }
                Button(role: .destructive) {
                    confirmingClear = true
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "eraser.fill", color: .red)
                        Text("Clear Local Data")
                    }
                }
            }

            Section {
                NavigationLink {
                    StudioSupportView()
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "exclamationmark.bubble.fill", color: StudioTheme.brand)
                        Text("Support & Feedback")
                            .foregroundStyle(.primary)
                    }
                }
                .accessibilityIdentifier("settings-feedback")

                NavigationLink {
                    StudioAboutView(developerOptions: $developerOptions)
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "info.circle.fill", color: Color(.systemGray))
                        Text("About")
                            .foregroundStyle(.primary)
                        Spacer()
                        Text(Bundle.main.versionDescription)
                            .font(.subheadline)
                            .monospacedDigit()
                            .foregroundStyle(.secondary)
                    }
                }
                .accessibilityIdentifier("settings-about")
            }

            if developerOptions {
                Section("Developer Options") {
                    NavigationLink {
                        DebugInfoView()
                    } label: {
                        HStack(spacing: 12) {
                            SettingsIconBadge(systemImage: "ant.fill", color: .purple)
                            Text("Debug Info")
                                .foregroundStyle(.primary)
                        }
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle("Me")
        .confirmationDialog("Clear local data?", isPresented: $confirmingClear, titleVisibility: .visible) {
            Button("Clear Local Data", role: .destructive) { clearLocalData() }
        } message: {
            Text("Preferences, unsaved drafts and caches on this device are removed. Your project files are kept.")
        }
        .alert("Local data cleared", isPresented: $cleared) {
            Button("OK", role: .cancel) {}
        }
        .sheet(isPresented: $showsCommunity) {
            CommunityHubView()
        }
    }

    @ViewBuilder
    private var accountSection: some View {
        let isLocal = model.account.studioLibrary?.isLocal == true
        Section {
            switch model.account.state {
            case .signedOut:
                Button {
                    signIn()
                } label: {
                    YunleAccountSummaryRow(
                        title: String(localized: "Sign In with YunleFun"),
                        subtitle: String(localized: "Sync personal characters and private scene assets"),
                        isAuthenticated: false,
                        isBusy: isSigningIn,
                        fallbackSymbol: "person.crop.circle.fill",
                        fallbackColor: StudioTheme.brand
                    )
                }
                .foregroundStyle(.primary)
                .disabled(isSigningIn)
                .accessibilityIdentifier("account-sign-in")

            case .signingIn:
                YunleAccountSummaryRow(
                    title: String(localized: "Signing in with YunleFun…"),
                    subtitle: String(localized: "Complete sign-in in the browser sheet"),
                    isAuthenticated: false,
                    isBusy: true,
                    fallbackSymbol: "person.crop.circle.fill",
                    fallbackColor: StudioTheme.brand
                )

            case .signedIn(let profile):
                NavigationLink {
                    StudioAccountDetailView(profile: profile)
                } label: {
                    YunleAccountSummaryRow(
                        title: profile.displayName,
                        subtitle: profile.uid,
                        avatarURL: YunleAccountAvatar.validatedAvatarURL(
                            profile.avatarURL?.absoluteString,
                            allowLoopbackHTTP: isLocal
                        ),
                        isAuthenticated: true,
                        fallbackSymbol: "person.fill",
                        fallbackColor: StudioTheme.brand
                    )
                }
                .accessibilityIdentifier("account-display-name")

            case .expired(let reason):
                SettingsSectionNoticeRow(
                    systemImage: "exclamationmark.triangle.fill",
                    text: reason ?? String(localized: "Your session expired."),
                    color: StudioTheme.gold
                )
                Button {
                    signIn()
                } label: {
                    YunleAccountSummaryRow(
                        title: String(localized: "Sign In Again"),
                        subtitle: String(localized: "Reconnect your YunleFun account"),
                        isAuthenticated: false,
                        isBusy: isSigningIn,
                        fallbackSymbol: "exclamationmark.icloud.fill",
                        fallbackColor: StudioTheme.gold
                    )
                }
                .foregroundStyle(.primary)
                .disabled(isSigningIn)
                .accessibilityIdentifier("account-sign-in-again")
            }
        } footer: {
            if case .signedOut = model.account.state {
                Text("All local project authoring and offline playtesting remain available without signing in.")
            }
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
