import StudioKit
import StudioUI
import SwiftUI
import UIKit
import YunleAccountUI
import YunleAuth
import YunleSupportUI

/// Account detail page reusing `YunleAccountUI` header and self-service deletion flow.
struct StudioAccountDetailView: View {
    let profile: AccountProfile

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    @State private var confirmingSignOut = false
    @State private var isDeletionPresented = false
    @State private var isWorking = false
    @State private var didCopyUID = false
    @State private var copyResetTask: Task<Void, Never>?

    var body: some View {
        let activeProfile = model.account.profile ?? profile
        let isLocal = model.account.studioLibrary?.isLocal == true
        List {
            Section {
                YunleAccountHeaderView(
                    displayName: activeProfile.displayName,
                    subtitle: isLocal ? String(localized: "Local Studio Server") : String(localized: "YunleFun Account"),
                    avatarURL: YunleAccountAvatar.validatedAvatarURL(
                        activeProfile.avatarURL?.absoluteString,
                        allowLoopbackHTTP: isLocal
                    ),
                    avatarSize: 76,
                    isBusy: isWorking || model.account.state == .signingIn,
                    fallbackSymbol: "person.fill",
                    fallbackColor: StudioTheme.brand
                ) {
                    Button {
                        copyUID(activeProfile.uid)
                    } label: {
                        HStack(spacing: 5) {
                            Text(didCopyUID ? String(localized: "UID Copied") : "UID: \(activeProfile.uid)")
                                .font(.caption.monospacedDigit())
                            Image(systemName: didCopyUID ? "checkmark" : "doc.on.doc")
                                .font(.caption2)
                        }
                        .foregroundStyle(didCopyUID ? StudioTheme.success : .secondary)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(.secondary.opacity(0.12), in: Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Copy User UID")
                }
            }
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 4, trailing: 16))

            Section("Profile & Sync") {
                Button {
                    refreshProfile()
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "arrow.clockwise", color: StudioTheme.brand)
                        Text("Refresh Profile")
                            .foregroundStyle(.primary)
                        Spacer()
                        if isWorking {
                            ProgressView()
                                .controlSize(.small)
                        }
                    }
                }
                .foregroundStyle(.primary)
                .disabled(isWorking)
                .accessibilityIdentifier("account-refresh-profile")

                NavigationLink {
                    CloudSyncSettingsView()
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "icloud.fill", color: .blue)
                        Text("Cloud Sync")
                            .foregroundStyle(.primary)
                    }
                }
                .accessibilityIdentifier("account-cloud-sync")
            }

            Section("Account Management") {
                Button {
                    switchAccount()
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "person.2.fill", color: StudioTheme.brand)
                        Text("Switch Account")
                            .foregroundStyle(.primary)
                    }
                }
                .foregroundStyle(.primary)
                .disabled(isWorking)
                .accessibilityIdentifier("account-switch")

                Button {
                    openURL(URL(string: "https://www.yunle.fun/account")!)
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "person.crop.circle.badge.checkmark", color: .teal)
                        Text("Manage Account & Security")
                            .foregroundStyle(.primary)
                        Spacer()
                        SettingsExternalLinkTrailing()
                    }
                }
                .foregroundStyle(.primary)

                if model.account.accountClient != nil {
                    Button {
                        isDeletionPresented = true
                    } label: {
                        HStack(spacing: 12) {
                            SettingsIconBadge(systemImage: "person.crop.circle.badge.xmark", color: StudioTheme.danger)
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Delete Account")
                                    .foregroundStyle(StudioTheme.danger)
                                Text(isLocal ? "Delete account on the local server" : "Permanently delete your YunleFun account (30-day grace period)")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            Image(systemName: "chevron.right")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(.tertiary)
                        }
                    }
                    .foregroundStyle(.primary)
                    .disabled(isWorking)
                    .accessibilityIdentifier("account-delete")
                }
            }

            Section {
                Button(role: .destructive) {
                    confirmingSignOut = true
                } label: {
                    Text("Sign Out")
                        .frame(maxWidth: .infinity)
                }
                .disabled(isWorking)
                .accessibilityIdentifier("account-sign-out")
            } footer: {
                Text("Your saved local projects stay on this device.")
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle(isLocal ? "Local Studio Server" : "YunleFun Account")
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog("Sign out of YunleFun?", isPresented: $confirmingSignOut, titleVisibility: .visible) {
            Button("Sign Out", role: .destructive) {
                Task {
                    try? await model.account.signOut()
                    dismiss()
                }
            }
        } message: {
            Text("Your saved local projects stay on this device.")
        }
        .sheet(isPresented: $isDeletionPresented) {
            if let client = model.account.accountClient {
                NavigationStack {
                    YunleAccountDeletionView(
                        client: client,
                        configuration: YunleAccountDeletionConfiguration(
                            appName: "ADV.JS Studio",
                            currentUID: activeProfile.uid,
                            displayName: activeProfile.displayName,
                            localDataNote: String(localized: "Your local projects stored on this device will not be automatically deleted and remain available offline.")
                        ),
                        onSignOutInstead: {
                            isDeletionPresented = false
                            confirmingSignOut = true
                        },
                        onDeletionSubmitted: { _ in
                            isDeletionPresented = false
                            Task {
                                try? await model.account.signOut()
                                dismiss()
                            }
                        }
                    )
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Cancel") {
                                isDeletionPresented = false
                            }
                        }
                    }
                }
            }
        }
        .onChange(of: model.account.isSignedIn) { _, signedIn in
            if !signedIn {
                isDeletionPresented = false
                dismiss()
            }
        }
        .onDisappear {
            copyResetTask?.cancel()
        }
    }

    private func refreshProfile() {
        isWorking = true
        Task {
            defer { isWorking = false }
            do { try await model.account.refreshProfile() }
            catch { model.report(error) }
        }
    }

    private func switchAccount() {
        isWorking = true
        Task {
            defer { isWorking = false }
            do { try await model.account.signIn(switchAccount: true) }
            catch IdentityError.cancelled {}
            catch { model.report(error) }
        }
    }

    private func copyUID(_ uid: String) {
        UIPasteboard.general.string = uid
        copyResetTask?.cancel()
        withAnimation(.snappy) {
            didCopyUID = true
        }
        copyResetTask = Task { @MainActor in
            try? await Task.sleep(for: .seconds(1.8))
            guard !Task.isCancelled else { return }
            withAnimation(.snappy) {
                didCopyUID = false
            }
        }
    }
}
