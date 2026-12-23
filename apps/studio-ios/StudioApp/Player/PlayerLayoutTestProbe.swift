#if targetEnvironment(simulator)
import WebKit

/// Read-only geometry for simulator UI tests. Repeated XCTest snapshots of a
/// changing WebKit subtree can block longer than the test's own timeout.
enum PlayerLayoutTestProbe {
    static func start(in web: WKWebView) -> Task<Void, Never>? {
        let args = ProcessInfo.processInfo.arguments
        guard args.contains("-studioUITesting"), args.contains("-studioMeasurePlayerLayout") else { return nil }
        let url = FileManager.default.temporaryDirectory.appending(path: "ui-tests/player-layout.json")
        try? FileManager.default.removeItem(at: url)
        return Task { [weak web] in
            var previous: Data?
            while !Task.isCancelled {
                guard let web else { break }
                if let window = web.window, let rows = try? await web.evaluateJavaScript(script) as? [[String: Any]],
                   !Task.isCancelled {
                    let frame = web.convert(web.bounds, to: window)
                    if !frame.isEmpty, let data = try? JSONSerialization.data(withJSONObject: [
                        "frame": [frame.minX, frame.minY, frame.width, frame.height], "rows": rows
                    ], options: .sortedKeys), data != previous {
                        do {
                            try data.write(to: url, options: .atomic)
                            previous = data
                        } catch { return }
                    }
                }
                try? await Task.sleep(for: .milliseconds(250))
            }
        }
    }

    // CSS pixels and simulator points can differ. Report viewport fractions
    // and exclude controls obscured by another DOM layer.
    private static let script = """
        Array.from(document.querySelectorAll('button, .dialog-content, .adv-black .print-words, .modal-close-button')).flatMap(el => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            if (!r.width || !r.height || !hit || !el.contains(hit) || !el.checkVisibility({opacityProperty: true})) return [];
            const label = el.matches('.modal-close-button') ? 'modal-close' : el.getAttribute('aria-label') || el.innerText.trim();
            return [{
                label, dialogue: el.matches('.dialog-content, .adv-black .print-words'),
                x: r.x / innerWidth, y: r.y / innerHeight, w: r.width / innerWidth, h: r.height / innerHeight
            }];
        })
        """
}
#endif
