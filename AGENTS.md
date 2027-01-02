# AGENTS.md

This file provides guidance to Codex (Codex.ai/code) when working with code in this repository.

## Project Overview

ADV.JS is a front-end ADV (Adventure/Visual Novel) game engine built with Vue 3, Vite, and TypeScript. It uses a Markdown-based scripting language (`.adv.md`) parsed into an AST for game dialogue and scenes. Licensed under MPL-2.0.

## Product Positioning & Scope

- **ADV.JS** (`packages/`, `plugins/`, `themes/`, `editor/`, `apps/desktop/`) is an open-source project (MPL-2.0). Desktop and Web professional authoring is handled by **ADV.JS Editor** (`editor.advjs.org` / `apps/desktop/`).
- **ADV.JS Studio** (`apps/studio-ios/`, `apps/studio/`) is positioned as a commercial product integrated with the YunLeFun (云乐坊) account system. Current priority is native iOS (`apps/studio-ios/`) for mobile C-end users; `apps/studio/` serves the `studio.advjs.org` iOS App landing page while keeping `/tabs/*` and secondary routes (`/privacy`, `/share/*`, etc.) for compatibility.
- Cloud todos for ADV.JS are managed in the personal `开源社区 → advjs` list. Reuse the existing list and do not create new per-round lists.

## Common Commands

```bash
pnpm install                    # Install dependencies (pnpm only, enforced via preinstall)
pnpm build                      # Build all packages (packages/* only)
pnpm dev                        # Dev mode for all packages + plugins in parallel
pnpm lint                       # ESLint (uses @antfu/eslint-config with UnoCSS + formatters)
pnpm test                       # Run unit tests with Vitest (jsdom environment)
pnpm e2e                        # Run Playwright e2e tests
pnpm e2e:ui                     # Playwright e2e with interactive UI
pnpm typecheck                  # vue-tsc type checking

# Run a single unit test file
pnpm vitest run tests/unit/runtime/core-runtime-entry.test.ts

# Dev specific packages
pnpm demo                       # Run demo/starter dev server
pnpm editor                     # Run editor dev server
pnpm play                       # Run playground dev server
pnpm docs                       # Run docs dev server
```

## Build Order

Packages have dependencies that require ordered builds:
`@advjs/runtime` → `@advjs/types` → `@advjs/assets` → `@advjs/audio` / `@advjs/parser` → `@advjs/core` → `advjs`

Use `pnpm build:advjs` to build the full chain in order.

## Monorepo Architecture

Managed with pnpm workspaces. Dependency versions use pnpm catalogs (defined in `pnpm-workspace.yaml`).

### Key Packages (`packages/`)

- **`@advjs/runtime`** — Zero-dependency headless JSON story runtime and pure runtime types (`RuntimeProgram`, `RuntimeSnapshot`, etc.)
- **`@advjs/types`** — Shared TypeScript type declarations for the entire project (depends on and re-exports `@advjs/runtime` types)
- **`@advjs/assets`** — Platform-neutral asset catalog and authoring workflow primitives
- **`@advjs/parser`** — Markdown-to-AST parser using unified/remark ecosystem (with `@advjs/parser/character` for character catalog/frontmatter). Parses `.adv.md` files into a structured AST for the game engine
- **`@advjs/core`** — Core engine library: game engine runtime, session management, i18n, VRM model support
- **`@advjs/agent`** — Private workspace module for Studio agent contracts, managed transport, task state, capabilities, and proposal review; BYOK remains an explicit dev-only subpath
- **`advjs`** — Main entry package with CLI (`adv` binary), Vite plugin integration (`advjs/vite`), node/client split architecture, theme resolution
- **`@advjs/client`** — Vue 3 client app: pages, layouts, components, composables, Pixi.js integration
- **`@advjs/gui`** — GUI components (publishable)

### Plugins (`plugins/`)

External integrations: Babylon.js 3D (`plugin-babylon`), Three.js (`plugin-three`), Tencent COS storage (`plugin-cos`), OBS WebSocket (`plugin-obs`), OpenAI (`plugin-openai`), Google Lyria music generation (`plugin-google-lyria`), Runware AI images (`plugin-runware`), Pominis characters (`plugin-pominis`), Breeze TTS (`plugin-breeze-tts`), Qwen TTS (`plugin-qwen-tts`), Interactions (`plugin-interactions`). Internal Feishu bitable scripts live in `tools/feishu/`.

### Themes (`themes/`)

`theme-default`, `theme-pominis`, `theme-starter` — ADV.JS themes following a convention similar to Slidev themes.

### Editor (`editor/`)

- `editor/core` — Web-based visual editor (Nuxt app at editor.advjs.org)
- `editor/vrm` — VRM 3D model editor for character animations/expressions

### Build Tooling

- All packages use **tsdown** for building (orchestrated with Turborepo)
- The `advjs` main package uses **Vite** for its client-side bundling
- UnoCSS config at root re-exports from `editor/core/uno.config`

## Testing

- **Unit tests**: `tests/unit/` — Vitest with jsdom, Vue plugin enabled
- **E2E tests**: `tests/e2e/` — Playwright against `demo/starter` (dev server on port 3333)
- Vitest excludes `**/e2e/**` from unit test runs
- Do not commit screenshots, screen recordings or `.xcresult` bundles used as verification evidence. Keep them as test attachments or CI artifacts and cite them by name in `docs/reports/`. Root `.gitignore` ignores `evidence/` directories, `*.xcresult` bundles, and the default macOS screen-recording filename.

## Code Style

- ESLint via `@antfu/eslint-config` (Anthony Fu's opinionated config)
- UnoCSS linting enabled
- Formatters enabled (replaces Prettier)
- Lint-staged runs on `*.{js,ts,vue}` files via Husky pre-commit hooks
- TypeScript strict mode with `verbatimModuleSyntax`

## UI Design System

- Read [the ADV.JS design system](docs/about/design/design-system.md) before changing UI. Classify the surface as player-facing game UI or author-facing creation tools.
- Game UI in `packages/client/`, `themes/`, and project overrides follows [the game UI contract](docs/about/design/game-ui.md). Use `ThemeConfig.ui`, documented game tokens, and `--adv-theme-*` extensions. Keep theme changes inside `AdvContainer`; do not change the host's global color mode.
- Creation tools have two visual implementations: desktop Editor uses AGUI; mobile-first Studio follows [its visual specification](docs/about/design/studio-design.md) and [component contract](docs/about/design/studio-components.md).
- The native iPhone/iPad Studio in `apps/studio-ios/` uses SwiftUI and system components only and follows [the native Studio specification](docs/about/design/studio-native.md); read `apps/studio-ios/AGENTS.md` before changing it.
- Embedded game content uses the game contract; its surrounding authoring toolbar uses the host tool contract. Do not reuse skinned controls across these domains merely because both use Vue.

### Desktop Editor

- Electron host code lives in `apps/desktop/`; follow [the desktop client guide](docs/guide/editor/desktop.md). Keep native operations in its finite preload API, project writes in `ProjectWorkspace`, and game previews in a separate sandbox without desktop privileges.
- Before changing desktop editor UI in `editor/` or shared editor components in `packages/gui/`, read [the AGUI design specification](docs/agui/design.md). It is the authoritative visual specification for these surfaces.
- Follow the Blender-inspired compact workspace: neutral surfaces, restrained blue interaction states, small controls, docked panels, and content-first hierarchy. Reuse AGUI components and `--agui-*` tokens; do not create a separate visual system inside a feature panel.
- Desktop editor chrome must not inherit Studio's mobile card sizes, purple/gold brand surfaces, or decorative gradients. `apps/studio/` retains its own mobile-first design rules; game content and themes retain their art direction.
- Keep detailed rules in the design specification, implementation values in shared tokens/components, and review UI changes with screenshots at normal and narrow panel widths. Existing inconsistent UI and generated design mockups are not design precedents.

## Planning and Design Documents

- Store implementation plans in `docs/plans/`, technical specifications in `docs/specs/`, and verification reports in `docs/reports/`. Follow [the documentation guide](docs/contributing/writing-guide.md) for placement and status conventions.
- Keep project documents independent of the tool that generated them. Do not require an optional agent skill or plugin as a prerequisite for following a plan.
- Keep one authoritative document for each scope; handoff prompts and overview pages should link to its acceptance criteria instead of copying them. Archive superseded records in `docs/archive/` with their current replacement identified.
- When moving documents, update links, repository paths, and handoff prompts. Preserve historical status and existing edits; a plan or specification is not evidence that a feature has shipped.

## TSConfig Path Aliases

Key aliases defined in `tsconfig.json`:

- `@advjs/*` → `packages/*/src/index.ts`
- `@advjs/client` → `packages/client/index.ts`
- `@advjs/editor/*` → `editor/core/*`
- `@advjs/theme-default` → `themes/theme-default/index.ts`
- `advjs` → `packages/advjs/node/index.ts`
- `~/*` → `packages/client/*`

## Node Version

Requires the current Node.js LTS (`>=24.15.0`).
