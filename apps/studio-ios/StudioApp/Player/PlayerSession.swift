import Foundation
import Observation
import OSLog
import StudioKit
import WebKit

struct PlayerIssue: Identifiable {
    let id = UUID()
    let code: String
    let message: String
    let location: SourceLocation?

    init(code: String, message: String, location: SourceLocation? = nil) {
        self.code = code
        self.message = message
        self.location = location
    }

    init(_ diagnostic: EngineDiagnostic) {
        self.init(code: diagnostic.code, message: diagnostic.message, location: diagnostic.location)
    }
}

struct StoryChapterSource: Identifiable, Hashable, Sendable {
    var id: String { path }
    let path: String
    let title: String
    let source: String
}

struct StoryGalleryItem: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let title: String
    let src: String
    let thumbnail: String?
    let alt: String?
    let chapterId: String?

    static func decode(from gameConfigJSON: Data?) -> [StoryGalleryItem] {
        struct Wrapper: Decodable {
            struct Gallery: Decodable {
                let items: [StoryGalleryItem]?
            }
            let gallery: Gallery?
        }
        guard let gameConfigJSON,
              let wrapper = try? JSONDecoder().decode(Wrapper.self, from: gameConfigJSON) else {
            return []
        }
        return wrapper.gallery?.items ?? []
    }
}

struct StoryStatsSummary: Equatable, Sendable {
    let chapters: Int
    let programNodes: Int
    let characters: Int
    let scenes: Int
    let locations: Int
    let audios: Int
    let knowledge: Int
    let diagnostics: Int
    let galleryItems: Int

    init(
        chapters: Int = 0,
        programNodes: Int = 0,
        characters: Int = 0,
        scenes: Int = 0,
        locations: Int = 0,
        audios: Int = 0,
        knowledge: Int = 0,
        diagnostics: Int = 0,
        galleryItems: Int = 0
    ) {
        self.chapters = chapters
        self.programNodes = programNodes
        self.characters = characters
        self.scenes = scenes
        self.locations = locations
        self.audios = audios
        self.knowledge = knowledge
        self.diagnostics = diagnostics
        self.galleryItems = galleryItems
    }
}

struct PlayerLaunch: Identifiable {
    let id = UUID()
    let projectID: UUID
    let projectName: String
    let projectRoot: URL
    let paths: [String]
    let build: EnginePlayerBuild
    let start: RuntimeAddress
    let chapterSources: [StoryChapterSource]
    let stats: StoryStatsSummary
    let galleryItems: [StoryGalleryItem]

    var programDigest: String {
        PlaytestSaveStore.programDigest(build.programJSON)
    }
}

enum PlayerSessionError: Error {
    case unavailable
    case timedOut
    case restoreRejected
}

struct CapturedPlaytestSnapshot: Sendable {
    let chapterId: String
    let nodeId: String
    let chapterTitle: String?
    let previewText: String?
    let snapshotJSON: Data
}

struct PlayerInspectorSnapshot: Codable, Sendable {
    struct Stage: Codable, Sendable {
        let background: String
        let cg: String
        let bgm: String?
        let tachies: [String: String]
        let activeActivity: String?
    }

    struct Choice: Codable, Sendable {
        let id: String
        let text: String
    }

    struct TraceEntry: Codable, Sendable {
        let chapterId: String
        let nodeId: String
        let kind: String?
        let timestamp: Double
    }

    struct Diagnostic: Codable, Sendable {
        let code: String
        let severity: String
        let message: String
    }

    let cursor: RuntimeAddress
    let chapterTitle: String?
    let nodeKind: String?
    let variables: [String: ContentValue]
    let stage: Stage
    let choices: [Choice]
    let checkpointsCount: Int
    let trace: [TraceEntry]
    let diagnostics: [Diagnostic]
}

nonisolated struct PlayerFold: Equatable, Sendable {
    enum Axis: String { case horizontal, vertical }

    let axis: Axis
    let start: Double
    let end: Double

    init?(frame: CGRect, bounds: CGSize) {
        let horizontal = frame.width > frame.height
        let length = horizontal ? bounds.height : bounds.width
        let lower = horizontal ? frame.minY : frame.minX
        let upper = horizontal ? frame.maxY : frame.maxX
        // A reserved region can touch an edge on the closed display.
        guard lower > 0, lower <= upper, upper < length else { return nil }
        axis = horizontal ? .horizontal : .vertical
        start = lower / length
        end = upper / length
    }

    var properties: [String: Any] { ["axis": axis.rawValue, "start": start, "end": end] }
}

@MainActor
@Observable
final class PlayerSession: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    enum Command: String { case restart, back, chapter, pause, resume, dispose }
    enum StartupStage: Int, CaseIterable {
        case preparing, openingWebView, loadingResources, renderingScene

        var title: LocalizedStringResource {
            switch self {
            case .preparing: "Preparing the offline player"
            case .openingWebView: "Opening the game view"
            case .loadingResources: "Loading the bundled runtime"
            case .renderingScene: "Rendering the first scene"
            }
        }
    }

    private enum Phase: Equatable {
        case idle, starting(StartupStage), playing, closed
    }

    var startupStage: StartupStage? {
        switch phase {
        case .idle: .preparing
        case .starting(let stage): stage
        case .playing, .closed: nil
        }
    }

    private struct Event: Decodable {
        enum Kind: String, Decodable {
            case ready, loaded, diagnostic, snapshot, restored, inspector
            case settingsOpen = "settings.open"
            case settingsChanged = "settings.changed"
        }
        struct SnapshotSummary: Decodable {
            let chapterId: String
            let nodeId: String
            let chapterTitle: String?
            let text: String?
        }

        let type: Kind
        let `protocol`: Int
        let requestId: String?
        let chapterId: String?
        let nodeId: String?
        let code: String?
        let severity: EngineDiagnostic.Severity?
        let message: String?
        let snapshot: ContentValue?
        let summary: SnapshotSummary?
        let ok: Bool?
        let error: String?
        let inspector: PlayerInspectorSnapshot?
        let settings: PlayerSettingsSnapshot?
        let preferences: [String: ContentValue]?
        let globalPreferences: [String: ContentValue]?
        let sections: [PlayerSettingsSnapshot.Group]?
    }

    private struct Request: Encodable {
        let `protocol` = 1
        let type: String
        let chapterId: String?
    }

    let launch: PlayerLaunch
    private(set) var webView: WKWebView?
    private(set) var isPlaying = false
    private(set) var issue: PlayerIssue?
    private(set) var address: RuntimeAddress?
    private var phase = Phase.idle
    private var schemeHandler: PlayerSchemeHandler?
    private var timeout: Task<Void, Never>?
    #if DEBUG
    private var audioMeasurement: Task<Void, Never>?
    #endif
    #if targetEnvironment(simulator)
    private var layoutMeasurement: Task<Void, Never>?
    #endif
    private var active = true
    private var mediaSuspended = false
    private var fold: PlayerFold?
    @ObservationIgnored private var loadedFold: PlayerFold?
    @ObservationIgnored private var snapshotContinuations: [String: CheckedContinuation<CapturedPlaytestSnapshot, Error>] = [:]
    @ObservationIgnored private var restoreContinuations: [String: CheckedContinuation<RuntimeAddress, Error>] = [:]
    @ObservationIgnored private var inspectorContinuations: [String: CheckedContinuation<PlayerInspectorSnapshot, Error>] = [:]
    // Safe to share across windows. The rules contain no project/session data.
    private static var cachedRules: WKContentRuleList?
    private let logger = Logger(subsystem: "org.advjs.studio", category: "OfflinePlayer")

    init(launch: PlayerLaunch) {
        self.launch = launch
    }

    func open() async {
        guard phase == .idle else { return }
        phase = .starting(.preparing)
        logger.info("Preparing WebKit player")
        Self.logFootprint("before WebView", with: logger)
        guard let resourceRoot = Bundle.main.resourceURL?.appending(path: "OfflinePlayer.bundle"),
              let html = try? String(contentsOf: resourceRoot.appending(path: "index.html"), encoding: .utf8) else {
            fail("PLAYER_BUNDLE_MISSING", String(localized: "The offline player is missing from this build."))
            return
        }
        trackStartupProgress()
        do {
            let rules = try await Self.contentRules()
            guard !Task.isCancelled, phase == .starting(.preparing) else { return }
            let handler = PlayerSchemeHandler(playerRoot: resourceRoot, projectRoot: launch.projectRoot, projectPaths: launch.paths) {
                [weak self] code, path in
                self?.issue = PlayerIssue(code: code, message: String(localized: "Couldn’t load resource “\(path)”."))
            }
            let configuration = WKWebViewConfiguration()
            configuration.websiteDataStore = .nonPersistent()
            configuration.setURLSchemeHandler(handler, forURLScheme: PlayerSchemeHandler.scheme)
            configuration.allowsInlineMediaPlayback = true
            configuration.mediaTypesRequiringUserActionForPlayback = []
            configuration.defaultWebpagePreferences.allowsContentJavaScript = true
            configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
            configuration.userContentController.add(rules)
            configuration.userContentController.add(WeakPlayerHandler(self), name: "advPlayer")
            configuration.userContentController.addUserScript(WKUserScript(
                source: """
                const report = (code, message) => window.webkit.messageHandlers.advPlayer.postMessage(
                    { protocol: 1, type: 'diagnostic', severity: 'error', code, message }
                );
                window.addEventListener('error', event => {
                    if (event.target?.tagName === 'SCRIPT')
                        report('PLAYER_BUNDLE_SCRIPT', 'The bundled player script could not be loaded.');
                }, true);
                """,
                injectionTime: .atDocumentStart, forMainFrameOnly: true
            ))
            #if DEBUG
            if PlayerAudioTestProbe.enabled {
                configuration.userContentController.addUserScript(PlayerAudioTestProbe.script)
            }
            #endif
            let webView = WKWebView(frame: .zero, configuration: configuration)
            webView.navigationDelegate = self
            webView.scrollView.contentInsetAdjustmentBehavior = .never
            webView.scrollView.isScrollEnabled = false
            webView.isOpaque = false
            webView.backgroundColor = .black
            schemeHandler = handler
            self.webView = webView
            startNavigation(in: webView, html: html)
            setActive(active)
        }
        catch {
            fail("PLAYER_RESTRICTIONS", String(localized: "Couldn’t initialize offline playback."))
        }
    }

    private static func contentRules() async throws -> WKContentRuleList {
        if let cachedRules { return cachedRules }
        guard let store = WKContentRuleListStore.default() else { throw URLError(.cannotLoadFromNetwork) }
        let identifier = "advjs-offline-player-v1"
        if let existing = try? await store.contentRuleList(forIdentifier: identifier) {
            cachedRules = existing
            return existing
        }
        guard let rules = try await store.compileContentRuleList(
            forIdentifier: identifier,
            encodedContentRuleList: #"[{"trigger":{"url-filter":"^http"},"action":{"type":"block"}},{"trigger":{"url-filter":"^ws"},"action":{"type":"block"}},{"trigger":{"url-filter":"^ftp:"},"action":{"type":"block"}},{"trigger":{"url-filter":"^file:"},"action":{"type":"block"}}]"#
        ) else { throw URLError(.cannotLoadFromNetwork) }
        cachedRules = rules
        return rules
    }

    private func startNavigation(in webView: WKWebView, html: String) {
        phase = .starting(.openingWebView)
        logger.info("Loading bundled player page")
        let request = URLRequest(url: PlayerSchemeHandler.entryURL)
        // Serve the trusted entry document directly, with its original URL for
        // relative bundled assets. Project media still uses the restricted scheme.
        webView.loadSimulatedRequest(request, responseHTML: html)
        trackStartupProgress()
    }

    /// Allow time for each launch milestone while still detecting a stalled WebKit process.
    private func trackStartupProgress() {
        timeout?.cancel()
        timeout = Task { [weak self] in
            try? await Task.sleep(for: .seconds(30))
            guard !Task.isCancelled, let self, case .starting(let stage) = phase else { return }
            logger.error("Offline player timed out in launch step \(stage.rawValue + 1, privacy: .public)")
            fail("PLAYER_TIMEOUT", String(localized: "The offline player took too long to start."))
        }
    }

    func close() {
        guard phase != .closed else { return }
        phase = .closed
        #if targetEnvironment(simulator)
        layoutMeasurement?.cancel()
        layoutMeasurement = nil
        #endif
        timeout?.cancel()
        timeout = nil
        #if DEBUG
        audioMeasurement?.cancel()
        audioMeasurement = nil
        #endif
        if let webView {
            webView.setAllMediaPlaybackSuspended(true, completionHandler: nil)
            webView.evaluateJavaScript("globalThis.advPlayerHost?.receive({type:'dispose',protocol:1})", completionHandler: nil)
            webView.configuration.userContentController.removeScriptMessageHandler(forName: "advPlayer")
            webView.stopLoading()
            webView.navigationDelegate = nil
            webView.removeFromSuperview()
        }
        schemeHandler?.close()
        schemeHandler = nil
        cancelPendingRequests(with: CancellationError())
        Task { [weak releasedView = webView, logger] in
            try? await Task.sleep(for: .seconds(2))
            logger.info("WebView retained after close: \(releasedView != nil, privacy: .public)")
            Self.logFootprint("2 seconds after close", with: logger)
        }
        webView = nil
        logger.info("Closed offline player session")
    }

    func setActive(_ active: Bool) {
        self.active = active
        if let webView, mediaSuspended == active {
            mediaSuspended = !active
            let suspended = mediaSuspended
            webView.setAllMediaPlaybackSuspended(suspended) { [logger] in
                logger.info("WebKit media suspension completed: \(suspended, privacy: .public)")
            }
        }
        if phase == .playing { send(active ? .resume : .pause) }
    }

    func send(_ command: Command, chapterId: String? = nil) {
        guard isPlaying, phase == .playing else { return }
        Task {
            do {
                let data = try JSONEncoder().encode(Request(type: command.rawValue, chapterId: chapterId))
                try await dispatch(String(decoding: data, as: UTF8.self))
            }
            catch {
                guard isPlaying else { return }
                fail("PLAYER_BRIDGE", String(localized: "The offline player couldn’t complete the command."))
            }
        }
    }

    func requestSnapshot() async throws -> CapturedPlaytestSnapshot {
        guard isPlaying, phase == .playing else { throw PlayerSessionError.unavailable }
        let requestId = UUID().uuidString
        return try await withBridgeTimeout(store: { self.snapshotContinuations[requestId] = $0 }, cancel: { [weak self] error in
            self?.snapshotContinuations.removeValue(forKey: requestId)?.resume(throwing: error)
        }) { [weak self] in
            let payload = try JSONSerialization.data(withJSONObject: [
                "type": "snapshot.request", "protocol": 1, "requestId": requestId,
            ])
            try await self?.dispatch(String(decoding: payload, as: UTF8.self))
        }
    }

    func restore(snapshotJSON: Data) async throws -> RuntimeAddress {
        guard isPlaying, phase == .playing else { throw PlayerSessionError.unavailable }
        let snapshotObject = try JSONSerialization.jsonObject(with: snapshotJSON)
        let requestId = UUID().uuidString
        let restored = try await withBridgeTimeout(store: { self.restoreContinuations[requestId] = $0 }, cancel: { [weak self] error in
            self?.restoreContinuations.removeValue(forKey: requestId)?.resume(throwing: error)
        }) { [weak self] in
            let payload = try JSONSerialization.data(withJSONObject: [
                "type": "restore", "protocol": 1, "requestId": requestId, "snapshot": snapshotObject,
            ])
            try await self?.dispatch(String(decoding: payload, as: UTF8.self))
        }
        address = restored
        return restored
    }

    func requestInspector() async throws -> PlayerInspectorSnapshot {
        guard isPlaying, phase == .playing else { throw PlayerSessionError.unavailable }
        let requestId = UUID().uuidString
        return try await withBridgeTimeout(store: { self.inspectorContinuations[requestId] = $0 }, cancel: { [weak self] error in
            self?.inspectorContinuations.removeValue(forKey: requestId)?.resume(throwing: error)
        }) { [weak self] in
            let payload = try JSONSerialization.data(withJSONObject: [
                "type": "inspect.request", "protocol": 1, "requestId": requestId,
            ])
            try await self?.dispatch(String(decoding: payload, as: UTF8.self))
        }
    }

    private func withBridgeTimeout<Value>(
        store: (CheckedContinuation<Value, Error>) -> Void,
        cancel: @escaping @MainActor (Error) -> Void,
        send: @escaping @MainActor () async throws -> Void
    ) async throws -> Value {
        try await withCheckedThrowingContinuation { continuation in
            store(continuation)
            let timeoutTask = Task { @MainActor in
                try? await Task.sleep(for: .seconds(10))
                guard !Task.isCancelled else { return }
                cancel(PlayerSessionError.timedOut)
            }
            Task { @MainActor in
                do {
                    try await send()
                }
                catch {
                    timeoutTask.cancel()
                    cancel(error)
                }
            }
        }
    }

    private func cancelPendingRequests(with error: Error) {
        let snapshots = snapshotContinuations.values
        snapshotContinuations.removeAll()
        for continuation in snapshots { continuation.resume(throwing: error) }
        let restores = restoreContinuations.values
        restoreContinuations.removeAll()
        for continuation in restores { continuation.resume(throwing: error) }
        let inspectors = inspectorContinuations.values
        inspectorContinuations.removeAll()
        for continuation in inspectors { continuation.resume(throwing: error) }
    }

    func updateFold(_ newValue: PlayerFold?) {
        guard fold != newValue else { return }
        fold = newValue
        sendFold()
    }

    private func sendFold() {
        guard phase == .playing else { return }
        let value = fold
        Task {
            guard phase == .playing, fold == value else { return }
            do {
                let data = try JSONSerialization.data(withJSONObject: [
                    "type": "fold", "protocol": 1, "fold": value?.properties as Any? ?? NSNull(),
                ])
                try await dispatch(String(decoding: data, as: UTF8.self))
            }
            catch { logger.debug("Could not update the player fold layout") }
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard phase != .closed, message.name == "advPlayer", message.webView === webView,
              message.frameInfo.isMainFrame,
              webView?.url == PlayerSchemeHandler.entryURL || message.frameInfo.request.url == PlayerSchemeHandler.entryURL else { return }
        guard let data = try? JSONSerialization.data(withJSONObject: message.body, options: [.fragmentsAllowed]),
              let event = try? JSONDecoder().decode(Event.self, from: data), event.protocol == 1 else {
            fail("PLAYER_PROTOCOL", String(localized: "The offline player sent an invalid message."))
            return
        }
        switch event.type {
        case .settingsOpen:
            if isPlaying { settings = event.settings }
        case .settingsChanged:
            if let sections = event.sections { settings?.sections = sections }
            if let global = event.globalPreferences, let data = try? JSONEncoder().encode(global) {
                UserDefaults.standard.set(data, forKey: globalPreferencesKey)
            }
            if let preferences = event.preferences, let data = try? JSONEncoder().encode(preferences) {
                UserDefaults.standard.set(data, forKey: preferencesKey)
            }
        case .ready:
            guard phase == .starting(.openingWebView) || phase == .starting(.loadingResources) else { return }
            phase = .starting(.renderingScene)
            logger.info("Offline player bridge ready")
            trackStartupProgress()
            Task { await load() }
        case .loaded:
            guard phase == .starting(.renderingScene), let chapter = event.chapterId, let node = event.nodeId else { return }
            timeout?.cancel()
            address = RuntimeAddress(chapterId: chapter, nodeId: node)
            phase = .playing
            isPlaying = true
            if issue?.code == "PLAYER_TIMEOUT" { issue = nil }
            logger.info("Offline player rendered its first node")
            Self.logFootprint("first node", with: logger)
            #if DEBUG
            if PlayerAudioTestProbe.enabled, let webView {
                audioMeasurement = Task { await PlayerAudioTestProbe.measure(in: webView) }
            }
            #endif
            #if targetEnvironment(simulator)
            if let webView { layoutMeasurement = PlayerLayoutTestProbe.start(in: webView) }
            #endif
            setActive(active)
            // The display may have changed while the first node was rendering.
            if fold != loadedFold { sendFold() }
        case .diagnostic:
            guard let code = event.code, let text = event.message, let severity = event.severity else { return }
            if code == "PLAYER_BUNDLE_SCRIPT" {
                fail(code, String(localized: "Couldn’t load the offline player."))
            }
            else if severity == .error && !isPlaying { fail(code, text) }
            else { issue = PlayerIssue(code: code, message: text) }
        case .snapshot:
            guard let requestId = event.requestId,
                  let continuation = snapshotContinuations.removeValue(forKey: requestId) else { return }
            guard let snapshot = event.snapshot, let summary = event.summary,
                  let encoded = try? JSONEncoder().encode(snapshot) else {
                continuation.resume(throwing: PlayerSessionError.unavailable)
                return
            }
            continuation.resume(returning: CapturedPlaytestSnapshot(
                chapterId: summary.chapterId,
                nodeId: summary.nodeId,
                chapterTitle: summary.chapterTitle,
                previewText: summary.text,
                snapshotJSON: encoded
            ))
        case .restored:
            guard let requestId = event.requestId,
                  let continuation = restoreContinuations.removeValue(forKey: requestId) else { return }
            if event.ok == true, let chapter = event.chapterId, let node = event.nodeId {
                continuation.resume(returning: RuntimeAddress(chapterId: chapter, nodeId: node))
            }
            else {
                continuation.resume(throwing: PlayerSessionError.restoreRejected)
            }
        case .inspector:
            guard let requestId = event.requestId,
                  let continuation = inspectorContinuations.removeValue(forKey: requestId) else { return }
            guard let inspector = event.inspector else {
                continuation.resume(throwing: PlayerSessionError.unavailable)
                return
            }
            continuation.resume(returning: inspector)
        }
    }

    private(set) var settings: PlayerSettingsSnapshot?
    var showWebSettings = false
    private let globalPreferencesKey = "advjs.player.settings.v1.global"
    private var preferencesKey: String { "advjs.player.settings.v1.\(launch.projectID.uuidString)" }
    private var pendingPreferences: [String: ContentValue] = [:]
    private var preferenceTimer: Task<Void, Never>?

    func updatePreference(_ key: String, _ value: ContentValue, continuous: Bool = false) {
        settings?.values[key] = value
        pendingPreferences[key] = value
        guard continuous else { flushPreferences(); return }
        if preferenceTimer == nil {
            preferenceTimer = Task {
                try? await Task.sleep(for: .milliseconds(80))
                if !Task.isCancelled { flushPreferences() }
            }
        }
    }

    func flushPreferences() {
        preferenceTimer?.cancel()
        preferenceTimer = nil
        guard !pendingPreferences.isEmpty else { return }
        sendSettings("settings.patch", patch: pendingPreferences)
        pendingPreferences.removeAll()
    }

    func saveGlobalPreferences() {
        flushPreferences()
        sendSettings("settings.saveGlobal")
    }

    func resetPreferences() {
        pendingPreferences.removeAll()
        flushPreferences()
        sendSettings("settings.reset")
    }

    func closeSettings() {
        flushPreferences()
        sendSettings("settings.close", web: showWebSettings)
        settings = nil
        showWebSettings = false
    }

    private func sendSettings(_ type: String, patch: [String: ContentValue] = [:], web: Bool = false) {
        let command: [String: ContentValue] = [
            "protocol": .number(1), "type": .string(type), "patch": .object(patch), "web": .bool(web)
        ]
        Task {
            do {
                let data = try JSONEncoder().encode(command)
                try await dispatch(String(decoding: data, as: UTF8.self))
            } catch {
                fail("PLAYER_BRIDGE", String(localized: "The offline player couldn’t complete the command."))
            }
        }
    }

    private func load() async {
        do {
            guard let config = launch.build.gameConfigJSON, let program = launch.build.programJSON else {
                fail("PLAYER_BUILD", String(localized: "The project couldn’t be prepared for playback."))
                return
            }
            loadedFold = fold
            let language = Bundle.main.preferredLocalizations.first ?? "en"
            let locale = language.hasPrefix("zh") ? "zh-CN" : (language.hasPrefix("ja") ? "ja" : "en")
            func preferences(_ key: String) -> [String: Any] {
                UserDefaults.standard.data(forKey: key)
                    .flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
            }
            let properties = try JSONSerialization.data(withJSONObject: [
                "type": "load", "protocol": 1, "colorScheme": launch.build.colorScheme.rawValue,
                "locale": locale,
                "settings": ["version": 1, "preferences": preferences(preferencesKey),
                             "globalPreferences": preferences(globalPreferencesKey)] as [String: Any],
                "fold": fold?.properties as Any? ?? NSNull(),
                "gameConfig": JSONSerialization.jsonObject(with: config),
                "program": JSONSerialization.jsonObject(with: program),
                "address": ["chapterId": launch.start.chapterId, "nodeId": launch.start.nodeId],
            ])
            try await dispatch(String(decoding: properties, as: UTF8.self))
        }
        catch {
            fail("PLAYER_BRIDGE", String(localized: "The offline player couldn’t start the game."))
        }
    }

    private func dispatch(_ json: String) async throws {
        guard let webView, phase != .closed else { return }
        _ = try await webView.callAsyncJavaScript(
            "return await globalThis.advPlayerHost.receive(JSON.parse(json))",
            arguments: ["json": json], in: nil, contentWorld: .page
        )
    }

    private static func logFootprint(_ point: String, with logger: Logger) {
        guard let bytes = ProcessMemory.footprint() else { return }
        logger.info("StudioApp footprint \(point, privacy: .public): \(bytes, privacy: .public) bytes")
    }

    private func fail(_ code: String, _ text: String) {
        guard phase != .closed else { return }
        logger.error("Offline player reported \(code, privacy: .public)")
        issue = PlayerIssue(code: code, message: text)
        if !isPlaying { timeout?.cancel() }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        let allowed = phase == .starting(.openingWebView) && action.request.url == PlayerSchemeHandler.entryURL
            && action.targetFrame?.isMainFrame == true
        logger.info("Bundled navigation policy: \(allowed, privacy: .public)")
        if allowed { trackStartupProgress() }
        decisionHandler(allowed ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        logger.info("Bundled player page committed")
        if phase == .starting(.openingWebView) {
            phase = .starting(.loadingResources)
            trackStartupProgress()
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        logger.info("Bundled player page navigation finished")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
        fail("PLAYER_NAVIGATION", String(localized: "Couldn’t load the offline player."))
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
        fail("PLAYER_NAVIGATION", String(localized: "Couldn’t load the offline player."))
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        isPlaying = false
        cancelPendingRequests(with: PlayerSessionError.unavailable)
        fail("PLAYER_TERMINATED", String(localized: "The game stopped. Close the player and try again."))
    }
}

private final class WeakPlayerHandler: NSObject, WKScriptMessageHandler {
    weak var session: PlayerSession?

    init(_ session: PlayerSession) { self.session = session }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        session?.userContentController(userContentController, didReceive: message)
    }
}
