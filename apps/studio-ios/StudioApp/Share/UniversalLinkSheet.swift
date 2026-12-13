import StudioKit
import StudioUI
import SwiftUI

/// Native Universal Link destination for `/share/:projectId`, `/s/:code`, and `/creator/:uid`.
struct UniversalLinkSheet: View {
    let link: StudioUniversalLink
    var openLocalProject: (UUID) -> Void

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    @State private var resolvedShort: ShortLinkResult?
    @State private var creatorProfile: CreatorProfile?
    @State private var marketplaceWork: MarketplaceWork?
    @State private var isLoading = false
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            List {
                Section("Canonical Link") {
                    Text(link.canonicalURL.absoluteString)
                        .font(.caption.monospaced())
                        .textSelection(.enabled)
                    Link("Open on Web", destination: link.canonicalURL)
                        .accessibilityIdentifier("universal-link-open-web")
                }

                switch link {
                case .projectShare(let projectID):
                    projectShareSection(projectID: projectID)
                case .shortLink(let code):
                    shortLinkSection(code: code)
                case .creator(let uid):
                    creatorSection(uid: uid)
                }

                if let errorMessage {
                    Section("Resolution Status") {
                        Text(errorMessage)
                            .font(.caption)
                            .foregroundStyle(StudioTheme.gold)
                    }
                }
            }
            .navigationTitle(navigationTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                        .accessibilityIdentifier("universal-link-done")
                }
            }
            .accessibilityIdentifier("universal-link-sheet")
            .task(id: link) {
                await resolve()
            }
        }
    }

    private var navigationTitle: LocalizedStringKey {
        switch link {
        case .projectShare: "Shared Project"
        case .shortLink: "Short Link"
        case .creator: "Creator Profile"
        }
    }

    @ViewBuilder
    private func projectShareSection(projectID: String) -> some View {
        let matchedLocal = findLocalProject(matching: projectID)
        Section("Project") {
            LabeledContent("Project ID", value: projectID)
                .accessibilityIdentifier("universal-link-route-share")
            if let matchedLocal {
                Button {
                    dismiss()
                    openLocalProject(matchedLocal.id)
                } label: {
                    Label("Open Local Project “\(matchedLocal.name)”", systemImage: "folder.badge.gearshape")
                }
                .accessibilityIdentifier("universal-link-open-local")
            }
            else if isLoading {
                ProgressView("Looking up shared work…")
            }
            else if let marketplaceWork {
                VStack(alignment: .leading, spacing: 6) {
                    Text(marketplaceWork.name).font(.headline)
                    if !marketplaceWork.summary.isEmpty {
                        Text(marketplaceWork.summary).font(.subheadline).foregroundStyle(.secondary)
                    }
                    Text("By \(marketplaceWork.authorName)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            else {
                Text("This shared project is not on this device. Open it on Web Studio or import its .advpkg.zip package.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
    }

    @ViewBuilder
    private func shortLinkSection(code: String) -> some View {
        Section("Resolved Target") {
            LabeledContent("Code", value: code)
                .accessibilityIdentifier("universal-link-route-short")
            if isLoading {
                ProgressView("Resolving short link…")
            }
            else if let resolvedShort {
                Text(resolvedShort.targetURL.absoluteString)
                    .font(.caption.monospaced())
                    .textSelection(.enabled)
                if let nested = StudioUniversalLink.parse(resolvedShort.targetURL) {
                    Button {
                        model.activeUniversalLink = nested
                    } label: {
                        Label("Open Destination in App", systemImage: "arrow.up.right.square")
                    }
                    .accessibilityIdentifier("universal-link-open-resolved")
                }
                else {
                    Link("Open Target in Browser", destination: resolvedShort.targetURL)
                }
            }
        }
    }

    @ViewBuilder
    private func creatorSection(uid: String) -> some View {
        Section("Creator") {
            if isLoading {
                ProgressView("Loading creator profile…")
            }
            else if let creatorProfile {
                VStack(alignment: .leading, spacing: 6) {
                    Text(creatorProfile.displayName)
                        .font(.headline)
                        .accessibilityIdentifier("universal-link-creator")
                    Text(creatorProfile.uid)
                        .font(.caption.monospaced())
                        .foregroundStyle(.secondary)
                    if !creatorProfile.bio.isEmpty {
                        Text(creatorProfile.bio)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    HStack(spacing: 12) {
                        Text("\(creatorProfile.works.count, format: .number) works")
                        Text("\(creatorProfile.followerCount, format: .number) followers")
                    }
                    .font(.caption)
                    .foregroundStyle(.secondary)
                }
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("universal-link-route-creator")

                ForEach(creatorProfile.works) { work in
                    Button {
                        if let shareLink = StudioUniversalLink.projectShare(projectID: work.projectId) as StudioUniversalLink? {
                            model.activeUniversalLink = shareLink
                        }
                    } label: {
                        LabeledContent(work.name, value: "\(work.downloads) plays")
                    }
                }
            }
            else {
                LabeledContent("Creator UID", value: uid)
                    .accessibilityIdentifier("universal-link-route-creator")
            }
        }
    }

    private func findLocalProject(matching projectID: String) -> ProjectSummary? {
        model.library.projects.first { project in
            if project.id.uuidString.caseInsensitiveCompare(projectID) == .orderedSame {
                return true
            }
            if project.name.caseInsensitiveCompare(projectID) == .orderedSame {
                return true
            }
            if CloudSyncEngine.sanitizedRemoteSlug(from: project.name).caseInsensitiveCompare(projectID) == .orderedSame {
                return true
            }
            if let baseline = model.account.cloudSync.baseline(for: project.id),
               baseline.remoteProjectSlug.caseInsensitiveCompare(projectID) == .orderedSame {
                return true
            }
            return false
        }
    }

    private func resolve() async {
        errorMessage = nil
        resolvedShort = nil
        creatorProfile = nil
        marketplaceWork = nil
        isLoading = true
        defer { isLoading = false }

        switch link {
        case .projectShare(let projectID):
            if findLocalProject(matching: projectID) != nil { return }
            do {
                let items = try await model.account.community.listMarketplace(filter: CommunityMarketplaceFilter(query: projectID))
                marketplaceWork = items.first { $0.projectId == projectID }
            }
            catch {
                errorMessage = StudioAlert.describe(error)
            }
        case .shortLink(let code):
            do {
                resolvedShort = try await model.account.community.resolveShortLink(code: code)
            }
            catch {
                errorMessage = StudioAlert.describe(error)
            }
        case .creator(let uid):
            do {
                creatorProfile = try await model.account.community.fetchCreatorProfile(uid: uid)
            }
            catch {
                errorMessage = StudioAlert.describe(error)
            }
        }
    }
}
