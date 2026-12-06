@preconcurrency import CoreSpotlight
import Foundation
import StudioKit
import UniformTypeIdentifiers

/// Indexes ADV.JS Studio projects and characters in CoreSpotlight (`P7`).
@MainActor
enum StudioSpotlightIndexer {
    private static let domainIdentifier = "org.advjs.studio.index"
    private static let projectPrefix = "advjs:project:"
    private static let characterPrefix = "advjs:character:"

    static func indexProjects(_ projects: [ProjectSummary]) {
        guard CSSearchableIndex.isIndexingAvailable(),
              !ProcessInfo.processInfo.arguments.contains("-studioUITesting")
        else { return }

        let items = projects.map { project in
            let attributes = CSSearchableItemAttributeSet(contentType: .content)
            attributes.title = project.name
            attributes.contentDescription = project.summary ?? String(localized: "ADV.JS visual novel project")
            attributes.keywords = ["ADV.JS", "Visual Novel", project.name]
            attributes.domainIdentifier = domainIdentifier
            return CSSearchableItem(
                uniqueIdentifier: "\(projectPrefix)\(project.id.uuidString)",
                domainIdentifier: domainIdentifier,
                attributeSet: attributes
            )
        }

        Task {
            let index = CSSearchableIndex.default()
            try? await index.deleteSearchableItems(withDomainIdentifiers: [domainIdentifier])
            if !items.isEmpty {
                try? await index.indexSearchableItems(items)
            }
        }
    }

    static func indexCharacters(_ characters: [EngineProjectIndex.Character], in projectID: UUID, projectName: String) {
        guard CSSearchableIndex.isIndexingAvailable(),
              !ProcessInfo.processInfo.arguments.contains("-studioUITesting")
        else { return }

        let projectDomain = "\(domainIdentifier).project.\(projectID.uuidString)"
        let items = characters.map { character in
            let attributes = CSSearchableItemAttributeSet(contentType: .text)
            attributes.title = character.name
            attributes.contentDescription = String(localized: "Character in \(projectName)")
            attributes.keywords = [character.name, character.id, projectName, "ADV.JS"]
            attributes.domainIdentifier = projectDomain
            return CSSearchableItem(
                uniqueIdentifier: "\(characterPrefix)\(projectID.uuidString):\(character.id)",
                domainIdentifier: projectDomain,
                attributeSet: attributes
            )
        }

        Task {
            let index = CSSearchableIndex.default()
            try? await index.deleteSearchableItems(withDomainIdentifiers: [projectDomain])
            if !items.isEmpty {
                try? await index.indexSearchableItems(items)
            }
        }
    }

    static func projectID(from userActivity: NSUserActivity) -> UUID? {
        guard userActivity.activityType == CSSearchableItemActionType,
              let identifier = userActivity.userInfo?[CSSearchableItemActivityIdentifier] as? String
        else { return nil }

        if identifier.hasPrefix(projectPrefix) {
            return UUID(uuidString: String(identifier.dropFirst(projectPrefix.count)))
        }
        if identifier.hasPrefix(characterPrefix) {
            let remainder = String(identifier.dropFirst(characterPrefix.count))
            if let uuidString = remainder.split(separator: ":").first {
                return UUID(uuidString: String(uuidString))
            }
        }
        return nil
    }
}
