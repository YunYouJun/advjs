import StudioKit
import StudioUI
import SwiftUI

/// P6 Community & Publishing hub: Marketplace (`M01`/`M02`), Portfolio (`M05`),
/// Notifications (`M04`), Creator Analytics (`M07`), and Collaboration Boundary (`X06`).
struct CommunityHubView: View {
    enum SectionTab: String, CaseIterable, Identifiable {
        case marketplace
        case portfolio
        case analytics
        case notifications

        var id: String { rawValue }

        var title: LocalizedStringKey {
            switch self {
            case .marketplace: "Marketplace"
            case .portfolio: "Portfolio"
            case .analytics: "Analytics"
            case .notifications: "Inbox"
            }
        }
    }

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    @State private var tab = SectionTab.marketplace
    @State private var filter = CommunityMarketplaceFilter()
    @State private var works: [MarketplaceWork] = []
    @State private var portfolio: [PortfolioEntry] = []
    @State private var notifications: [StudioNotificationItem] = []
    @State private var analytics: CreatorAnalyticsSummary?
    @State private var selectedWork: MarketplaceWork?
    @State private var selectedCreatorUID: String?
    @State private var isLoading = false
    @State private var errorMessage: String?

    private let boundary = CollaborationBoundary.p0FirstRelease

    var body: some View {
        NavigationStack {
            List {
                Picker("Community Section", selection: $tab) {
                    ForEach(SectionTab.allCases) { item in
                        Text(item.title).tag(item)
                    }
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 6, leading: 0, bottom: 6, trailing: 0))
                .accessibilityIdentifier("community-section-picker")

                if let errorMessage {
                    Section {
                        Text(errorMessage)
                            .font(.caption)
                            .foregroundStyle(StudioTheme.danger)
                    }
                }

                switch tab {
                case .marketplace:
                    marketplaceSections
                case .portfolio:
                    portfolioSections
                case .analytics:
                    analyticsSections
                case .notifications:
                    notificationsSections
                }

                collaborationBoundarySection
            }
            .navigationTitle("Community")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $filter.query, prompt: Text("Search stories, tags, creators"))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                        .accessibilityIdentifier("community-done")
                }
            }
            .refreshable { await loadCurrentTab() }
            .task(id: tab) { await loadCurrentTab() }
            .onChange(of: filter) { _, _ in
                if tab == .marketplace {
                    Task { await loadMarketplace() }
                }
            }
            .sheet(item: $selectedWork) { work in
                MarketplaceWorkDetailSheet(work: work) { uid in
                    selectedWork = nil
                    selectedCreatorUID = uid
                }
            }
            .sheet(item: Binding(
                get: { selectedCreatorUID.map { CreatorDestination(uid: $0) } },
                set: { selectedCreatorUID = $0?.uid }
            )) { dest in
                CreatorDetailSheet(uid: dest.uid)
            }
        }
    }

    @ViewBuilder
    private var marketplaceSections: some View {
        Section {
            Picker("Sort", selection: $filter.sort) {
                Text("Newest").tag(MarketSortMode.newest)
                Text("Popular").tag(MarketSortMode.popular)
                Text("Top Rated").tag(MarketSortMode.rating)
            }
            Picker("Genre", selection: $filter.genre) {
                Text("All Genres").tag(Optional<MarketGenre>.none)
                ForEach(MarketGenre.allCases) { genre in
                    Text(genre.rawValue.capitalized).tag(Optional(genre))
                }
            }
            Picker("Style", selection: $filter.style) {
                Text("All Styles").tag(Optional<MarketStyle>.none)
                ForEach(MarketStyle.allCases) { style in
                    Text(style.rawValue.capitalized).tag(Optional(style))
                }
            }
        }

        Section("Works") {
            if isLoading && works.isEmpty {
                ProgressView()
            }
            else if works.isEmpty {
                ContentUnavailableView(
                    "No Matching Works",
                    systemImage: "sparkles.rectangle.stack",
                    description: Text("Try another keyword or clear your genre/style filters.")
                )
            }
            else {
                ForEach(works) { work in
                    Button {
                        selectedWork = work
                    } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text(work.name).font(.headline).foregroundStyle(.primary)
                                if work.featured {
                                    Image(systemName: "star.fill")
                                        .font(.caption)
                                        .foregroundStyle(StudioTheme.gold)
                                }
                                Spacer()
                                Text(work.version)
                                    .font(.caption2.monospaced())
                                    .foregroundStyle(.secondary)
                            }
                            if !work.summary.isEmpty {
                                Text(work.summary)
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(2)
                            }
                            HStack(spacing: 12) {
                                Text(work.authorName)
                                Text("\(work.downloads, format: .number) plays")
                                if let rating = work.averageRating {
                                    Text("★ \(rating.formatted(.number.precision(.fractionLength(1))))")
                                }
                            }
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        }
                    }
                    .accessibilityIdentifier("market-work-\(work.projectId)")
                }
            }
        }
    }

    @ViewBuilder
    private var portfolioSections: some View {
        Section("Cloud Portfolio") {
            if !model.account.isSignedIn {
                Text("Sign in with your YunleFun account to manage published portfolio works.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            else if isLoading && portfolio.isEmpty {
                ProgressView()
            }
            else if portfolio.isEmpty {
                ContentUnavailableView(
                    "No Portfolio Works",
                    systemImage: "square.grid.2x2",
                    description: Text("Publish a project package from Overview or Marketplace.")
                )
            }
            else {
                ForEach(portfolio) { entry in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(entry.name).font(.headline)
                            Text(entry.summary).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                        }
                        Spacer()
                        Button(entry.isPublished ? "Public" : "Private") {
                            Task { await togglePortfolioVisibility(entry) }
                        }
                        .buttonStyle(.bordered)
                    }
                    .accessibilityIdentifier("portfolio-entry-\(entry.projectId)")
                }
            }
        }
    }

    @ViewBuilder
    private var analyticsSections: some View {
        Section("Creator Analytics") {
            if !model.account.isSignedIn {
                Text("Sign in with your YunleFun account to view downloads and rating trends.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            else if isLoading && analytics == nil {
                ProgressView()
            }
            else if let analytics {
                LabeledContent("Published Works", value: analytics.totalProjects, format: .number)
                    .accessibilityIdentifier("analytics-projects")
                LabeledContent("Total Plays / Downloads", value: analytics.totalDownloads, format: .number)
                    .accessibilityIdentifier("analytics-downloads")
                LabeledContent("Reviews", value: analytics.totalReviews, format: .number)
                    .accessibilityIdentifier("analytics-reviews")
                LabeledContent("Average Rating", value: analytics.averageRating.map { $0.formatted(.number.precision(.fractionLength(1))) } ?? "—")
                    .accessibilityIdentifier("analytics-rating")
            }
        }
    }

    @ViewBuilder
    private var notificationsSections: some View {
        Section {
            if !model.account.isSignedIn {
                Text("Sign in with your YunleFun account to view follower and release activity.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            else if notifications.isEmpty {
                ContentUnavailableView("No Notifications", systemImage: "bell.slash")
            }
            else {
                Button("Mark All Read") {
                    Task { await markAllRead() }
                }
                .accessibilityIdentifier("notifications-mark-read")

                ForEach(notifications) { item in
                    HStack {
                        Image(systemName: item.kind == .followReceived ? "person.badge.plus" : "sparkles")
                            .foregroundStyle(item.isRead ? .secondary : StudioTheme.brand)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(item.kind == .followReceived
                                ? "\(item.actorName) followed you"
                                : "\(item.actorName) published \(item.projectName ?? "a project")")
                                .font(.subheadline)
                            Text(item.createdAt, format: .relative(presentation: .named))
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }
        } header: {
            Text("Inbox")
        }
    }

    private var collaborationBoundarySection: some View {
        Section {
            VStack(alignment: .leading, spacing: 6) {
                Label("Local-First File Source", systemImage: "person.2.slash")
                    .font(.subheadline.weight(.medium))
                Text(boundary.reason)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                ForEach(boundary.workflowAlternatives, id: \.self) { alt in
                    Label(alt, systemImage: "checkmark.circle")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }
            .padding(.vertical, 4)
            .accessibilityIdentifier("collaboration-boundary-info")
        } header: {
            Text("Collaboration Boundary (P0 Decision)")
        }
    }

    private func loadCurrentTab() async {
        errorMessage = nil
        switch tab {
        case .marketplace:
            await loadMarketplace()
        case .portfolio:
            guard model.account.isSignedIn else { return }
            isLoading = true
            defer { isLoading = false }
            do { portfolio = try await model.account.community.fetchPortfolio() }
            catch { errorMessage = StudioAlert.describe(error) }
        case .analytics:
            guard model.account.isSignedIn else { return }
            isLoading = true
            defer { isLoading = false }
            do { analytics = try await model.account.community.fetchAnalytics() }
            catch { errorMessage = StudioAlert.describe(error) }
        case .notifications:
            guard model.account.isSignedIn else { return }
            isLoading = true
            defer { isLoading = false }
            do { notifications = try await model.account.community.fetchNotifications() }
            catch { errorMessage = StudioAlert.describe(error) }
        }
    }

    private func loadMarketplace() async {
        isLoading = true
        defer { isLoading = false }
        do { works = try await model.account.community.listMarketplace(filter: filter) }
        catch { errorMessage = StudioAlert.describe(error) }
    }

    private func togglePortfolioVisibility(_ entry: PortfolioEntry) async {
        do {
            let updated = try await model.account.community.togglePortfolioVisibility(id: entry.id)
            if let idx = portfolio.firstIndex(where: { $0.id == updated.id }) {
                portfolio[idx] = updated
            }
        }
        catch {
            errorMessage = StudioAlert.describe(error)
        }
    }

    private func markAllRead() async {
        do {
            try await model.account.community.markAllNotificationsRead()
            notifications = notifications.map { item in
                var copy = item
                copy.isRead = true
                return copy
            }
        }
        catch {
            errorMessage = StudioAlert.describe(error)
        }
    }
}

private struct CreatorDestination: Identifiable {
    let uid: String
    var id: String { uid }
}

private struct MarketplaceWorkDetailSheet: View {
    let work: MarketplaceWork
    var openCreator: (String) -> Void

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var reviews: [MarketplaceReview] = []
    @State private var rating = 5
    @State private var comment = ""
    @State private var reportReason = ReportReason.other
    @State private var reportDetails = ""
    @State private var statusMessage: String?

    var body: some View {
        NavigationStack {
            List {
                Section(work.name) {
                    if !work.summary.isEmpty {
                        Text(work.summary)
                    }
                    Button {
                        openCreator(work.ownerId)
                    } label: {
                        LabeledContent("Creator", value: work.authorName)
                    }
                    .accessibilityIdentifier("market-work-open-creator")

                    if let shareURL = work.canonicalShareURL {
                        ShareLink(item: shareURL) {
                            Label("Share Work Link", systemImage: "square.and.arrow.up")
                        }
                    }
                }

                Section("Reviews (\(reviews.count, format: .number))") {
                    Stepper("Rating: \(rating, format: .number) ★", value: $rating, in: 1 ... 5)
                    TextField("Write a review…", text: $comment)
                    Button("Submit Review") {
                        Task { await submitReview() }
                    }
                    .disabled(comment.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

                    ForEach(reviews) { review in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text(review.reviewerName).font(.subheadline.weight(.medium))
                                Spacer()
                                Text("\(review.rating, format: .number) ★")
                                    .font(.caption)
                                    .foregroundStyle(StudioTheme.gold)
                            }
                            Text(review.comment).font(.caption)
                        }
                    }
                }

                Section("Report") {
                    Picker("Reason", selection: $reportReason) {
                        ForEach(ReportReason.allCases) { item in
                            Text(item.rawValue.capitalized).tag(item)
                        }
                    }
                    TextField("Details (optional)", text: $reportDetails)
                    Button("Submit Report", role: .destructive) {
                        Task { await submitReport() }
                    }
                }

                if let statusMessage {
                    Section {
                        Text(statusMessage)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle(work.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .task {
                reviews = (try? await model.account.community.listReviews(marketId: work.id)) ?? []
            }
        }
    }

    private func submitReview() async {
        do {
            let created = try await model.account.community.submitReview(marketId: work.id, rating: rating, comment: comment)
            reviews.insert(created, at: 0)
            comment = ""
            statusMessage = "Review submitted."
        }
        catch {
            statusMessage = StudioAlert.describe(error)
        }
    }

    private func submitReport() async {
        do {
            try await model.account.community.reportWork(marketId: work.id, reason: reportReason, details: reportDetails)
            reportDetails = ""
            statusMessage = "Report submitted."
        }
        catch {
            statusMessage = StudioAlert.describe(error)
        }
    }
}

private struct CreatorDetailSheet: View {
    let uid: String
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var profile: CreatorProfile?
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            List {
                if let profile {
                    Section {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(profile.displayName).font(.title3.bold())
                            Text(profile.uid).font(.caption.monospaced()).foregroundStyle(.secondary)
                            Text("\(profile.followerCount, format: .number) followers · \(profile.works.count, format: .number) works")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        Button(profile.isFollowing ? "Following" : "Follow") {
                            Task { await toggleFollow() }
                        }
                        .buttonStyle(.borderedProminent)
                        if let creatorURL = StudioCanonicalLinks.creatorURL(uid: uid) {
                            ShareLink(item: creatorURL) {
                                Label("Share Creator Link", systemImage: "square.and.arrow.up")
                            }
                        }
                    }

                    Section("Works") {
                        ForEach(profile.works) { work in
                            LabeledContent(work.name, value: "\(work.downloads) plays")
                        }
                    }
                }
                else if let errorMessage {
                    Text(errorMessage).foregroundStyle(StudioTheme.danger)
                }
                else {
                    ProgressView()
                }
            }
            .navigationTitle("Creator")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .task {
                do { profile = try await model.account.community.fetchCreatorProfile(uid: uid) }
                catch { errorMessage = StudioAlert.describe(error) }
            }
        }
    }

    private func toggleFollow() async {
        do {
            let following = try await model.account.community.toggleFollow(uid: uid)
            if var current = profile {
                let delta = (following ? 1 : -1)
                current = CreatorProfile(
                    uid: current.uid,
                    displayName: current.displayName,
                    bio: current.bio,
                    works: current.works,
                    followerCount: max(0, current.followerCount + (current.isFollowing == following ? 0 : delta)),
                    followingCount: current.followingCount,
                    isFollowing: following
                )
                profile = current
            }
        }
        catch {
            errorMessage = StudioAlert.describe(error)
        }
    }
}
