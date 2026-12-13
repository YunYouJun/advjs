import StudioKit
import SwiftUI

struct ProjectWorldView: View {
    let session: ProjectSession
    @Environment(AppModel.self) private var model
    @State private var characters: [ContentEntry] = []
    @State private var locations: [ContentEntry] = []
    @State private var loaded = false
    @State private var kind = ContentKind.character
    @State private var timelineFilter = TimelineFilter.all
    @State private var timelineEntries: [LocalTimelineEntry] = []
    @State private var showingNewEvent = false
    @State private var showingNewDiary = false
    @State private var share: ContentShare?
    @AppStorage private var date: Double
    @AppStorage private var period: WorldPeriod
    @AppStorage private var perspective: WorldPerspective
    @AppStorage private var player: String

    private var timelineStorageKey: String { "world.\(session.id.uuidString).timeline" }

    init(session: ProjectSession) {
        self.session = session
        let key = "world.\(session.id.uuidString)"
        _date = AppStorage(wrappedValue: Calendar.current.startOfDay(for: .now).timeIntervalSince1970, "\(key).date")
        _period = AppStorage(wrappedValue: .morning, "\(key).period")
        _perspective = AppStorage(wrappedValue: .visitor, "\(key).perspective")
        _player = AppStorage(wrappedValue: "", "\(key).player")
    }

    private var nodes: [ContentEntry] {
        (kind == .character ? characters : locations).filter { $0.contentID != nil }
    }

    private var edges: [WorldRelationship] {
        switch kind {
        case .character: WorldRelationships.characters(nodes)
        case .location: WorldRelationships.locations(nodes, characters: characters)
        default: []
        }
    }

    var body: some View {
        List {
            Section("World Clock") {
                DatePicker("World Date", selection: Binding(
                    get: { Date(timeIntervalSince1970: date) },
                    set: { date = $0.timeIntervalSince1970 }
                ), displayedComponents: .date)
                Picker("Time of Day", selection: $period) {
                    ForEach(WorldPeriod.allCases, id: \.self) { Text($0.title).tag($0) }
                }
                Button("Advance Time") { advanceTime() }
            }
            Section("Perspective") {
                Picker("Perspective", selection: $perspective) {
                    ForEach(WorldPerspective.allCases, id: \.self) { Text($0.title).tag($0) }
                }
                if perspective == .character {
                    linkedPicker("Player Character", selection: $player, entries: characters)
                }
            }
            Section("Relationship Graph") {
                Picker("Relationship Graph", selection: $kind) {
                    Text("Characters").tag(ContentKind.character)
                    Text("Locations").tag(ContentKind.location)
                }
                .pickerStyle(.segmented)
                .accessibilityIdentifier("world-graph-kind")
                if !loaded {
                    ProgressView()
                }
                else if nodes.isEmpty {
                    ContentUnavailableView("No Entries", systemImage: kind.icon)
                }
                else {
                    RelationshipMap(kind: kind, nodes: nodes, edges: edges)
                        .id(kind)
                }
            }
            if !nodes.isEmpty {
                Section(kind.title) {
                    ForEach(nodes) { entry in
                        let related = edges.filter { $0.source == entry.path || $0.target == entry.path }
                        NavigationLink(value: ContentRoute.entry(kind, entry.path)) {
                            VStack(alignment: .leading) {
                                Text(entry.name)
                                ForEach(Array(related.enumerated()), id: \.offset) { _, edge in
                                    let path = edge.source == entry.path ? edge.target : edge.source
                                    if let neighbor = nodes.first(where: { $0.path == path }) {
                                        Text(edge.label.isEmpty ? neighbor.name : "\(neighbor.name) · \(edge.label)")
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                    }
                                }
                            }
                            .accessibilityElement(children: .combine)
                        }
                        .accessibilityIdentifier("world-record-\(entry.path)")
                    }
                }
            }
            Section("World Events & Timeline") {
                Picker("Timeline Filter", selection: $timelineFilter) {
                    ForEach(TimelineFilter.allCases, id: \.self) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented)
                .accessibilityIdentifier("world-timeline-filter")

                if visibleTimeline.isEmpty {
                    ContentUnavailableView(
                        "No Timeline Entries",
                        systemImage: "calendar.badge.clock",
                        description: Text("Record a world event or diary entry below. Automatic AI extraction stays off until registered on the server.")
                    )
                }
                else {
                    ForEach(visibleTimeline) { entry in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text("\(entry.date) · \(entry.period.localizedText)")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                Spacer()
                                if let mood = entry.mood, !mood.isEmpty {
                                    Text(mood)
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                            }
                            Text(entry.content)
                            if let characterName = characterName(for: entry.characterID) {
                                Text(characterName)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .accessibilityElement(children: .combine)
                    }
                    .onDelete(perform: deleteTimelineEntries)
                }

                Button("Record World Event…", systemImage: "plus.circle") {
                    showingNewEvent = true
                }
                .accessibilityIdentifier("world-add-event")

                Button("Add Diary Entry…", systemImage: "book.closed") {
                    showingNewDiary = true
                }
                .accessibilityIdentifier("world-add-diary")

                if !timelineEntries.isEmpty {
                    Button("Share Timeline CSV…", systemImage: "square.and.arrow.up") {
                        exportTimelineCSV()
                    }
                    .accessibilityIdentifier("world-export-timeline-csv")
                }
            }

            if !diaryEntries.isEmpty {
                Section("Character Diary & Emotion Arc") {
                    ForEach(diaryEntries) { entry in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text(characterName(for: entry.characterID) ?? String(localized: "Character"))
                                    .font(.headline)
                                Spacer()
                                if let mood = entry.mood, !mood.isEmpty {
                                    Text(mood)
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                            }
                            Text("\(entry.date) · \(entry.period.localizedText)")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            Text(entry.content)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
            }
        }
        .navigationTitle("World")
        .onAppear { loadTimeline() }
        .sheet(isPresented: $showingNewEvent) {
            NewWorldEntrySheet(
                kind: .event,
                defaultDate: formattedDate,
                defaultPeriod: period,
                characters: characters
            ) { entry in
                timelineEntries.append(entry)
                saveTimeline()
            }
        }
        .sheet(isPresented: $showingNewDiary) {
            NewWorldEntrySheet(
                kind: .diary,
                defaultDate: formattedDate,
                defaultPeriod: period,
                characters: characters
            ) { entry in
                timelineEntries.append(entry)
                saveTimeline()
            }
        }
        .sheet(item: $share) { item in
            ShareSheet(items: item.items).onDisappear { item.cleanUp() }
        }
        .task(id: session.snapshot) {
            do {
                let characters = try await session.contentEntries(.character)
                let locations = try await session.contentEntries(.location)
                try Task.checkCancellation()
                self.characters = characters
                self.locations = locations
                loaded = true
            }
            catch is CancellationError {}
            catch { model.report(error) }
        }
    }

    private var formattedDate: String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withFullDate]
        formatter.timeZone = .current
        return formatter.string(from: Date(timeIntervalSince1970: date))
    }

    private var sortedTimeline: [LocalTimelineEntry] {
        timelineEntries.sorted { left, right in
            if left.date != right.date { return left.date < right.date }
            if left.period.sortOrder != right.period.sortOrder { return left.period.sortOrder < right.period.sortOrder }
            return left.createdAt < right.createdAt
        }
    }

    private var visibleTimeline: [LocalTimelineEntry] {
        switch timelineFilter {
        case .all: sortedTimeline
        case .event: sortedTimeline.filter { $0.kind == .event }
        case .diary: sortedTimeline.filter { $0.kind == .diary }
        }
    }

    private var diaryEntries: [LocalTimelineEntry] {
        sortedTimeline.filter { $0.kind == .diary }
    }

    private func characterName(for id: String?) -> String? {
        guard let id, !id.isEmpty else { return nil }
        return characters.first(where: { $0.contentID == id })?.name ?? id
    }

    private func loadTimeline() {
        guard let data = UserDefaults.standard.data(forKey: timelineStorageKey),
              let decoded = try? JSONDecoder().decode([LocalTimelineEntry].self, from: data) else {
            return
        }
        timelineEntries = decoded
    }

    private func saveTimeline() {
        if let data = try? JSONEncoder().encode(timelineEntries) {
            UserDefaults.standard.set(data, forKey: timelineStorageKey)
        }
    }

    private func deleteTimelineEntries(at offsets: IndexSet) {
        let idsToDelete = Set(offsets.map { visibleTimeline[$0].id })
        timelineEntries.removeAll { idsToDelete.contains($0.id) }
        saveTimeline()
    }

    private func exportTimelineCSV() {
        func escapeCSV(_ field: String) -> String {
            if field.contains(where: { $0 == "," || $0 == "\"" || $0 == "\n" || $0 == "\r" }) {
                return "\"\(field.replacingOccurrences(of: "\"", with: "\"\""))\""
            }
            return field
        }
        let header = "date,period,kind,type,characterIds,mood,content"
        let rows = sortedTimeline.map { entry in
            [
                entry.date,
                entry.period.rawValue,
                entry.kind.rawValue,
                entry.eventType ?? "",
                entry.characterID ?? "",
                entry.mood ?? "",
                entry.content,
            ].map(escapeCSV).joined(separator: ",")
        }
        let csv = ([header] + rows).joined(separator: "\n") + "\n"
        do {
            share = try .file(name: "timeline.csv", data: Data(csv.utf8))
        }
        catch {
            model.report(error)
        }
    }

    private func advanceTime() {
        let periods = WorldPeriod.allCases
        guard let index = periods.firstIndex(of: period) else { return }
        period = periods[(index + 1) % periods.count]
        if period == .morning,
           let next = Calendar.current.date(byAdding: .day, value: 1, to: Date(timeIntervalSince1970: date)) {
            date = next.timeIntervalSince1970
        }
    }
}

private enum WorldPeriod: String, CaseIterable, Codable {
    case morning, afternoon, evening, night

    var title: LocalizedStringKey {
        switch self {
        case .morning: "Morning"
        case .afternoon: "Afternoon"
        case .evening: "Evening"
        case .night: "Night"
        }
    }

    var localizedText: String {
        switch self {
        case .morning: String(localized: "Morning")
        case .afternoon: String(localized: "Afternoon")
        case .evening: String(localized: "Evening")
        case .night: String(localized: "Night")
        }
    }

    var sortOrder: Int {
        switch self {
        case .morning: 0
        case .afternoon: 1
        case .evening: 2
        case .night: 3
        }
    }
}

private enum WorldPerspective: String, CaseIterable {
    case visitor, character, god

    var title: LocalizedStringKey {
        switch self {
        case .visitor: "Visitor"
        case .character: "Character"
        case .god: "Omniscient"
        }
    }
}

private enum TimelineFilter: String, CaseIterable {
    case all, event, diary

    var title: LocalizedStringKey {
        switch self {
        case .all: "All"
        case .event: "Events"
        case .diary: "Diaries"
        }
    }
}

private struct LocalTimelineEntry: Identifiable, Codable, Equatable {
    enum Kind: String, Codable {
        case event, diary
    }

    let id: UUID
    let kind: Kind
    let date: String
    let period: WorldPeriod
    let eventType: String?
    let characterID: String?
    let mood: String?
    let content: String
    let createdAt: TimeInterval
}

private struct NewWorldEntrySheet: View {
    let kind: LocalTimelineEntry.Kind
    let defaultDate: String
    let defaultPeriod: WorldPeriod
    let characters: [ContentEntry]
    let onSave: (LocalTimelineEntry) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var eventType = "manual"
    @State private var characterID = ""
    @State private var mood = ""
    @State private var content = ""

    var body: some View {
        NavigationStack {
            Form {
                if kind == .event {
                    Picker("Event Type", selection: $eventType) {
                        Text("Manual").tag("manual")
                        Text("Daily").tag("daily")
                        Text("Social").tag("social")
                        Text("Unexpected").tag("unexpected")
                        Text("Weather").tag("weather")
                    }
                }
                linkedPicker("Character", selection: $characterID, entries: characters)
                if kind == .diary {
                    TextField("Emotion / Mood", text: $mood)
                }
                Section(kind == .diary ? "Diary Content" : "Event Summary") {
                    TextField("Summary", text: $content, axis: .vertical)
                        .lineLimit(3...6)
                        .accessibilityIdentifier("world-entry-content")
                }
            }
            .navigationTitle(kind == .diary ? "Add Diary Entry" : "Record World Event")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        let trimmed = content.trimmingCharacters(in: .whitespacesAndNewlines)
                        let entry = LocalTimelineEntry(
                            id: UUID(),
                            kind: kind,
                            date: defaultDate,
                            period: defaultPeriod,
                            eventType: kind == .event ? eventType : nil,
                            characterID: characterID.isEmpty ? nil : characterID,
                            mood: mood.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : mood.trimmingCharacters(in: .whitespacesAndNewlines),
                            content: trimmed,
                            createdAt: Date.now.timeIntervalSince1970
                        )
                        onSave(entry)
                        dismiss()
                    }
                    .disabled(content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    .accessibilityIdentifier("world-entry-save")
                }
            }
        }
    }
}
