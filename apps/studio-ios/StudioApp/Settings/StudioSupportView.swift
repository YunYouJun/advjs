import StudioKit
import StudioUI
import SwiftUI
import YunleDiagnostics
import YunleFeedback
import YunleSupportUI

/// Support & feedback hub reusing `YunleFeedbackView`, `SupportBrowser`, and `TestFlightFeedbackSection`.
struct StudioSupportView: View {
    @State private var isTestFlight = false
    @State private var showsSupportBrowser = false
    @State private var openedAt = Date()

    private let webConfig = SupportConfiguration(productID: "advjs", appName: "ADV.JS Studio")
    private let feedbackConfig = YunleSupport.configure(product: "advjs", appName: "ADV.JS Studio")

    var body: some View {
        List {
            Section("In-App Support") {
                if let feedbackConfig {
                    NavigationLink {
                        YunleFeedbackView(feedbackConfig) {
                            let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
                            let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "1"
                            return FeedbackDiagnostics(
                                version: version,
                                build: build,
                                events: [.init(code: "feedback.opened", time: Int64(openedAt.timeIntervalSince1970 * 1000))],
                                allowed: ["feedback.opened"]
                            )
                        }
                    } label: {
                        HStack(spacing: 12) {
                            SettingsIconBadge(systemImage: "exclamationmark.bubble.fill", color: StudioTheme.brand)
                            Text("Send Feedback")
                                .foregroundStyle(.primary)
                        }
                    }
                    .accessibilityIdentifier("support-send-feedback")
                }

                Button {
                    showsSupportBrowser = true
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "lifepreserver.fill", color: .teal)
                        Text("Support Center")
                            .foregroundStyle(.primary)
                        Spacer()
                        SettingsExternalLinkTrailing()
                    }
                }
                .foregroundStyle(.primary)
                .accessibilityIdentifier("support-center-browser")
            }

            TestFlightFeedbackSection(appName: "ADV.JS Studio", isTestFlight: isTestFlight)

            Section("Developer Resources") {
                Link(destination: URL(string: "https://github.com/YunYouJun/advjs/issues/new")!) {
                    SupportAboutLabel(String(localized: "GitHub Issues"), subtitle: "", icon: .brand(.github))
                }
                .foregroundStyle(.primary)

                Link(destination: URL(string: "https://advjs.org")!) {
                    HStack(spacing: 12) {
                        SettingsIconBadge(systemImage: "book.fill", color: .blue)
                        Text("ADV.JS Docs")
                            .foregroundStyle(.primary)
                        Spacer()
                        SettingsExternalLinkTrailing()
                    }
                }
                .foregroundStyle(.primary)
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle("Support & Feedback")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            openedAt = .now
        }
        .task {
            isTestFlight = await TestFlightDistribution.current()
        }
        .sheet(isPresented: $showsSupportBrowser) {
            SupportBrowser(configuration: webConfig, destination: .feedback)
        }
    }
}
