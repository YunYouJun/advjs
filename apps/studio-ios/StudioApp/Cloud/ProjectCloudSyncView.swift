import StudioKit
import StudioUI
import SwiftUI

struct ProjectCloudSyncView: View {
    let session: ProjectSession

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var remoteSlug = ""
    @State private var autoUploadOnSave = false
    @State private var isSyncing = false
    @State private var report: CloudSyncReport?
    @State private var conflicts: [CloudConflictItem] = []
    @State private var choices: [String: CloudConflictChoice] = [:]

    var body: some View {
        NavigationStack {
            Form {
                if !model.account.isSignedIn {
                    Section {
                        Text("Sign in with YunleFun in Me -> Account to sync this project.")
                            .foregroundStyle(.secondary)
                    }
                }
                else {
                    Section("Cloud Target") {
                        TextField("Remote Slug", text: $remoteSlug)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .accessibilityIdentifier("cloud-sync-slug")
                        Toggle("Auto-upload on Save", isOn: $autoUploadOnSave)
                            .onChange(of: autoUploadOnSave) { _, enabled in
                                persistBaselineAutoUpload(enabled)
                            }
                            .accessibilityIdentifier("cloud-auto-upload-toggle")
                        Button {
                            runSync()
                        } label: {
                            if isSyncing {
                                ProgressView()
                            }
                            else {
                                Label("Sync Now", systemImage: "icloud.and.arrow.up.and.down")
                            }
                        }
                        .disabled(isSyncing || remoteSlug.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                        .accessibilityIdentifier("cloud-sync-now")
                    }

                    if let report {
                        Section("Last Sync") {
                            LabeledContent("Uploaded", value: report.uploaded, format: .number)
                                .accessibilityIdentifier("cloud-sync-uploaded")
                            LabeledContent("Downloaded", value: report.downloaded, format: .number)
                                .accessibilityIdentifier("cloud-sync-downloaded")
                            if !report.failedPaths.isEmpty {
                                Text("Skipped or failed: \(report.failedPaths.joined(separator: ", "))")
                                    .font(.caption)
                                    .foregroundStyle(StudioTheme.danger)
                            }
                        }
                    }

                    if !conflicts.isEmpty {
                        Section("Resolve Conflicts") {
                            ForEach(conflicts) { item in
                                VStack(alignment: .leading, spacing: 8) {
                                    Text(item.path)
                                        .font(.caption.monospaced())
                                    if !item.isBinary {
                                        Text("Local: \(item.localContent.prefix(120))")
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                        Text("Cloud: \(item.cloudContent.prefix(120))")
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                    }
                                    Picker("Resolution", selection: Binding(
                                        get: { choices[item.path] ?? .keepLocal },
                                        set: { choices[item.path] = $0 }
                                    )) {
                                        Text("Keep Local").tag(CloudConflictChoice.keepLocal)
                                        Text("Keep Cloud").tag(CloudConflictChoice.keepCloud)
                                        Text("Skip").tag(CloudConflictChoice.skip)
                                    }
                                    .pickerStyle(.segmented)
                                    .accessibilityIdentifier("cloud-conflict-picker-\(item.path)")
                                }
                                .padding(.vertical, 4)
                            }
                            Button("Apply Conflict Resolutions") {
                                resolveAllConflicts()
                            }
                            .buttonStyle(.borderedProminent)
                            .disabled(isSyncing)
                            .accessibilityIdentifier("cloud-sync-resolve")
                        }
                    }
                }
            }
            .navigationTitle("Cloud Sync")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                        .accessibilityIdentifier("cloud-sync-done")
                }
            }
            .onAppear {
                if let baseline = model.account.cloudSync.baseline(for: session.id) {
                    remoteSlug = baseline.remoteProjectSlug
                    autoUploadOnSave = baseline.autoUploadOnSave
                }
                else {
                    remoteSlug = CloudSyncEngine.sanitizedRemoteSlug(from: session.name)
                }
            }
        }
    }

    private func persistBaselineAutoUpload(_ enabled: Bool) {
        let slug = CloudSyncEngine.sanitizedRemoteSlug(from: remoteSlug.isEmpty ? session.name : remoteSlug)
        let existing = model.account.cloudSync.baseline(for: session.id)
        try? model.account.cloudSync.saveBaseline(
            CloudSyncBaseline(
                remoteProjectSlug: slug,
                lastSyncedAtMs: existing?.lastSyncedAtMs,
                autoUploadOnSave: enabled
            ),
            for: session.id
        )
    }

    private func runSync() {
        isSyncing = true
        let slug = CloudSyncEngine.sanitizedRemoteSlug(from: remoteSlug)
        remoteSlug = slug
        Task {
            defer { isSyncing = false }
            do {
                let result = try await model.account.cloudSync.sync(session: session, remoteSlug: slug)
                report = result
                conflicts = result.conflicts
                for item in result.conflicts where choices[item.path] == nil {
                    choices[item.path] = .keepLocal
                }
            }
            catch {
                model.report(error)
            }
        }
    }

    private func resolveAllConflicts() {
        isSyncing = true
        let slug = CloudSyncEngine.sanitizedRemoteSlug(from: remoteSlug)
        var map: [CloudConflictItem: CloudConflictChoice] = [:]
        for item in conflicts {
            map[item] = choices[item.path] ?? .keepLocal
        }
        Task {
            defer { isSyncing = false }
            do {
                _ = try await model.account.cloudSync.resolveConflicts(
                    session: session,
                    remoteSlug: slug,
                    resolutions: map
                )
                conflicts.removeAll { map[$0] != .skip }
            }
            catch {
                model.report(error)
            }
        }
    }
}
