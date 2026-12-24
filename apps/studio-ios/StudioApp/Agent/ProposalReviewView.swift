import StudioKit
import StudioUI
import SwiftUI

/// Native diff preview and transactional commit for AI proposals (`I03`).
struct ProposalReviewView: View {
    let session: ProjectSession
    let proposal: AgentProposal
    var expectedProjectID: UUID?
    var onApplied: (Int) -> Void

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var previews: [ProposalFilePreview] = []
    @State private var selectedPaths: Set<String> = []
    @State private var isLoading = true
    @State private var isApplying = false
    @State private var appliedFeedback = 0
    @State private var previewError: String?

    var body: some View {
        List {
            Section("Summary") {
                Text(proposal.summary)
                    .font(.headline)
                if !proposal.diagnostics.isEmpty {
                    ForEach(Array(proposal.diagnostics.enumerated()), id: \.offset) { _, diagnostic in
                        Label(diagnostic.message, systemImage: "exclamationmark.triangle")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
            }

            if isLoading {
                Section {
                    ProgressView("Computing diff preview…")
                }
            }
            else if let previewError {
                Section {
                    Label(previewError, systemImage: "xmark.octagon")
                        .foregroundStyle(StudioTheme.danger)
                }
            }
            else if previews.isEmpty {
                Section {
                    Text("No file differences were produced by this proposal.")
                        .foregroundStyle(.secondary)
                }
            }
            else {
                ForEach(previews) { preview in
                    Section {
                        Toggle("Include File", isOn: Binding(
                            get: { selectedPaths.contains(preview.path) },
                            set: { included in
                                if included { selectedPaths.insert(preview.path) }
                                else { selectedPaths.remove(preview.path) }
                            }
                        ))
                        .accessibilityIdentifier("proposal-toggle-\(preview.path)")

                        ForEach(preview.diffLines) { line in
                            DiffLineRow(line: line)
                        }
                    } header: {
                        Text(preview.path)
                            .font(.caption.monospaced())
                    }
                }
            }
        }
        .navigationTitle("Review Proposal")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("Discard") { dismiss() }
                    .accessibilityIdentifier("proposal-discard")
            }
            ToolbarItem(placement: .confirmationAction) {
                Button("Apply Selected") {
                    applySelected()
                }
                .disabled(isLoading || isApplying || selectedPaths.isEmpty)
                .accessibilityIdentifier("proposal-apply")
            }
        }
        .task {
            await loadPreview()
        }
        .sensoryFeedback(.success, trigger: appliedFeedback)
    }

    private func loadPreview() async {
        isLoading = true
        defer { isLoading = false }
        if let expectedProjectID, expectedProjectID != session.id {
            previewError = String(localized: "This proposal belongs to another project.")
            return
        }
        do {
            let computed = try await session.previewProposal(patches: proposal.patches)
            previews = computed
            selectedPaths = Set(computed.map(\.path))
        }
        catch {
            previewError = StudioAlert.describe(error)
        }
    }

    private func applySelected() {
        isApplying = true
        let patches = proposal.patches.filter { selectedPaths.contains($0.path) }
        Task {
            defer { isApplying = false }
            do {
                let changed = try await session.applyProposal(
                    summary: proposal.summary,
                    patches: patches,
                    expectedProjectRevision: proposal.projectRevision,
                    expectedProjectID: expectedProjectID
                )
                appliedFeedback += 1
                onApplied(changed.count)
                dismiss()
            }
            catch {
                model.report(error)
            }
        }
    }
}

private struct DiffLineRow: View {
    let line: AgentDiffLine

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(symbol)
                .font(.caption.monospaced().bold())
                .foregroundStyle(color)
                .frame(width: 12)
            Text(line.text.isEmpty ? " " : line.text)
                .font(.caption.monospaced())
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, 2)
        .padding(.horizontal, 6)
        .background(backgroundTint, in: .rect(cornerRadius: 4))
        .accessibilityElement(children: .combine)
        .accessibilityLabel(accessibilityText)
    }

    private var symbol: String {
        switch line.kind {
        case .unchanged: " "
        case .removed: "-"
        case .added: "+"
        }
    }

    private var color: Color {
        switch line.kind {
        case .unchanged: .secondary
        case .removed: StudioTheme.danger
        case .added: StudioTheme.success
        }
    }

    private var backgroundTint: Color {
        switch line.kind {
        case .unchanged: .clear
        case .removed: StudioTheme.danger.opacity(0.12)
        case .added: StudioTheme.success.opacity(0.12)
        }
    }

    private var accessibilityText: String {
        switch line.kind {
        case .unchanged: line.text
        case .removed: "Removed: \(line.text)"
        case .added: "Added: \(line.text)"
        }
    }
}
