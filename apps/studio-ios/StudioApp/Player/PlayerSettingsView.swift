import StudioKit
import StudioUI
import SwiftUI

struct PlayerSettingsSnapshot: Decodable {
    struct Group: Decodable, Identifiable {
        let id: String
        let title: String
        let items: [Field]
    }

    struct Field: Decodable, Identifiable {
        struct Option: Decodable {
            let value: String
            let label: String
        }
        enum Kind: String, Decodable { case select, toggle, slider }
        let type: Kind
        let key: String
        let icon: String?
        let label: String
        let options: [Option]?
        let min: Double?
        let max: Double?
        let step: Double?
        var id: String { key }
    }

    let locale: String?
    let preview: PlayerDialoguePreview.Sample?
    let hasGlobal: Bool?
    var sections: [Group]
    var values: [String: ContentValue]
}

struct PlayerSettingsView: View {
    let session: PlayerSession
    let allowsHalfSheet: Bool
    @State private var detent = PresentationDetent.medium
    @Environment(\.dismiss) private var dismiss
    @State private var confirmingGlobal = false
    @State private var confirmingReset = false
    @ScaledMetric(relativeTo: .body) private var iconSize = 29
    @Environment(\.dynamicTypeSize) private var typeSize

    private var rowBackground: Color {
        Color(uiColor: .secondarySystemGroupedBackground)
            .opacity(halfSheet && detent == .medium ? 0.86 : 1)
    }

    private var resetTitle: LocalizedStringKey {
        session.settings?.hasGlobal == true ? "Use Global Preferences" : "Restore Defaults"
    }

    private var resetQuestion: LocalizedStringKey {
        session.settings?.hasGlobal == true ? "Use Global Preferences?" : "Restore Game Defaults?"
    }

    var body: some View {
        NavigationStack {
            Form {
                if let sample = session.settings?.preview {
                    Section {
                        PlayerDialoguePreview(sample: sample, size: preference("font"), speed: preference("speed"),
                                              mode: preference("display"), motion: preference("motion"))
                    }
                    .listRowBackground(rowBackground)
                }
                ForEach(session.settings?.sections ?? []) { group in
                    Section {
                        ForEach(group.items) { field in
                            if group.id == "audio" {
                                audioRow(field, in: group)
                            } else {
                                row(field)
                            }
                        }
                    } header: {
                        Text(group.title)
                    } footer: {
                        if group.id == "audio" {
                            Text("Tap a channel icon to mute or unmute it.")
                        }
                    }
                    .listRowBackground(rowBackground)
                }
                Section {
                    Button {
                        session.showWebSettings = true
                        dismiss()
                    } label: {
                        HStack {
                            Label {
                                Text("More Game Settings").foregroundStyle(.primary)
                            } icon: {
                                icon("slider.horizontal.3", .gray)
                            }
                            Spacer()
                            Image(systemName: "chevron.forward")
                                .font(.footnote.bold())
                                .foregroundStyle(.tertiary)
                                .accessibilityHidden(true)
                        }
                    }
                    .tint(.primary)
                    .accessibilityIdentifier("player-settings-more")
                    if session.settings?.hasGlobal != nil {
                        Button { confirmingGlobal = true } label: {
                            Label("Save as Global Preferences", systemImage: "globe")
                        }
                        .accessibilityIdentifier("player-settings-global")
                        .confirmationDialog("Save as Global Preferences?", isPresented: $confirmingGlobal, titleVisibility: .visible) {
                            Button("Save as Global Preferences") { session.saveGlobalPreferences() }
                        }
                    }
                    Button(role: .destructive) { confirmingReset = true } label: {
                        Label(resetTitle, systemImage: "arrow.counterclockwise")
                    }
                    .tint(StudioTheme.danger)
                    .accessibilityIdentifier("player-settings-reset")
                    .confirmationDialog(resetQuestion, isPresented: $confirmingReset, titleVisibility: .visible) {
                        Button(resetTitle, role: .destructive) { session.resetPreferences() }
                            .accessibilityIdentifier("player-settings-confirm-reset")
                    }
                }
                .listRowBackground(rowBackground)
            }
            .navigationTitle("Game Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if halfSheet {
                    ToolbarItem(placement: .cancellationAction) {
                        Button {
                            withAnimation { detent = detent == .medium ? .large : .medium }
                        } label: {
                            Label(detent == .medium ? "Expand Settings" : "Collapse Settings",
                                  systemImage: detent == .medium ? "arrow.up.left.and.arrow.down.right" : "arrow.down.right.and.arrow.up.left")
                        }
                        .accessibilityIdentifier("player-settings-resize")
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                        .accessibilityIdentifier("player-settings-done")
                }
            }
        }
        .presentationDetents(halfSheet ? [.medium, .large] : [.large],
                             selection: halfSheet ? $detent : .constant(.large))
        .presentationDragIndicator(halfSheet ? .visible : .automatic)
        .presentationContentInteraction(.resizes)
    }

    private var halfSheet: Bool { allowsHalfSheet && !typeSize.isAccessibilitySize }

    private func preference(_ key: String) -> String {
        if case .string(let value) = session.settings?.values[key] { return value }
        return ""
    }

    @ViewBuilder private func audioRow(_ field: PlayerSettingsSnapshot.Field, in group: PlayerSettingsSnapshot.Group) -> some View {
        let bus = field.key.split(separator: ".").first.map(String.init) ?? ""
        if field.type == .toggle, let gain = group.items.first(where: { $0.key == bus + ".gain" }),
           case .bool(let enabled) = session.settings?.values[field.key],
           case .number(let level) = session.settings?.values[gain.key] {
            HStack(spacing: 10) {
                Button {
                    session.updatePreference(field.key, .bool(!enabled))
                } label: {
                    Group {
                        if enabled { fieldIcon(field) }
                        else { icon("speaker.slash.fill", .gray) }
                    }
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.borderless)
                .accessibilityLabel(Text(field.label))
                .accessibilityValue(enabled ? Text("Sound On") : Text("Muted"))
                .accessibilityHint("Toggle Mute")
                .accessibilityIdentifier("player-setting-\(field.key)")
                VStack(alignment: .leading, spacing: 0) {
                    HStack {
                        Text(field.label)
                        Spacer()
                        Text(level, format: .percent.precision(.fractionLength(0)))
                            .font(.subheadline.monospacedDigit())
                            .foregroundStyle(.secondary)
                            .fixedSize()
                            .accessibilityHidden(true)
                    }
                    volumeSlider(gain, value: level)
                        .disabled(!enabled)
                }
            }
            .alignmentGuide(.listRowSeparatorLeading) { $0[.leading] + 54 }
        } else if field.type != .slider {
            row(field)
        }
    }

    @ViewBuilder private func volumeSlider(_ field: PlayerSettingsSnapshot.Field, value: Double) -> some View {
        if let min = field.min, let max = field.max, let step = field.step, min < max, step > 0 {
            Slider(value: Binding(get: { value }, set: { session.updatePreference(field.key, .number($0), continuous: true) }),
                   in: min...max, step: step) {
                Text(field.label)
            } onEditingChanged: { editing in
                if !editing { session.flushPreferences() }
            }
            .accessibilityIdentifier("player-setting-\(field.key)")
        }
    }

    @ViewBuilder private func row(_ field: PlayerSettingsSnapshot.Field) -> some View {
        let key = field.key
        switch (field.type, session.settings?.values[key]) {
        case (.select, .string(let value)):
            Picker(selection: Binding(get: { value }, set: { session.updatePreference(key, .string($0)) })) {
                ForEach(field.options ?? [], id: \.value) { option in
                    Text(option.label).tag(option.value)
                }
            } label: {
                fieldLabel(field)
            }
            .tint(.secondary)
            .accessibilityValue(Text(field.options?.first { $0.value == value }?.label ?? value))
            .accessibilityIdentifier("player-setting-\(key)")
        case (.toggle, .bool(let value)):
            Toggle(isOn: Binding(get: { value }, set: { session.updatePreference(key, .bool($0)) })) {
                fieldLabel(field)
            }
            .accessibilityIdentifier("player-setting-\(key)")
        case (.slider, .number(let value)):
            VStack(alignment: .leading) {
                LabeledContent {
                    Text(value, format: .number).monospacedDigit()
                } label: {
                    fieldLabel(field)
                }
                volumeSlider(field, value: value)
            }
        default:
            EmptyView()
        }
    }

    private func fieldLabel(_ field: PlayerSettingsSnapshot.Field) -> some View {
        Label { Text(field.label) } icon: { fieldIcon(field) }
    }

    private func fieldIcon(_ field: PlayerSettingsSnapshot.Field) -> some View {
        let style: (String, Color) = switch field.key {
        case "font": ("textformat.size", .blue)
        case "speed": ("speedometer", .orange)
        case "display": ("text.alignleft", .indigo)
        case "skip": ("forward.fill", .purple)
        case "bar": ("rectangle.bottomthird.inset.filled", .teal)
        case "motion": ("figure.walk.motion", .green)
        case "master.enabled": ("speaker.wave.2.fill", .red)
        case "music.enabled": ("music.note", .pink)
        case "ambience.enabled": ("leaf.fill", .green)
        case "voice.enabled": ("mic.fill", .blue)
        case "sfx.enabled": ("waveform", .orange)
        case "ui.enabled": ("bell.fill", .indigo)
        default: gameIcon(field)
        }
        return icon(style.0, style.1)
    }

    private func gameIcon(_ field: PlayerSettingsSnapshot.Field) -> (String, Color) {
        switch field.icon {
        case "hint": ("lightbulb.fill", .orange)
        case "difficulty": ("chart.bar.fill", .indigo)
        case "shake": ("waveform.path", .teal)
        case "controller": ("gamecontroller.fill", .purple)
        case "music": ("music.note", .pink)
        case "audio": ("speaker.wave.2.fill", .red)
        case "text": ("textformat.size", .blue)
        case "motion": ("figure.walk.motion", .green)
        default:
            switch field.type {
            case .toggle: ("switch.2", .green)
            case .select: ("list.bullet", .blue)
            case .slider: ("slider.horizontal.3", .purple)
            }
        }
    }

    private func icon(_ symbol: String, _ color: Color) -> some View {
        Image(systemName: symbol)
            .resizable()
            .scaledToFit()
            .fontWeight(.semibold)
            .padding(iconSize * 0.18)
            .foregroundStyle(.white)
            .frame(width: iconSize, height: iconSize)
            .background(color.gradient, in: .rect(cornerRadius: iconSize * 0.24))
            .accessibilityHidden(true)
    }
}
