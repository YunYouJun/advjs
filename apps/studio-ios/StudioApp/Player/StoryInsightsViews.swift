import StudioKit
import SwiftUI

struct BranchGraphView: View {
    let chapters: [StoryChapterSource]
    let analyze: (String) async throws -> BranchGraph

    @State private var selectedPath: String
    @State private var graph: BranchGraph?
    @State private var error: String?
    @State private var zoom = 1.0
    @GestureState private var magnification = 1.0

    init(chapters: [StoryChapterSource], initialPath: String? = nil, analyze: @escaping (String) async throws -> BranchGraph) {
        self.chapters = chapters
        self.analyze = analyze
        _selectedPath = State(initialValue: initialPath ?? chapters.first?.path ?? "")
    }

    private var activeChapter: StoryChapterSource? {
        chapters.first(where: { $0.path == selectedPath }) ?? chapters.first
    }

    var body: some View {
        List {
            if chapters.count > 1 {
                Section("Chapter") {
                    Picker("Chapter", selection: $selectedPath) {
                        ForEach(chapters) { chapter in
                            Text(chapter.title).tag(chapter.path)
                        }
                    }
                    .accessibilityIdentifier("branch-graph-chapter")
                }
            }
            if let graph {
                Section {
                    HStack {
                        LabeledContent("Scenes", value: "\(graph.sceneCount)")
                        Spacer()
                        if graph.deadOptions > 0 {
                            Label("\(graph.deadOptions) dead ends", systemImage: "exclamationmark.triangle")
                                .font(.caption)
                                .foregroundStyle(.orange)
                        }
                    }
                    BranchGraphCanvas(graph: graph, zoom: $zoom, magnification: magnification)
                        .simultaneousGesture(
                            MagnifyGesture()
                                .updating($magnification) { value, state, _ in state = value.magnification }
                                .onEnded { value in zoom = min(2.5, max(0.65, zoom * value.magnification)) }
                        )
                    Slider(value: $zoom, in: 0.65...2.5) { Text("Graph Zoom") }
                        .accessibilityIdentifier("branch-graph-zoom")
                } header: {
                    Text("Branch Graph")
                }

                Section("Nodes & Branches") {
                    let labels = Dictionary(uniqueKeysWithValues: graph.nodes.map { ($0.id, $0.label) })
                    ForEach(graph.nodes) { node in
                        let outgoing = graph.edges.filter { $0.from == node.id }
                        VStack(alignment: .leading, spacing: 4) {
                            HStack(spacing: 6) {
                                Image(systemName: node.kind.systemImage)
                                    .foregroundStyle(node.kind.tint)
                                Text(node.label)
                                    .font(.body.weight(node.kind == .scene || node.kind == .start ? .semibold : .regular))
                                Spacer()
                                Text(node.kind.title)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            ForEach(Array(outgoing.enumerated()), id: \.offset) { _, edge in
                                let target = labels[edge.to] ?? edge.to
                                Text(edge.label.map { "\($0) → \(target)" } ?? "→ \(target)")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                .accessibilityIdentifier("branch-graph-list")
            }
            else if let error {
                ContentUnavailableView("Branch Graph Unavailable", systemImage: "exclamationmark.triangle", description: Text(error))
            }
            else if chapters.isEmpty {
                ContentUnavailableView("No Chapters", systemImage: "book.pages", description: Text("Add an .adv.md chapter to view its branch graph."))
            }
            else {
                ProgressView()
                    .frame(maxWidth: .infinity)
            }
        }
        .navigationTitle("Branch Graph")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: activeChapter?.source) {
            graph = nil
            error = nil
            guard let source = activeChapter?.source else { return }
            do {
                graph = try await analyze(source)
            }
            catch is CancellationError {}
            catch {
                self.error = StudioAlert.describe(error)
            }
        }
    }
}

private struct BranchGraphCanvas: View {
    let graph: BranchGraph
    @Binding var zoom: Double
    let magnification: Double

    private var scale: CGFloat {
        min(2.5, max(0.65, zoom * magnification))
    }

    private var layout: (size: CGSize, points: [String: CGPoint]) {
        let levels = Self.levels(for: graph)
        let rowSpacing: CGFloat = 92 * scale
        let colSpacing: CGFloat = 156 * scale
        let maxColumns = max(1, levels.map(\.count).max() ?? 1)
        let width = max(320, CGFloat(maxColumns) * colSpacing + 80)
        let height = max(240, CGFloat(max(1, levels.count)) * rowSpacing + 60)

        var points: [String: CGPoint] = [:]
        for (rowIndex, row) in levels.enumerated() {
            let y = 44 + CGFloat(rowIndex) * rowSpacing
            let rowWidth = CGFloat(max(0, row.count - 1)) * colSpacing
            let startX = (width - rowWidth) / 2
            for (colIndex, node) in row.enumerated() {
                points[node.id] = CGPoint(x: startX + CGFloat(colIndex) * colSpacing, y: y)
            }
        }
        return (CGSize(width: width, height: height), points)
    }

    var body: some View {
        let computed = layout
        let kinds = Dictionary(uniqueKeysWithValues: graph.nodes.map { ($0.id, $0.kind) })
        ScrollView([.horizontal, .vertical]) {
            ZStack {
                Canvas { context, _ in
                    for edge in graph.edges {
                        guard let from = computed.points[edge.from], let to = computed.points[edge.to] else { continue }
                        var line = Path()
                        line.move(to: from)
                        let midY = (from.y + to.y) / 2
                        line.addCurve(to: to, control1: CGPoint(x: from.x, y: midY), control2: CGPoint(x: to.x, y: midY))
                        let color: Color = kinds[edge.to] == .dead ? .orange : (edge.label != nil ? .accentColor : .secondary)
                        context.stroke(line, with: .color(color), lineWidth: 1.5)
                    }
                }
                ForEach(graph.nodes) { node in
                    if let point = computed.points[node.id] {
                        Label(node.label, systemImage: node.kind.systemImage)
                            .font(.caption.weight(node.kind == .scene ? .semibold : .regular))
                            .lineLimit(1)
                            .frame(maxWidth: 132)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(.regularMaterial, in: .capsule)
                            .overlay(Capsule().stroke(node.kind.tint.opacity(0.45), lineWidth: 1))
                            .position(point)
                    }
                }
            }
            .frame(width: computed.size.width, height: computed.size.height)
            .accessibilityHidden(true)
        }
        .frame(height: 280)
    }

    private static func levels(for graph: BranchGraph) -> [[BranchGraph.Node]] {
        var depthByID: [String: Int] = ["start": 0]
        var queue = ["start"]
        var head = 0
        while head < queue.count {
            let current = queue[head]
            head += 1
            let nextDepth = (depthByID[current] ?? 0) + 1
            for edge in graph.edges where edge.from == current && depthByID[edge.to] == nil {
                depthByID[edge.to] = nextDepth
                queue.append(edge.to)
            }
        }
        let maxDepth = depthByID.values.max() ?? 0
        var grouped: [Int: [BranchGraph.Node]] = [:]
        for node in graph.nodes {
            let depth = depthByID[node.id] ?? (maxDepth + 1)
            grouped[depth, default: []].append(node)
        }
        return grouped.keys.sorted().compactMap { grouped[$0] }
    }
}

private extension BranchGraph.Node.Kind {
    var title: LocalizedStringKey {
        switch self {
        case .start: "Start"
        case .scene: "Scene"
        case .choices: "Choices"
        case .option: "Option"
        case .dead: "Dead End"
        case .end: "End"
        }
    }

    var systemImage: String {
        switch self {
        case .start: "play.circle.fill"
        case .scene: "photo"
        case .choices: "arrow.triangle.branch"
        case .option: "text.bubble"
        case .dead: "exclamationmark.triangle"
        case .end: "flag.checkered"
        }
    }

    var tint: Color {
        switch self {
        case .start: .accentColor
        case .scene: .indigo
        case .choices: .blue
        case .option: .secondary
        case .dead: .orange
        case .end: .green
        }
    }
}

struct StoryStatsView: View {
    let projectName: String
    let stats: StoryStatsSummary

    var body: some View {
        List {
            Section("Project") {
                LabeledContent("Name", value: projectName)
            }
            Section("Story Structure") {
                LabeledContent("Chapters", value: "\(stats.chapters)")
                LabeledContent("Program Nodes", value: "\(stats.programNodes)")
                LabeledContent("CG Gallery Items", value: "\(stats.galleryItems)")
                LabeledContent("Diagnostics", value: "\(stats.diagnostics)")
            }
            Section("Content & Assets") {
                LabeledContent("Characters", value: "\(stats.characters)")
                LabeledContent("Scenes", value: "\(stats.scenes)")
                LabeledContent("Locations", value: "\(stats.locations)")
                LabeledContent("Knowledge Base", value: "\(stats.knowledge)")
                LabeledContent("Audio Library", value: "\(stats.audios)")
            }
        }
        .accessibilityIdentifier("story-stats-list")
        .navigationTitle("Story Stats")
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct CgGalleryView: View {
    let items: [StoryGalleryItem]
    let projectRoot: URL?

    @State private var selectedItem: StoryGalleryItem?

    private let columns = [GridItem(.adaptive(minimum: 140), spacing: 12)]

    var body: some View {
        Group {
            if items.isEmpty {
                ContentUnavailableView(
                    "No CG Items",
                    systemImage: "photo.on.rectangle.angled",
                    description: Text("Declare gallery items in adv/settings/game.json to browse CG artwork here.")
                )
            }
            else {
                ScrollView {
                    LazyVGrid(columns: columns, spacing: 12) {
                        ForEach(items) { item in
                            Button {
                                selectedItem = item
                            } label: {
                                VStack(alignment: .leading, spacing: 6) {
                                    GalleryImageView(source: item.thumbnail ?? item.src, projectRoot: projectRoot)
                                        .frame(height: 100)
                                        .frame(maxWidth: .infinity)
                                        .clipShape(.rect(cornerRadius: 8))
                                    Text(item.title)
                                        .font(.caption.weight(.medium))
                                        .lineLimit(2)
                                        .foregroundStyle(.primary)
                                }
                                .padding(8)
                                .background(.background.secondary, in: .rect(cornerRadius: 12))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding()
                }
            }
        }
        .accessibilityIdentifier("cg-gallery-view")
        .navigationTitle("CG Gallery")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $selectedItem) { item in
            NavigationStack {
                VStack(spacing: 16) {
                    GalleryImageView(source: item.src, projectRoot: projectRoot)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .padding()
                    if let alt = item.alt, !alt.isEmpty {
                        Text(alt)
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                            .padding(.horizontal)
                    }
                }
                .navigationTitle(item.title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") { selectedItem = nil }
                    }
                }
            }
        }
    }
}

private struct GalleryImageView: View {
    let source: String
    let projectRoot: URL?

    var body: some View {
        if let localImage = resolveLocalImage() {
            Image(uiImage: localImage)
                .resizable()
                .scaledToFit()
        }
        else if let url = URL(string: source), url.scheme == "https" {
            AsyncImage(url: url) { phase in
                if let image = phase.image {
                    image.resizable().scaledToFit()
                }
                else {
                    placeholder
                }
            }
        }
        else {
            placeholder
        }
    }

    private var placeholder: some View {
        ZStack {
            Color.secondary.opacity(0.12)
            Image(systemName: "photo")
                .foregroundStyle(.secondary)
        }
    }

    private func resolveLocalImage() -> UIImage? {
        guard let projectRoot else { return nil }
        let segments: [String]
        if let url = URL(string: source), let parsed = PlayerSchemeHandler.segments(of: url) {
            segments = parsed
        }
        else if !source.contains("://") {
            let parts = source.split(separator: "/").map(String.init)
            guard !parts.isEmpty, !parts.contains(".."), !parts.contains(".") else { return nil }
            segments = parts
        }
        else {
            return nil
        }
        var target = projectRoot
        for segment in segments {
            target.append(path: segment, directoryHint: .notDirectory)
        }
        let resolvedRoot = projectRoot.resolvingSymlinksInPath().path(percentEncoded: false)
        let resolvedTarget = target.resolvingSymlinksInPath().path(percentEncoded: false)
        guard resolvedTarget.hasPrefix(resolvedRoot) else { return nil }
        return UIImage(contentsOfFile: resolvedTarget)
    }
}
