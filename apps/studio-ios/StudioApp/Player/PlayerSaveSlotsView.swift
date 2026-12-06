import StudioKit
import SwiftUI

struct PlayerSaveSlotsView: View {
    enum Mode {
        case save
        case load
    }

    let session: PlayerSession
    let saveStore: PlaytestSaveStore
    let mode: Mode

    @Environment(\.dismiss) private var dismiss
    @State private var slots: [Int: PlaytestSaveSlot] = [:]
    @State private var loading = true
    @State private var busy = false
    @State private var pendingOverwrite: Int?
    @State private var pendingDelete: Int?
    @State private var alert: StudioAlert?

    var body: some View {
        NavigationStack {
            List {
                if loading {
                    ProgressView()
                }
                else {
                    ForEach(PlaytestSaveStore.slotRange, id: \.self) { slotNumber in
                        slotRow(slotNumber, record: slots[slotNumber])
                    }
                }
            }
            .disabled(busy)
            .navigationTitle(mode == .save ? "Save Game" : "Load Game")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                        .disabled(busy)
                }
            }
            .task { await reload() }
            .confirmationDialog(
                "Overwrite Save Slot?",
                isPresented: Binding(get: { pendingOverwrite != nil }, set: { if !$0 { pendingOverwrite = nil } }),
                titleVisibility: .visible
            ) {
                Button("Overwrite", role: .destructive) {
                    if let slotNumber = pendingOverwrite {
                        pendingOverwrite = nil
                        save(to: slotNumber)
                    }
                }
                .accessibilityIdentifier("confirm-overwrite-slot")
            } message: {
                Text("This will replace the saved progress in this slot.")
            }
            .confirmationDialog(
                "Delete this save slot?",
                isPresented: Binding(get: { pendingDelete != nil }, set: { if !$0 { pendingDelete = nil } }),
                titleVisibility: .visible
            ) {
                Button("Delete Save", role: .destructive) {
                    if let slotNumber = pendingDelete {
                        pendingDelete = nil
                        delete(slot: slotNumber)
                    }
                }
                .accessibilityIdentifier("delete-save-slot")
            }
            .alert(item: $alert) { item in
                Alert(title: Text(mode == .save ? "Save Game" : "Load Game"), message: Text(item.message))
            }
        }
    }

    @ViewBuilder
    private func slotRow(_ slotNumber: Int, record: PlaytestSaveSlot?) -> some View {
        Button {
            handleTap(slotNumber, record: record)
        } label: {
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text("Slot \(slotNumber)")
                        .font(.headline)
                    Spacer()
                    if let record {
                        Text(record.savedAt, format: .dateTime.month(.abbreviated).day().hour().minute())
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                if let record {
                    Text(verbatim: "\(record.chapterTitle ?? record.chapterId) · \(record.nodeId)")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                    if let preview = record.previewText, !preview.isEmpty {
                        Text(preview)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(2)
                    }
                    if record.programDigest != session.launch.programDigest {
                        Label("Project changed since save", systemImage: "exclamationmark.triangle")
                            .font(.caption)
                            .foregroundStyle(.orange)
                    }
                }
                else {
                    Text("Empty Slot")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
            }
            .padding(.vertical, 2)
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(mode == .load && record == nil)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("save-slot-\(slotNumber)")
        .swipeActions {
            if record != nil {
                Button("Delete", systemImage: "trash", role: .destructive) {
                    pendingDelete = slotNumber
                }
            }
        }
    }

    private func handleTap(_ slotNumber: Int, record: PlaytestSaveSlot?) {
        switch mode {
        case .save:
            if record != nil {
                pendingOverwrite = slotNumber
            }
            else {
                save(to: slotNumber)
            }
        case .load:
            guard let record else { return }
            load(record)
        }
    }

    private func reload() async {
        loading = true
        defer { loading = false }
        do {
            let records = try await saveStore.list(projectID: session.launch.projectID)
            slots = Dictionary(uniqueKeysWithValues: records.map { ($0.slot, $0) })
        }
        catch {
            alert = StudioAlert(error)
        }
    }

    private func save(to slotNumber: Int) {
        guard !busy else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                let captured = try await session.requestSnapshot()
                let record = PlaytestSaveSlot(
                    slot: slotNumber,
                    chapterId: captured.chapterId,
                    nodeId: captured.nodeId,
                    chapterTitle: captured.chapterTitle,
                    previewText: captured.previewText,
                    programDigest: session.launch.programDigest,
                    snapshotJSON: captured.snapshotJSON
                )
                try await saveStore.save(record, projectID: session.launch.projectID)
                await reload()
                dismiss()
            }
            catch {
                alert = StudioAlert(error)
            }
        }
    }

    private func load(_ record: PlaytestSaveSlot) {
        guard !busy else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                guard record.programDigest == session.launch.programDigest else {
                    throw PlaytestSaveError.incompatibleProgram
                }
                _ = try await session.restore(snapshotJSON: record.snapshotJSON)
                dismiss()
            }
            catch {
                alert = StudioAlert(error)
            }
        }
    }

    private func delete(slot slotNumber: Int) {
        guard !busy else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                try await saveStore.delete(slot: slotNumber, projectID: session.launch.projectID)
                await reload()
            }
            catch {
                alert = StudioAlert(error)
            }
        }
    }
}
