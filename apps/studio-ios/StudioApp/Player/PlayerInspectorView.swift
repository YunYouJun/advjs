import StudioKit
import SwiftUI

struct PlayerInspectorView: View {
    let session: PlayerSession

    @Environment(\.dismiss) private var dismiss
    @State private var inspector: PlayerInspectorSnapshot?
    @State private var loading = true
    @State private var alert: StudioAlert?
    @State private var exportedReport: ExportedPackage?

    var body: some View {
        NavigationStack {
            List {
                if let inspector {
                    positionAndStageSection(inspector)
                    variablesSection(inspector)
                    if !inspector.choices.isEmpty {
                        choicesSection(inspector)
                    }
                    traceSection(inspector)
                    diagnosticsSection(inspector)
                }
                else if loading {
                    ProgressView()
                }
                else {
                    ContentUnavailableView("Inspector Unavailable", systemImage: "magnifyingglass")
                }
            }
            .navigationTitle("Inspector")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                }
                ToolbarItemGroup(placement: .primaryAction) {
                    Button("Refresh", systemImage: "arrow.clockwise") {
                        Task { await refresh() }
                    }
                    .accessibilityIdentifier("inspector-refresh")
                    Button("Share Debug Report", systemImage: "square.and.arrow.up") {
                        exportReport()
                    }
                    .disabled(inspector == nil)
                    .accessibilityIdentifier("inspector-export")
                }
            }
            .task { await refresh() }
            .sheet(item: $exportedReport) { report in
                ShareSheet(items: [report.url])
                    .presentationDetents([.medium, .large])
            }
            .alert(item: $alert) { item in
                Alert(title: Text("Inspector"), message: Text(item.message))
            }
        }
    }

    private func positionAndStageSection(_ inspector: PlayerInspectorSnapshot) -> some View {
        Section("Position & Stage") {
            LabeledContent("Chapter", value: inspector.chapterTitle ?? inspector.cursor.chapterId)
                .accessibilityIdentifier("inspector-chapter")
            LabeledContent("Node", value: inspector.nodeKind.map { "\(inspector.cursor.nodeId) (\($0))" } ?? inspector.cursor.nodeId)
                .accessibilityIdentifier("inspector-node")
            if let location = session.launch.build.sourceMap.nodes?["\(inspector.cursor.chapterId)#\(inspector.cursor.nodeId)"] {
                LabeledContent("Source", value: location.display)
            }
            LabeledContent("Checkpoints", value: inspector.checkpointsCount, format: .number)
            if !inspector.stage.background.isEmpty {
                LabeledContent("Background", value: inspector.stage.background)
            }
            if !inspector.stage.cg.isEmpty {
                LabeledContent("CG", value: inspector.stage.cg)
            }
            if let bgm = inspector.stage.bgm, !bgm.isEmpty {
                LabeledContent("BGM", value: bgm)
            }
            if let activity = inspector.stage.activeActivity, !activity.isEmpty {
                LabeledContent("Activity", value: activity)
            }
            ForEach(inspector.stage.tachies.keys.sorted(), id: \.self) { character in
                LabeledContent(character, value: inspector.stage.tachies[character] ?? "")
            }
        }
    }

    private func variablesSection(_ inspector: PlayerInspectorSnapshot) -> some View {
        Section("Variables") {
            if inspector.variables.isEmpty {
                Text("No variables set")
                    .foregroundStyle(.secondary)
            }
            else {
                ForEach(inspector.variables.keys.sorted(), id: \.self) { key in
                    LabeledContent(key) {
                        Text(formatValue(inspector.variables[key] ?? .null))
                            .font(.caption.monospaced())
                            .textSelection(.enabled)
                    }
                }
            }
        }
    }

    private func choicesSection(_ inspector: PlayerInspectorSnapshot) -> some View {
        Section("Choices") {
            ForEach(Array(inspector.choices.enumerated()), id: \.offset) { _, choice in
                LabeledContent(choice.text, value: choice.id)
            }
        }
    }

    private func traceSection(_ inspector: PlayerInspectorSnapshot) -> some View {
        Section("Execution Trace") {
            if inspector.trace.isEmpty {
                Text("No trace events recorded")
                    .foregroundStyle(.secondary)
            }
            else {
                ForEach(Array(inspector.trace.reversed().enumerated()), id: \.offset) { _, entry in
                    let key = "\(entry.chapterId)#\(entry.nodeId)"
                    let source = session.launch.build.sourceMap.nodes?[key]?.display
                    VStack(alignment: .leading, spacing: 2) {
                        HStack {
                            Text(key)
                                .font(.caption.monospaced())
                            if let kind = entry.kind {
                                Text(kind)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            Text(Date(timeIntervalSince1970: entry.timestamp / 1000), format: .dateTime.hour().minute().second())
                                .font(.caption2.monospacedDigit())
                                .foregroundStyle(.secondary)
                        }
                        if let source {
                            Text(source)
                                .font(.caption2.monospaced())
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }
    }

    private func diagnosticsSection(_ inspector: PlayerInspectorSnapshot) -> some View {
        Section("Diagnostics") {
            let compilerIssues = session.launch.build.diagnostics
            if inspector.diagnostics.isEmpty && compilerIssues.isEmpty {
                Text("No Problems Found")
                    .foregroundStyle(.secondary)
            }
            else {
                ForEach(Array(inspector.diagnostics.enumerated()), id: \.offset) { _, item in
                    IssueRow(isError: item.severity == "error", message: item.message, location: item.code)
                }
                ForEach(Array(compilerIssues.enumerated()), id: \.offset) { _, item in
                    IssueRow(isError: item.severity == .error, message: item.message, location: item.location?.display ?? item.code)
                }
            }
        }
    }

    private func refresh() async {
        loading = true
        defer { loading = false }
        do {
            inspector = try await session.requestInspector()
        }
        catch {
            alert = StudioAlert(error)
        }
    }

    private func exportReport() {
        guard let inspector else { return }
        do {
            struct DebugReport: Encodable {
                let projectName: String
                let exportedAt: Date
                let buildDiagnostics: [EngineDiagnostic]
                let runtime: PlayerInspectorSnapshot
            }
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
            encoder.dateEncodingStrategy = .iso8601
            let payload = DebugReport(
                projectName: session.launch.projectName,
                exportedAt: .now,
                buildDiagnostics: session.launch.build.diagnostics,
                runtime: inspector
            )
            let data = try encoder.encode(payload)
            let safeName = session.launch.projectName
                .lowercased()
                .replacingOccurrences(of: " ", with: "-")
                .filter { $0.isLetter || $0.isNumber || $0 == "-" }
            let prefix = safeName.isEmpty ? "advjs" : safeName
            let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            let url = directory.appending(path: "\(prefix)-debug-report.json")
            try data.write(to: url, options: .atomic)
            exportedReport = ExportedPackage(url: url)
        }
        catch {
            alert = StudioAlert(error)
        }
    }

    private func formatValue(_ value: ContentValue) -> String {
        switch value {
        case .string(let text): return text
        case .number(let number): return number.formatted(.number.grouping(.never))
        case .bool(let flag): return flag ? "true" : "false"
        case .null: return "null"
        case .array(let items):
            return "[\(items.map(formatValue).joined(separator: ", "))]"
        case .object(let dict):
            let pairs = dict.keys.sorted().map { "\($0): \(formatValue(dict[$0] ?? .null))" }
            return "{\(pairs.joined(separator: ", "))}"
        }
    }
}
