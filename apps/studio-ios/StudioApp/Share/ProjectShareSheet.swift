import StudioKit
import StudioUI
import SwiftUI
import UIKit

/// Native project share card rendered offline via `ImageRenderer`.
struct ProjectShareCardView: View {
    let name: String
    let summary: String
    let canonicalURL: URL
    let chapters: Int
    let characters: Int
    let scenes: Int
    let qrImage: UIImage?

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 10) {
                Image(systemName: "cloud.fill")
                    .font(.title2)
                    .foregroundStyle(StudioTheme.brand)
                VStack(alignment: .leading, spacing: 2) {
                    Text("ADV.JS Studio")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(StudioTheme.brand)
                    Text(name)
                        .font(.title2.bold())
                        .foregroundStyle(.primary)
                }
            }

            if !summary.isEmpty {
                Text(summary)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(3)
            }

            HStack(spacing: 16) {
                Label("\(chapters, format: .number)", systemImage: "book.pages")
                Label("\(characters, format: .number)", systemImage: "person.2")
                Label("\(scenes, format: .number)", systemImage: "photo")
            }
            .font(.caption)
            .foregroundStyle(.secondary)

            Divider()

            HStack(alignment: .center, spacing: 14) {
                if let qrImage {
                    Image(uiImage: qrImage)
                        .interpolation(.none)
                        .resizable()
                        .frame(width: 88, height: 88)
                        .padding(6)
                        .background(Color.white, in: .rect(cornerRadius: 8))
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text("Scan or open link")
                        .font(.caption.weight(.medium))
                    Text(canonicalURL.absoluteString)
                        .font(.caption2.monospaced())
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
            }
        }
        .padding(24)
        .frame(width: 360, alignment: .leading)
        .background(.background, in: .rect(cornerRadius: 20))
        .overlay(
            RoundedRectangle(cornerRadius: 20)
                .stroke(.separator.opacity(0.4), lineWidth: 1)
        )
    }
}

/// Project sharing sheet: canonical HTTPS link, Core Image QR code, `ImageRenderer` card export, and short links.
struct ProjectShareSheet: View {
    let session: ProjectSession

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var shortLink: ShortLinkResult?
    @State private var isCreatingShortLink = false
    @State private var copiedLink = false
    @State private var sharedCard: ContentShare?
    @State private var shortLinkError: String?

    private var slug: String {
        if let baseline = model.account.cloudSync.baseline(for: session.id) {
            return baseline.remoteProjectSlug
        }
        return CloudSyncEngine.sanitizedRemoteSlug(from: session.name)
    }

    private var canonicalURL: URL {
        StudioCanonicalLinks.projectShareURL(projectID: slug) ?? StudioCanonicalLinks.canonicalOrigin
    }

    private var activeURL: URL {
        shortLink?.url ?? canonicalURL
    }

    private var summaryText: String {
        guard let text = session.snapshot?.files[ProjectSession.gameSettingsPath],
              let object = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any]
        else { return "" }
        return (object["description"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var qrImage: UIImage? {
        QRCodeGenerator.image(for: activeURL.absoluteString, dimension: 220)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(activeURL.absoluteString)
                            .font(.callout.monospaced())
                            .textSelection(.enabled)
                            .accessibilityIdentifier("share-canonical-url")
                        if shortLink != nil {
                            Text("Canonical URL: \(canonicalURL.absoluteString)")
                                .font(.caption2.monospaced())
                                .foregroundStyle(.secondary)
                        }
                    }

                    Button {
                        UIPasteboard.general.string = activeURL.absoluteString
                        copiedLink = true
                    } label: {
                        Label(copiedLink ? "Link Copied" : "Copy Link", systemImage: copiedLink ? "checkmark" : "doc.on.doc")
                    }
                    .accessibilityIdentifier("share-copy-link")

                    ShareLink(item: activeURL) {
                        Label("Share Link…", systemImage: "square.and.arrow.up")
                    }
                    .accessibilityIdentifier("share-system-link")
                } header: {
                    Text("Universal Link")
                } footer: {
                    Text("Opens directly inside ADV.JS Studio when installed, or falls back to Web Studio.")
                }

                Section("Short Link") {
                    if let shortLink {
                        LabeledContent("Code", value: shortLink.code)
                            .accessibilityIdentifier("share-shortlink-code")
                    }
                    Button {
                        generateShortLink()
                    } label: {
                        if isCreatingShortLink {
                            ProgressView()
                        }
                        else {
                            Label(shortLink == nil ? "Create Short Link (/s/…)" : "Refresh Short Link", systemImage: "link.badge.plus")
                        }
                    }
                    .disabled(isCreatingShortLink)
                    .accessibilityIdentifier("share-generate-shortlink")

                    if let shortLinkError {
                        Text(shortLinkError)
                            .font(.caption)
                            .foregroundStyle(StudioTheme.danger)
                            .accessibilityIdentifier("share-shortlink-error")
                    }
                }

                Section("QR Code & Share Card") {
                    if let qrImage {
                        HStack {
                            Spacer()
                            Image(uiImage: qrImage)
                                .interpolation(.none)
                                .resizable()
                                .frame(width: 180, height: 180)
                                .padding(10)
                                .background(Color.white, in: .rect(cornerRadius: 12))
                                .accessibilityLabel("QR Code for \(activeURL.absoluteString)")
                                .accessibilityIdentifier("share-qr-image")
                            Spacer()
                        }
                    }

                    cardView
                        .scaleEffect(0.84)
                        .frame(maxWidth: .infinity)
                        .accessibilityIdentifier("share-card-preview")

                    Button {
                        exportShareCard()
                    } label: {
                        Label("Share Card Image…", systemImage: "photo.on.rectangle")
                    }
                    .accessibilityIdentifier("share-export-card")
                }
            }
            .navigationTitle("Share Project")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                        .accessibilityIdentifier("share-done")
                }
            }
            .sheet(item: $sharedCard, onDismiss: { sharedCard?.cleanUp() }) { share in
                ShareSheet(items: share.items)
                    .presentationDetents([.medium, .large])
            }
        }
    }

    private var cardView: ProjectShareCardView {
        ProjectShareCardView(
            name: session.name,
            summary: summaryText,
            canonicalURL: activeURL,
            chapters: session.index?.chapters.count ?? 0,
            characters: session.index?.characters.count ?? 0,
            scenes: session.index?.scenes.count ?? 0,
            qrImage: qrImage
        )
    }

    private func generateShortLink() {
        shortLinkError = nil
        isCreatingShortLink = true
        Task {
            defer { isCreatingShortLink = false }
            do {
                shortLink = try await model.account.community.createShortLink(projectId: slug, targetURL: canonicalURL)
                copiedLink = false
            }
            catch {
                shortLinkError = StudioAlert.describe(error)
            }
        }
    }

    private func exportShareCard() {
        let renderer = ImageRenderer(content: cardView)
        renderer.scale = 2
        guard let image = renderer.uiImage, let data = image.pngData() else {
            model.report(CommunityServiceError.serviceUnavailable("Could not render share card image."))
            return
        }
        do {
            sharedCard = try ContentShare.file(name: "\(slug)-share-card.png", data: data)
        }
        catch {
            model.report(error)
        }
    }
}
