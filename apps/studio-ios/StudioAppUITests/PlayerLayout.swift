import XCTest

/// Wait on the rendered DOM without a WebKit accessibility query. Interactions
/// still go through XCTest and UIKit hit testing at the measured location.
struct PlayerLayout: Decodable {
    struct Row: Decodable {
        let label: String
        let dialogue: Bool
        let x, y, w, h: CGFloat
    }
    let frame: [CGFloat]
    let rows: [Row]

    @MainActor
    struct Reader {
        let app: XCUIApplication
        let url: URL

        @discardableResult
        func target(_ label: String, timeout: TimeInterval = 12) throws -> CGRect {
            let deadline = ContinuousClock.now + .seconds(timeout)
            var last: PlayerLayout?
            repeat {
                if let data = try? Data(contentsOf: url),
                   let layout = try? JSONDecoder().decode(PlayerLayout.self, from: data), layout.frame.count == 4 {
                    last = layout
                    if let row = layout.rows.first(where: { $0.dialogue ? $0.label.contains(label) : $0.label == label }) {
                        let f = layout.frame
                        return CGRect(x: f[0] + row.x * f[2], y: f[1] + row.y * f[3],
                                      width: row.w * f[2], height: row.h * f[3])
                    }
                }
                RunLoop.current.run(until: Date().addingTimeInterval(0.1))
            } while ContinuousClock.now < deadline
            let visible = last?.rows.map(\.label).joined(separator: ", ") ?? "no layout received"
            throw NSError(domain: "PlayerLayout", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "Missing rendered control '\(label)'. Visible: \(visible)"
            ])
        }

        func tap(_ label: String) throws {
            let rect = try target(label)
            app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: rect.midX, dy: rect.midY)).tap()
        }
    }
}
