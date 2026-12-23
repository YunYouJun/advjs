import StudioKit
import StudioUI
import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

/// Review and apply a schemaVersion 1 `MarkdownStoryProposal` JSON via the shared engine.
/// Uses neutral system styling for structural/semantic diff badges (never green for added diffs).
struct StoryProposalReviewView: View {
    let session: ProjectSession

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var rawJSON = ""
    @State private var review: EngineStoryProposalReview?
    @State private var errorMessage: String?
    @State private var isReviewing = false
    @State private var isApplying = false
    @State private var appliedFeedback = 0

    var body: some View {
        List {
            Section {
                TextEditor(text: $rawJSON)
                    .font(.caption.monospaced())
                    .frame(minHeight: 120)
                    .accessibilityLabel("Proposal JSON")
                    .accessibilityIdentifier("story-proposal-json-input")
                    .onChange(of: rawJSON) { _, _ in
                        if review != nil {
                            review = nil
                        }
                        errorMessage = nil
                    }
                HStack {
                    Button("Paste from Clipboard", systemImage: "doc.on.clipboard") {
                        #if canImport(UIKit)
                        if let text = UIPasteboard.general.string {
                            rawJSON = text
                        }
                        #endif
                    }
                    .accessibilityIdentifier("story-proposal-paste")
                    Spacer()
                    Button("Review & Validate") {
                        Task { await runReview() }
                    }
                    .disabled(rawJSON.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || isReviewing || isApplying)
                    .accessibilityIdentifier("story-proposal-review-button")
                }
            } header: {
                Text("Markdown Proposal JSON")
            } footer: {
                Text("Paste a schemaVersion 1 proposal generated from adv_story_node_context / adv_story_proposal_plan or the desktop editor.")
            }

            if isReviewing {
                Section {
                    ProgressView("Reviewing proposal…")
                }
            }

            if let errorMessage {
                Section {
                    Label(errorMessage, systemImage: "exclamationmark.triangle")
                        .font(.caption)
                        .foregroundStyle(StudioTheme.danger)
                        .accessibilityIdentifier("story-proposal-error")
                }
            }

            if let review {
                Section("Gate Status") {
                    LabeledContent(
                        "Status",
                        value: review.canApply ? String(localized: "Ready to Apply") : String(localized: "Blocked")
                    )
                    .accessibilityIdentifier("story-proposal-gate-status")
                    LabeledContent("Baseline Revision", value: String(review.currentRevision.prefix(19)))
                    LabeledContent("After Revision", value: String(review.afterRevision.prefix(19)))
                    LabeledContent("Compilation Errors", value: "\(review.beforeErrorCount) → \(review.afterErrorCount)")
                    if !review.blockedReasons.isEmpty {
                        ForEach(review.blockedReasons, id: \.self) { reason in
                            Label(reason, systemImage: "xmark.circle")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                    Text("Writes replace files atomically one by one through coordinated storage with rollback on mid-batch errors.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }

                Section("Semantic & Structural Changes") {
                    if review.nodeChanges.isEmpty {
                        Text("No semantic or structural node changes detected.")
                            .foregroundStyle(.secondary)
                    }
                    else {
                        ForEach(Array(review.nodeChanges.enumerated()), id: \.offset) { _, entry in
                            HStack(alignment: .firstTextBaseline, spacing: 8) {
                                Text(badgeLabel(for: entry.status))
                                    .font(.caption2.monospaced())
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(.quaternary, in: .rect(cornerRadius: 4))
                                    .foregroundStyle(entry.status == "ambiguous" ? .orange : .primary)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("\(entry.chapterId) · \(entry.label)")
                                        .font(.subheadline)
                                    if !entry.changedFields.isEmpty, entry.status == "modified" {
                                        Text(entry.changedFields.joined(separator: ", "))
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                    }
                                }
                            }
                            .accessibilityElement(children: .combine)
                        }
                    }
                }

                if !review.fileDiffs.isEmpty {
                    Section("File Diffs") {
                        ForEach(review.fileDiffs, id: \.path) { fileDiff in
                            DisclosureGroup {
                                if fileDiff.lineEndingChanged {
                                    Text("Line ending changed: \(fileDiff.beforeLineEnding) → \(fileDiff.afterLineEnding)")
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                }
                                ForEach(Array(fileDiff.lines.enumerated()), id: \.offset) { _, line in
                                    let prefix = line.type == "added" ? "+" : (line.type == "removed" ? "−" : " ")
                                    Text("\(prefix) \(line.text)")
                                        .font(.caption2.monospaced())
                                        .foregroundStyle(line.type == "removed" ? .secondary : .primary)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                }
                                DisclosureGroup("Full Resulting Content") {
                                    Text(fileDiff.after)
                                        .font(.caption2.monospaced())
                                        .textSelection(.enabled)
                                }
                            } label: {
                                LabeledContent(fileDiff.path, value: "+\(fileDiff.addedLines) / −\(fileDiff.removedLines)")
                                    .font(.caption.monospaced())
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle("Review Story Proposal")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Apply") {
                    Task { await applyReview() }
                }
                .disabled(review?.canApply != true || isApplying || isReviewing)
                .accessibilityIdentifier("story-proposal-apply-button")
            }
        }
        .sensoryFeedback(.success, trigger: appliedFeedback)
    }

    private func badgeLabel(for status: String) -> String {
        switch status {
        case "added": String(localized: "+ Added")
        case "modified": String(localized: "~ Modified")
        case "removed": String(localized: "− Removed")
        case "ambiguous": String(localized: "? Ambiguous")
        default: status
        }
    }

    private func runReview() async {
        isReviewing = true
        errorMessage = nil
        defer { isReviewing = false }
        do {
            review = try await session.reviewStoryProposal(proposalJSON: rawJSON)
        }
        catch {
            review = nil
            errorMessage = StudioAlert.describe(error)
        }
    }

    private func applyReview() async {
        guard let review, review.canApply else { return }
        isApplying = true
        errorMessage = nil
        defer { isApplying = false }
        do {
            let patches = review.writes.map { AgentPatch.rawText(path: $0.path, content: $0.content) }
            try await session.applyProposal(
                summary: review.summary?.isEmpty == false ? review.summary! : String(localized: "Story Proposal"),
                patches: patches
            )
            appliedFeedback += 1
            dismiss()
        }
        catch {
            errorMessage = StudioAlert.describe(error)
            model.report(error)
        }
    }
}
