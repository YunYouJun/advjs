import StudioKit
import StudioUI
import SwiftUI
import UIKit
import YunleSupportUI

/// About page reusing `YunleSupportUI` app catalog and social sections.
struct StudioAboutView: View {
    @Binding var developerOptions: Bool

    @Environment(\.openURL) private var openURL
    @State private var showsPrivacy = false
    @State private var versionTaps = 0
    @State private var copiedOfficialAccount: String?

    var body: some View {
        List {
            Section("ADV.JS Studio") {
                LabeledContent {
                    Text(Bundle.main.versionDescription)
                        .monospacedDigit()
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "info.circle.fill", color: Color(.systemGray))
                        Text("Version")
                    }
                }
                .contentShape(.rect)
                .onTapGesture {
                    versionTaps += 1
                    if versionTaps >= 5 {
                        developerOptions = true
                    }
                }
                .accessibilityIdentifier("app-version")

                Button {
                    openURL(URL(string: "https://studio.advjs.org")!)
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "globe", color: .teal)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Web Studio")
                                .foregroundStyle(.primary)
                            Text("studio.advjs.org")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        SettingsExternalLinkTrailing()
                    }
                }
                .foregroundStyle(.primary)

                Button {
                    openURL(URL(string: "https://advjs.org")!)
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "book.fill", color: .blue)
                        Text("ADV.JS Docs")
                            .foregroundStyle(.primary)
                        Spacer()
                        SettingsExternalLinkTrailing()
                    }
                }
                .foregroundStyle(.primary)

                Link(destination: URL(string: "https://github.com/YunYouJun/advjs")!) {
                    SupportAboutLabel(String(localized: "GitHub"), subtitle: "", icon: .brand(.github))
                }
                .foregroundStyle(.primary)

                Button {
                    showsPrivacy = true
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "hand.raised.fill", color: StudioTheme.brand)
                        Text("Privacy Policy")
                            .foregroundStyle(.primary)
                        Spacer()
                        SettingsExternalLinkTrailing()
                    }
                }
                .foregroundStyle(.primary)
            }

            SupportAppsSection(
                currentProductID: "advjs",
                sectionTitle: String(localized: "YunleFun Apps")
            ) { url in
                openURL(url)
            }

            SupportSocialSection(
                openWebsite: { url in openURL(url) },
                copyOfficialAccount: { name in
                    UIPasteboard.general.string = name
                    withAnimation(.snappy) {
                        copiedOfficialAccount = name
                    }
                }
            )

            if let copiedOfficialAccount {
                Section {
                    SettingsSectionNoticeRow(
                        systemImage: "checkmark.circle.fill",
                        text: String(localized: "Copied “\(copiedOfficialAccount)”. Search for it in WeChat."),
                        color: StudioTheme.success
                    )
                }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle("About")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $showsPrivacy) {
            SafariView(url: URL(string: "https://studio.advjs.org/privacy")!)
                .ignoresSafeArea()
        }
    }
}
