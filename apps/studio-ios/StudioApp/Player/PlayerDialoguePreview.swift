import SwiftUI

/// One local run. Replaying or editing a setting never touches the story cursor.
struct PlayerDialoguePreview: View {
    struct Sample: Decodable {
        let text: String?
        let intervals: [String: Int]
    }

    let sample: Sample
    let size: String
    let speed: String
    let mode: String
    let motion: String

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.locale) private var locale
    @State private var replay = 0
    @State private var elapsed = 0

    private var line: String {
        let source = sample.text ?? String(localized: LocalizedStringResource("A breeze stirs the leaves. The story begins.", locale: locale))
        let text = source.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return text.count > 54 ? String(text.prefix(53)) + "…" : text
    }

    private var font: Font {
        switch size {
        case "xl": .callout
        case "3xl": .title2
        case "4xl": .title
        default: .body
        }
    }

    private var interval: Int { max(1, sample.intervals[speed] ?? 25) }
    private var animate: Bool { !reduceMotion && motion != "none" }
    private var fade: Int { mode == "soft" && motion == "full" ? 100 : 0 }

    // Reserve the entire line while revealing it, so words never jump between lines.
    private var dialogue: AttributedString {
        let text = line
        if !animate || elapsed >= text.count * interval + fade { return AttributedString(text) }
        var output = AttributedString()
        for (index, character) in text.enumerated() {
            let age = elapsed - (index + 1) * interval
            var glyph = AttributedString(String(character))
            if age < 0 {
                glyph.foregroundColor = .clear
            } else if age < fade {
                glyph.foregroundColor = .primary.opacity(Double(age) / Double(fade))
            }
            output.append(glyph)
        }
        return output
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Label("Dialogue Preview", systemImage: "text.bubble")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(.secondary)
                Spacer()
                if animate {
                    Button { replay += 1 } label: {
                        Label("Replay Dialogue", systemImage: "arrow.clockwise")
                            .labelStyle(.iconOnly)
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.borderless)
                    .accessibilityIdentifier("player-preview-replay")
                }
            }
            Text(dialogue)
                .font(font)
                .lineSpacing(3)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityLabel(Text(line))
                .accessibilityIdentifier("player-preview-line")
        }
        .task(id: [size, speed, mode, motion, String(replay), String(reduceMotion)]) {
            guard animate else { return }
            elapsed = 0
            let duration = line.count * interval + fade
            let start = ContinuousClock.now
            while elapsed < duration {
                do { try await Task.sleep(for: .milliseconds(fade > 0 ? 16 : interval)) }
                catch { return }
                let delta = start.duration(to: .now).components
                elapsed = Int(delta.seconds * 1000 + delta.attoseconds / 1_000_000_000_000_000)
            }
        }
    }
}
