import Foundation

/// Canonical production origin for ADV.JS Studio links.
///
/// Native apps never derive public share links from the runtime WebView/device origin.
public enum StudioCanonicalLinks {
    public static let canonicalOrigin = URL(string: "https://studio.advjs.org")!
    public static let recognizedHosts: Set<String> = ["studio.advjs.org", "advjs.yunle.fun"]

    public static func projectShareURL(projectID: String) -> URL? {
        guard isSafeSegment(projectID) else { return nil }
        return canonicalOrigin.appending(components: "share", projectID)
    }

    public static func shortLinkURL(code: String) -> URL? {
        guard isSafeSegment(code) else { return nil }
        return canonicalOrigin.appending(components: "s", code)
    }

    public static func creatorURL(uid: String) -> URL? {
        guard isSafeSegment(uid) else { return nil }
        return canonicalOrigin.appending(components: "creator", uid)
    }

    public static func isSafeSegment(_ value: String) -> Bool {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              trimmed == value,
              trimmed.count <= 256,
              trimmed != ".",
              trimmed != "..",
              !trimmed.contains("/"),
              !trimmed.contains("\\"),
              trimmed.rangeOfCharacter(from: .whitespacesAndNewlines) == nil
        else { return false }
        return true
    }
}

/// Supported Universal Link routes handled natively inside ADV.JS Studio.
public enum StudioUniversalLink: Equatable, Hashable, Sendable, Identifiable {
    case projectShare(projectID: String)
    case shortLink(code: String)
    case creator(uid: String)

    public var id: String { canonicalURL.absoluteString }

    public var canonicalURL: URL {
        switch self {
        case .projectShare(let projectID):
            StudioCanonicalLinks.projectShareURL(projectID: projectID) ?? StudioCanonicalLinks.canonicalOrigin
        case .shortLink(let code):
            StudioCanonicalLinks.shortLinkURL(code: code) ?? StudioCanonicalLinks.canonicalOrigin
        case .creator(let uid):
            StudioCanonicalLinks.creatorURL(uid: uid) ?? StudioCanonicalLinks.canonicalOrigin
        }
    }

    public var title: String {
        switch self {
        case .projectShare(let projectID): projectID
        case .shortLink(let code): "/s/\(code)"
        case .creator(let uid): uid
        }
    }

    /// Parses canonical HTTPS links (`https://studio.advjs.org/...` or `https://advjs.yunle.fun/...`).
    /// Rejects non-HTTPS schemes, unknown hosts, and path-traversal or multi-segment injections.
    public static func parse(_ url: URL) -> StudioUniversalLink? {
        guard let components = URLComponents(url: url, resolvingAgainstBaseURL: true),
              components.scheme?.lowercased() == "https",
              let host = components.host?.lowercased(),
              StudioCanonicalLinks.recognizedHosts.contains(host),
              components.user == nil,
              components.password == nil
        else { return nil }

        let parts = url.pathComponents.filter { $0 != "/" }
        guard parts.count == 2 else { return nil }
        let prefix = parts[0]
        let segment = parts[1]
        guard StudioCanonicalLinks.isSafeSegment(segment) else { return nil }

        switch prefix {
        case "share":
            return .projectShare(projectID: segment)
        case "s":
            return .shortLink(code: segment)
        case "creator":
            return .creator(uid: segment)
        default:
            return nil
        }
    }
}
