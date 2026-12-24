import StudioKit
import StudioUI
import SwiftUI

struct AgentWorkspaceView: View {
    let session: ProjectSession
    @State var capability: AgentCapability
    @State var chapterPath: String

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var goal = ""
    @State private var isSubmitting = false
    @State private var reviewProposal: IdentifiableProposal?
    @State private var appliedNotice: String?
    @State private var undoFeedback = 0

    init(
        session: ProjectSession,
        initialCapability: AgentCapability = .generateOutline,
        initialChapterPath: String? = nil
    ) {
        self.session = session
        _capability = State(initialValue: initialCapability)
        let defaultChapter = initialChapterPath ?? session.index?.chapters.first?.file ?? ""
        _chapterPath = State(initialValue: defaultChapter)
    }

    private var activeTask: AgentCoordinator.TaskState? {
        model.agent.activeTask
    }

    private var shouldShowPendingBeforeTask: Bool {
        guard let pending = model.agent.pendingRequest else { return false }
        guard let task = activeTask else { return true }
        return pending.taskId != task.taskId
    }

    private var canRun: Bool {
        guard !isSubmitting, model.agent.dispatchBlockReason == nil else {
            return false
        }
        if capability.requiresChapterPath, chapterPath.isEmpty {
            return false
        }
        return true
    }

    var body: some View {
        NavigationStack {
            Form {
                if !model.account.isSignedIn {
                    signInSection
                }
                if let undo = session.lastProposalUndo {
                    undoSection(undo)
                }
                if let appliedNotice {
                    Section {
                        Label(appliedNotice, systemImage: "checkmark.circle.fill")
                            .foregroundStyle(StudioTheme.success)
                            .accessibilityIdentifier("proposal-applied-banner")
                    }
                }
                capabilitySection
                if let pending = model.agent.pendingRequest, shouldShowPendingBeforeTask {
                    pendingRequestSection(pending)
                }
                if let task = activeTask {
                    taskRailSection(task)
                }
            }
            .onChange(of: model.account.profile?.uid) { _, _ in
                reviewProposal = nil
                appliedNotice = nil
                isSubmitting = false
            }
            .navigationTitle("AI Assistant")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                        .accessibilityIdentifier("agent-done")
                }
            }
            .navigationDestination(item: $reviewProposal) { item in
                ProposalReviewView(
                    session: session,
                    proposal: item.proposal,
                    expectedProjectID: item.expectedProjectID
                ) { changedCount in
                    appliedNotice = String(localized: "Applied changes to \(changedCount, format: .number) file(s).")
                }
            }
            .sensoryFeedback(.success, trigger: undoFeedback)
        }
    }

    private var signInSection: some View {
        Section {
            LabeledContent("Account", value: "Signed Out")
            Button("Sign In with YunleFun") {
                Task {
                    do { try await model.account.signIn() }
                    catch IdentityError.cancelled {}
                    catch { model.report(error) }
                }
            }
            .accessibilityIdentifier("agent-sign-in")
        } footer: {
            Text("Managed AI tasks require a signed-in YunleFun account.")
        }
    }

    private var capabilitySection: some View {
        Section {
            Picker("Capability", selection: $capability) {
                Text("Generate Story Outline").tag(AgentCapability.generateOutline)
                Text("Draft Chapter Body").tag(AgentCapability.generateChapterDraft)
                Text("Suggest Plot Branches").tag(AgentCapability.suggestPlot)
                Text("Simulate Roleplay").tag(AgentCapability.simulateRoleplay)
                Text("Check Chapter Consistency").tag(AgentCapability.checkConsistency)
            }
            .accessibilityIdentifier("agent-capability-picker")

            if capability.requiresChapterPath {
                chapterPickerRow
            }

            TextField("Direction or Goal (Optional)", text: $goal, axis: .vertical)
                .lineLimit(2 ... 5)
                .accessibilityIdentifier("agent-goal-input")

            if let points = model.account.points {
                LabeledContent(
                    "Available Points",
                    value: PointsFormatter.string(fromMicroPoints: points.availableMicroPoints)
                )
                .accessibilityIdentifier("agent-points-available")
            }

            Button {
                runTask()
            } label: {
                if isSubmitting {
                    ProgressView()
                }
                else {
                    Label("Run AI Task", systemImage: "sparkles")
                }
            }
            .disabled(!canRun)
            .accessibilityIdentifier("agent-run-task")
        } header: {
            Text("Managed AI Capability")
        } footer: {
            Text("AI outputs open for line-by-line review before changing any file on disk.")
        }
    }

    @ViewBuilder
    private var chapterPickerRow: some View {
        let chapters = session.index?.chapters ?? []
        if chapters.isEmpty {
            Text("Create a Markdown chapter before using this capability.")
                .foregroundStyle(.secondary)
        }
        else {
            Picker("Chapter", selection: $chapterPath) {
                ForEach(chapters, id: \.file) { chapter in
                    Text(chapter.title ?? chapter.name).tag(chapter.file)
                }
            }
            .accessibilityIdentifier("agent-chapter-picker")
        }
    }

    private func taskRailSection(_ task: AgentCoordinator.TaskState) -> some View {
        Section("Global Task Rail") {
            LabeledContent("Task", value: task.capability.rawValue)
            LabeledContent("Status") {
                HStack(spacing: 6) {
                    if task.isStreaming || task.isRecovering || task.status.isActive {
                        ProgressView()
                            .controlSize(.small)
                    }
                    Text(taskStatusTitle(task))
                        .foregroundStyle(task.error != nil ? StudioTheme.danger : .secondary)
                }
            }
            .accessibilityIdentifier("agent-task-status")

            if task.reservedMicroPoints > 0 || task.chargedMicroPoints > 0 {
                LabeledContent("Reserved / Charged Points") {
                    Text("\(PointsFormatter.string(fromMicroPoints: task.reservedMicroPoints)) / \(PointsFormatter.string(fromMicroPoints: task.chargedMicroPoints))")
                        .monospacedDigit()
                }
                .accessibilityIdentifier("agent-task-points")
            }

            if !task.streamText.isEmpty {
                Text(task.streamText)
                    .font(.footnote.monospaced())
                    .textSelection(.enabled)
                    .accessibilityIdentifier("agent-stream-output")
            }

            if let error = task.error {
                Label(error.message, systemImage: "exclamationmark.triangle")
                    .foregroundStyle(StudioTheme.danger)
                    .font(.footnote)
                    .accessibilityIdentifier("agent-task-error")
            }

            if task.status.isActive || task.status == .reconcileRequired || task.billingStatus == .reconcileRequired || task.error != nil {
                HStack {
                    if task.status.isActive {
                        Button("Cancel Task", role: .destructive) {
                            Task { await model.agent.cancelActiveTask() }
                        }
                        .disabled(model.agent.isCancelling)
                        .accessibilityIdentifier("agent-cancel-task")
                    }
                    Button("Reconnect") {
                        Task { await model.agent.reconcileActiveTask() }
                    }
                    .accessibilityIdentifier("agent-resume-task")
                }
            }

            if let proposal = task.proposal {
                if let taskProjectID = task.projectID, taskProjectID == session.id {
                    Button {
                        reviewProposal = IdentifiableProposal(proposal: proposal, expectedProjectID: taskProjectID)
                    } label: {
                        Label("Review Proposal (\(proposal.patches.count, format: .number))", systemImage: "doc.text.magnifyingglass")
                    }
                    .buttonStyle(.borderedProminent)
                    .accessibilityIdentifier("agent-review-proposal")
                }
                else if task.projectID == nil {
                    Label("Project identity is unavailable for this task. Proposal adoption is disabled.", systemImage: "exclamationmark.triangle")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .accessibilityIdentifier("agent-proposal-project-unavailable")
                }
                else {
                    Label("Active AI task belongs to another project.", systemImage: "exclamationmark.triangle")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .accessibilityIdentifier("agent-proposal-project-mismatch")
                }
            }
        }
    }

    private func pendingRequestSection(_ pending: AgentPendingRequest) -> some View {
        let matchesForm = model.agent.matchesPendingRequest(
            pending,
            session: session,
            capability: capability,
            goal: goal,
            chapterPath: chapterPath.isEmpty ? nil : chapterPath
        )
        let hasSavedRequest = pending.request != nil
        let canRetry = pending.taskId == nil
            && model.account.isSignedIn
            && model.agent.isGenerationEnabled
            && !isSubmitting
            && !(activeTask?.status.isActive ?? false)
            && (matchesForm || hasSavedRequest)

        return Section("Pending AI Request") {
            LabeledContent("Task", value: pending.capability.rawValue)
            LabeledContent("Status") {
                Text(pending.status == .reconcileRequired ? "Needs Reconcile" : "Reconnecting…")
                    .foregroundStyle(pending.status == .reconcileRequired ? StudioTheme.danger : .secondary)
            }
            .accessibilityIdentifier("agent-pending-status")
            if pending.taskId == nil && !matchesForm {
                if hasSavedRequest {
                    Label("Form inputs changed from the pending request. Retrying replays the original request with the same idempotency key.", systemImage: "info.circle")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .accessibilityIdentifier("agent-pending-form-changed")
                }
                else {
                    Label("Restore the original request inputs to retry with the same idempotency key, or check status first.", systemImage: "exclamationmark.triangle")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .accessibilityIdentifier("agent-pending-form-mismatch")
                }
            }
            HStack {
                if pending.taskId == nil {
                    Button("Retry Same Request") {
                        retryPending(pending, matchesForm: matchesForm)
                    }
                    .disabled(!canRetry)
                    .accessibilityIdentifier("agent-pending-retry")
                }
                Button("Check Status") {
                    Task { await model.agent.reconcileActiveTask() }
                }
                .accessibilityIdentifier("agent-pending-check")
                if pending.status == .reconcileRequired {
                    Button("Clear After Verification", role: .destructive) {
                        Task {
                            do { try await model.agent.dismissUnreconciledPendingRequest() }
                            catch { model.report(error) }
                        }
                    }
                    .accessibilityIdentifier("agent-pending-clear")
                }
            }
        }
    }

    private func undoSection(_ undo: ProjectPatchUndoRecord) -> some View {
        Section("Undo Last Applied Proposal") {
            VStack(alignment: .leading, spacing: 4) {
                Text(undo.summary)
                    .font(.subheadline)
                Text("Modified \(undo.changedPaths.count, format: .number) file(s)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Button("Undo Last AI Apply", role: .destructive) {
                Task {
                    do {
                        try await session.undoLastProposal()
                        undoFeedback += 1
                        appliedNotice = String(localized: "Restored project files to their previous contents.")
                    }
                    catch {
                        model.report(error)
                    }
                }
            }
            .accessibilityIdentifier("proposal-undo")
        }
    }

    private func runTask() {
        isSubmitting = true
        appliedNotice = nil
        Task {
            defer { isSubmitting = false }
            do {
                try await model.agent.startTask(
                    session: session,
                    capability: capability,
                    goal: goal,
                    chapterPath: chapterPath.isEmpty ? nil : chapterPath
                )
            }
            catch {
                model.report(error)
            }
        }
    }

    private func retryPending(_ pending: AgentPendingRequest, matchesForm: Bool) {
        isSubmitting = true
        appliedNotice = nil
        Task {
            defer { isSubmitting = false }
            do {
                if pending.request != nil {
                    try await model.agent.retryPendingRequest()
                }
                else if matchesForm {
                    try await model.agent.startTask(
                        session: session,
                        capability: capability,
                        goal: goal,
                        chapterPath: chapterPath.isEmpty ? nil : chapterPath
                    )
                }
            }
            catch {
                model.report(error)
            }
        }
    }

    private func taskStatusTitle(_ task: AgentCoordinator.TaskState) -> LocalizedStringKey {
        if task.isRecovering {
            return "Reconnecting…"
        }
        switch task.status {
        case .authorizing: return "Authorizing"
        case .queued: return "Queued"
        case .running: return "Streaming"
        case .settling: return "Settling Points"
        case .completed: return "Completed"
        case .cancelled: return "Cancelled"
        case .blocked: return "Blocked"
        case .failed: return "Failed"
        case .reconcileRequired: return "Needs Reconcile"
        }
    }
}

private struct IdentifiableProposal: Identifiable, Hashable {
    let id = UUID()
    let proposal: AgentProposal
    let expectedProjectID: UUID

    static func == (lhs: IdentifiableProposal, rhs: IdentifiableProposal) -> Bool {
        lhs.id == rhs.id
    }

    func hash(into hasher: inout Hasher) {
        hasher.combine(id)
    }
}
