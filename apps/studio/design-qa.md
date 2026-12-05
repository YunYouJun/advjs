# ADV.JS Studio App Icon Design QA

- Concept: **Cloud Dialogue Play**. A single connected sky-cloud speech bubble (fusing the ADV.JS bottom-left dialogue tail with 云乐坊's cloud motif) with an optically centered cutout Play triangle inside. At a glance it communicates interactive dialogue and playable story creation without relying on text or detached particles.
- Canonical vector sources:
  - Light (Default): `apps/studio/public/brand/advjs-studio-app-icon.svg`
  - Dark: `apps/studio/public/brand/advjs-studio-app-icon-dark.svg`
  - Tinted: `apps/studio/public/brand/advjs-studio-app-icon-tinted.svg`
  - Standalone mark (transparent, square viewBox, used as the SVG favicon): `apps/studio/public/brand/advjs-studio-mark.svg`
- Implementations:
  - Native iOS/iPadOS (`apps/studio-ios/StudioApp/Assets.xcassets/AppIcon.appiconset/`): `AppIcon.png` (Light/Default), `AppIcon-Dark.png` (Dark), `AppIcon-Tinted.png` (Tinted)
  - Capacitor iOS (`apps/studio/ios/App/App/Assets.xcassets/AppIcon.appiconset/`): `AppIcon-512@2x.png`, `AppIcon-512@2x-Dark.png`, `AppIcon-512@2x-Tinted.png`
  - Capacitor iOS Launch Screen (`apps/studio/ios/App/App/Assets.xcassets/Splash.imageset/`): `Default@{1x,2x,3x}~universal~anyany.png` (Light) and `Default@{1x,2x,3x}~universal~anyany-dark.png` (Dark)
  - Web / PWA (`apps/studio/public/` and `apps/studio/icons/`): `pwa-512x512.png`, `pwa-192x192.png`, `favicon.png`, `favicon.ico`, `icon-*.webp`
- Family reference: the ADV.JS cyan-blue dialogue mark (`docs/public/brand/advjs-mark.svg`) and the 云乐坊 Sky Blue brand color
- Viewport: full-bleed `1024 × 1024` opaque RGB square for iOS and the maskable PWA icons; `64 × 64` squircle-rounded RGBA for `favicon.png`; square `viewBox="122 124 780 780"` for `advjs-studio-mark.svg`
- States: iOS Light (Default), Dark (`luminosity: dark`), and Tinted (`luminosity: tinted`)

## Findings

No actionable P0, P1, or P2 differences remain.

- Fonts and typography: pure geometric vector paths; no font glyph, license, or fallback is involved.
- Spacing and layout rhythm: the connected 3-lobe cloud silhouette and integrated bottom-left speech tail form one continuous outline (`y = 210–814`, geometric midpoint `512`). The rounded equilateral Play triangle is optically centered inside the cloud body (`nudge_x = -10` from unrounded centroid, matching standard ~5.5% optical compensation so it does not drift visually left or right).
- Colors and visual tokens: anchored in Studio's "晴空金章" Sky Blue identity (`docs/about/design/studio-design.md`).
  - Light: a luminous sky background inspired by Apple's App Store icon (`#22b8fb` → `#1d8ff6` → `#1a62ef` with a soft white radial top sheen) behind a solid white-glass cloud bubble (`#ffffff` → `#d8eeff`) with the luminous sky showing cleanly through the Play cutout.
  - The icon background is intentionally brighter and more cyan than the UI primary token `#2563eb`, so the icon reads as airy and translucent on the Home Screen. In-app UI keeps using the tokens in `studio-design.md`.
  - Dark: night surfaces (`#141d2b` → `#0b111c`) with a faint blue sheen and a luminous sky-gradient cloud bubble (`#5ecbff` → `#2272eb`) with the night sky showing through the Play cutout.
  - Tinted: a bright monochrome cloud bubble (`#e4e4e7` → `#c4c4cc`) with cutout Play over a dark neutral backdrop (`#1f1f23` → `#0c0c0f`) for clean iOS system tinting.
  - Standalone mark: transparent background with the sky-gradient (`#22b8fb` → `#1d8ff6` → `#1a62ef`) cloud bubble and transparent Play cutout, keeping crisp contrast on both light and dark browser tabs.
- Image quality and asset fidelity: authored as a single `evenodd` compound SVG path with exact circle intersections and tangent tail fillets, using only simple gradients and a subtle drop shadow (none on Tinted or standalone mark). Rendered at 1:1 and compressed losslessly with `optipng -o2 -strip all`. All iOS 1024 × 1024 icons and 2732 × 2732 splash screens are opaque RGB (no alpha channel), as App Store Connect requires.
- Small-size legibility: checked at `128 px`, `64 px`, and `32 px` in all three appearances. Because the tail is connected (no detached thought-bubble dots) and the Play button is a single large cutout, the cloud, dialogue tail, and Play triangle stay immediately legible down to `32 px`.

## Comparison history

- 2026-10: the first icon was a homepage-derived cyan/orange camera speech frame on a violet backdrop. It had a `-4°` tilt and its colors clashed.
- 2026-12 (draft, not shipped): an upright purple glass dialogue frame with a gold play prism. Replaced before merge when Studio moved from purple to the 云乐坊 Sky Blue brand.
- 2026-12 (draft, not shipped): Gateway A / Portal A explorations (tunnel, vortex, ring portal, star portal). Replaced after review because the A portal was less immediately self-explanatory than a dialogue bubble with a Play button and tended to feel bottom-heavy.
- 2026-12: **Cloud Dialogue Play (C2)** — returned to the intuitive dialogue-bubble + Play motif on Apple's luminous sky-blue gradient, unifying 云乐坊's cloud silhouette with ADV.JS's connected bottom-left dialogue tail across iOS (Light/Dark/Tinted), Capacitor Splash, PWA, favicon, and web login.

## Follow-up polish

- P3: Icon Composer can add platform-managed Liquid Glass highlights using separate background and cloud-cutout layers without changing the canonical artwork.

final result: passed
