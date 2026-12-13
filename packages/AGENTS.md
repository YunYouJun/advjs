# packages/ — Agent Guidelines

## Build Chain (order matters)

`@advjs/types` → `@advjs/assets` → `@advjs/audio` / `@advjs/parser` → `@advjs/core` → `advjs`

Run `pnpm build:advjs` from repo root to build in order. Most publishable packages use **tsdown**; dev mode is `tsdown --watch`.

## Dependency Versions

All dependency versions are managed via **pnpm catalogs** defined in root `pnpm-workspace.yaml`. Never hardcode versions in package.json — use `catalog:` protocol (e.g. `"vue": "catalog:frontend"`).

## Non-Standard Architectures

### `advjs` — Dual entry (node + client)

This is NOT a standard single-entry package. It has two separate entry points:

- `./node/` — CLI (`adv` binary), Vite plugin setup, config resolution, theme resolution. Entry: `node/index.ts`
- `./vite` — Embedded Vite framework plugin (`advFramework`, `vitePluginAdv`). Entry: `node/vite/framework.ts`
- `./client/` — Re-export for client-side. Entry: `client/index.ts`
- Exports: `"."` and `"./node"` → node, `"./vite"` → Vite plugin, `"./client"` → client
- The `node/cli/` directory contains the CLI commands; `node/vite/` has Vite dev server setup

### `@advjs/client` — Source-only package

**No build step.** Exports raw `.ts`/`.vue` files directly (`"main": "index.ts"`). Consumed by Vite at dev/build time, not pre-compiled.

### `@advjs/gui` — Multi-step build

Has a custom 3-step build (unlike other packages):

```bash
pnpm run build:lib      # vue-tsc typecheck + vite build
pnpm run build:icons    # tsx scripts/build.ts (icon generation)
pnpm run build:node     # tsdown (node entry)
```

Exports: `./client/*`, `./components/*`, `./nuxt`, `./node`, `./unocss`

### `@advjs/parser` — unified/remark ecosystem

Parses `.adv.md` files into AST. Has secondary exports `./fs` for filesystem operations and `./character` for character frontmatter/catalog helpers. Built on unified/remark pipeline — when modifying parsing logic, understand the remark plugin chain.

## Packages That Are NOT Publishable

These are `private: true` or have no npm publishing setup:

- `@advjs/agent` — private workspace module for Studio/Editor agent contracts and proposals

## CLI Binaries

| Package             | Binary           | Command                |
| ------------------- | ---------------- | ---------------------- |
| `advjs`             | `adv`            | `./bin/adv.mjs`        |
| `create-adv`        | `create-adv`     | `./bin/index.mjs`      |
| `@advjs/mcp-server` | `adv-mcp-server` | `./bin/mcp-server.mjs` |

## Common Patterns

- **Console output**: use `consola` (not `console.log`)
- **Path manipulation**: use `pathe` (not `node:path`)
- **Build config**: `tsdown.config.ts` at package root for tsdown
- **TSConfig aliases**: `@advjs/*` → `packages/*/src/index.ts`, `@advjs/client` → `packages/client/index.ts` (see root `tsconfig.json`)

## Do NOT

- Edit `dist/` directories — these are build outputs
- Use `npm` or `yarn` — this project enforces `pnpm` via preinstall hook
- Add dependencies without `catalog:` protocol
- Import `@advjs/client` from Node-only contexts (it contains Vue SFC / browser APIs)
