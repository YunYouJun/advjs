import StudioKit
import StudioUI
import SwiftUI

enum PointsFormatter {
    static func string(fromMicroPoints value: Int) -> String {
        (Double(value) / 1_000.0)
            .formatted(.number.precision(.fractionLength(0 ... 3)))
    }
}

/// Read-only AI Service status & micro-points display (I04, App Review 3.1.1 compliant: no purchase links or flows).
struct AICreditsView: View {
    @Environment(AppModel.self) private var model

    private var account: AccountController { model.account }

    var body: some View {
        Form {
            Section("Service Status") {
                LabeledContent("Connectivity") {
                    Label(
                        account.isOnline ? "Online" : "Offline",
                        systemImage: account.isOnline ? "wifi" : "wifi.slash"
                    )
                    .foregroundStyle(account.isOnline ? .secondary : StudioTheme.gold)
                }
                LabeledContent("Managed AI") {
                    if account.isSignedIn {
                        Text(account.isOnline ? "Available" : "Waiting for Network")
                            .foregroundStyle(.secondary)
                    }
                    else {
                        Text("Sign In Required")
                            .foregroundStyle(.secondary)
                    }
                }
                if let active = model.agent.activeTask {
                    LabeledContent("Active Task", value: active.capability.rawValue)
                }
            }

            Section {
                if let points = account.points {
                    LabeledContent("Available Points", value: PointsFormatter.string(fromMicroPoints: points.availableMicroPoints))
                        .accessibilityIdentifier("ai-points-available")
                    LabeledContent("Reserved Points", value: PointsFormatter.string(fromMicroPoints: points.reservedMicroPoints))
                        .accessibilityIdentifier("ai-points-reserved")
                    LabeledContent("Charged Points", value: PointsFormatter.string(fromMicroPoints: points.chargedMicroPoints))
                        .accessibilityIdentifier("ai-points-charged")
                }
                else if account.isSignedIn {
                    LabeledContent("Available Points", value: account.isRefreshingPoints ? "Loading…" : "Unavailable")
                        .accessibilityIdentifier("ai-points-available")
                }
                else {
                    Text("Sign in with your YunleFun account to view your points balance.")
                        .foregroundStyle(.secondary)
                }

                Button("Refresh Balance") {
                    Task { await account.refreshPoints() }
                }
                .disabled(!account.isSignedIn || account.isRefreshingPoints)
                .accessibilityIdentifier("ai-refresh-balance")
            } header: {
                Text("Points Balance")
            } footer: {
                Text("Points balances are shown here for reference only. In-app purchases are not offered in this version.")
            }
        }
        .navigationTitle("AI Service & Credits")
        .task {
            if account.isSignedIn, account.points == nil {
                await account.refreshPoints()
            }
        }
    }
}

/// Cloud working-copy management (`S05`, `W13`) inside Settings -> Me.
struct CloudSyncSettingsView: View {
    @Environment(AppModel.self) private var model
    @State private var projects: [CloudProjectSummary] = []
    @State private var healthStatus: String?
    @State private var isWorking = false
    @State private var downloadedMessage: String?

    var body: some View {
        Form {
            Section("Service") {
                Button("Test Cloud Connection") {
                    run {
                        let health = try await model.account.cloudSync.testConnection()
                        if let library = model.account.studioLibrary {
                            healthStatus = library.isLocal
                                ? String(localized: "Local Studio Server")
                                : String(localized: "YunleFun Private Storage")
                        }
                        else {
                            let bucket = health.bucket ?? "advjs"
                            let region = health.region ?? "ap-shanghai"
                            healthStatus = "\(bucket) (\(region))"
                        }
                    }
                }
                .disabled(!model.account.isSignedIn || isWorking)
                .accessibilityIdentifier("cloud-test-connection")

                if let healthStatus {
                    LabeledContent("Storage", value: healthStatus)
                        .accessibilityIdentifier("cloud-health-status")
                }
            }

            Section {
                if !model.account.isSignedIn {
                    Text("Sign in with your YunleFun account to list and download cloud projects.")
                        .foregroundStyle(.secondary)
                }
                else if isWorking, projects.isEmpty {
                    ProgressView()
                }
                else if projects.isEmpty {
                    ContentUnavailableView(
                        "No Cloud Projects",
                        systemImage: "icloud",
                        description: model.account.studioLibrary != nil
                            ? Text("Sync a project from Web Studio to see it here.")
                            : Text("Sync a local project to back it up to CloudBase storage.")
                    )
                }
                else {
                    ForEach(projects) { project in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(project.slug)
                                    .font(.body)
                                HStack(spacing: 8) {
                                    Text("\(project.fileCount, format: .number) files")
                                    if let date = project.updatedAt {
                                        Text(date, format: .dateTime.month().day().hour().minute())
                                    }
                                }
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            }
                            Spacer()
                            Button("Download Copy") {
                                run {
                                    let record = try await model.account.cloudSync.downloadWorkingCopy(
                                        remoteSlug: project.slug,
                                        into: model.library
                                    )
                                    downloadedMessage = record.name
                                }
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                            .disabled(isWorking)
                            .accessibilityIdentifier("cloud-download-\(project.slug)")
                        }
                    }
                }
            } header: {
                Text("Cloud Projects")
            } footer: {
                Text("Downloaded working copies automatically enable upload on save and check for cloud conflicts.")
            }
        }
        .navigationTitle("Cloud Sync")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button("Refresh", systemImage: "arrow.clockwise") {
                    Task { await reloadProjects() }
                }
                .disabled(!model.account.isSignedIn || isWorking)
            }
        }
        .task {
            if model.account.isSignedIn {
                await reloadProjects()
            }
        }
        .alert("Downloaded Working Copy", isPresented: Binding(get: { downloadedMessage != nil }, set: { if !$0 { downloadedMessage = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(downloadedMessage ?? "")
        }
    }

    private func reloadProjects() async {
        isWorking = true
        defer { isWorking = false }
        do {
            projects = try await model.account.cloudSync.listCloudProjects()
        }
        catch {
            model.report(error)
        }
    }

    private func run(_ operation: @escaping () async throws -> Void) {
        isWorking = true
        Task {
            defer { isWorking = false }
            do {
                try await operation()
            }
            catch {
                model.report(error)
            }
        }
    }
}
