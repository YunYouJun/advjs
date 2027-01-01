# @advjs/mcp-server

ADV.JS MCP (Model Context Protocol) Server — lets AI editors like Claude Code and Cursor access your visual novel project through a standardized interface.

## Installation

Install the two fixed launch entry packages, then let `adv` merge the Skills and
MCP settings for the target Agent client:

```bash
npm install --global "advjs@0.2.0" "@advjs/mcp-server@0.2.0"
adv agent install --client codex --skills default --mcp --json
adv doctor . --client codex --json
```

Supported clients are `codex`, `claude-code`, and `cursor`. The installer reads
the integrity-checked catalog shipped inside the installed `advjs` package; it
does not fetch Skills from the repository. Use `--dry-run` to inspect every
target path before writing. Repeated installation is idempotent and updates only
the ADV.JS-managed MCP entry:

| Client      | Skills directory    | MCP configuration                         |
| ----------- | ------------------- | ----------------------------------------- |
| Codex       | `~/.agents/skills/` | `~/.codex/config.toml` managed block      |
| Claude Code | `~/.claude/skills/` | `~/.claude.json` → `mcpServers.advjs`     |
| Cursor      | `~/.cursor/skills/` | `~/.cursor/mcp.json` → `mcpServers.advjs` |

To install only optional workflows, use `--skills optional`; use `--skills all`
for both groups. Existing files are backed up with a content-hash suffix before
an atomic replacement.

### Manual MCP configuration

When automatic installation is unsuitable, add the globally installed binary
to the client's MCP JSON configuration:

```json
{
  "mcpServers": {
    "advjs": {
      "command": "adv-mcp-server",
      "args": []
    }
  }
}
```

## How It Works

The MCP Server runs in your project directory and exposes your game content (world setting, characters, chapters, scenes) as structured resources that AI can read. It also provides tools for validation and prompt templates for common creative tasks.

**Architecture**: The MCP Server is a thin protocol adapter — all business logic lives in the `advjs` CLI package. This means `adv context` and `adv check` produce the same results whether used from the command line or through MCP.

## Resources

Resources are read-only data the AI can access:

| URI                      | Description                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------- |
| `adv://project/overview` | Combined world.md + outline.md summary                                                  |
| `adv://world`            | World bible (world.md)                                                                  |
| `adv://outline`          | Story outline (outline.md)                                                              |
| `adv://glossary`         | Terminology glossary (glossary.md)                                                      |
| `adv://characters`       | Characters overview (characters/README.md)                                              |
| `adv://characters/{id}`  | Individual character card (e.g. `adv://characters/aria`)                                |
| `adv://chapters`         | Chapters overview (chapters/README.md)                                                  |
| `adv://chapters/{id}`    | Individual chapter script (e.g. `adv://chapters/chapter_01`)                            |
| `adv://scenes`           | Scenes overview (scenes/README.md)                                                      |
| `adv://branches/{id}`    | Branch graph (nodes + edges) for a chapter, as JSON                                     |
| `adv://coverage/{id}`    | Branch coverage report for a chapter, as JSON                                           |
| `adv://theme`            | Game UI token contract, contrast pairs, presets and this project's theme state, as JSON |

### Reading a Character

When the AI requests `adv://characters/aria`, the server reads `adv/characters/aria.character.md` and returns its full content.

### Reading a Chapter

When the AI requests `adv://chapters/chapter_01`, the server reads `adv/chapters/chapter_01.adv.md` and returns the script content.

## Tools

Tools are actions the AI can execute:

### `adv_validate`

Validates the project: checks script syntax, character reference consistency, and scene completeness.

**Parameters:**

- `root` (optional): Game content root directory

**Returns:** Validation results with pass/fail status and detailed issue list.

Use the structured MCP result as the source of truth. For CLI automation, run
`adv check --json`; its success and failure envelopes are validated against the
frozen [CLI Output v1 Schema](https://github.com/YunYouJun/advjs/blob/main/tests/launch/contracts/cli-output.schema.json).

Theme problems in `theme.config.*` appear as `ADV_THEME_*` diagnostics (unknown tokens, missing units, WCAG contrast).

### `adv_theme_screenshot`

Renders the title screen, a dialogue line, the first choice menu, the backlog, the save screen and long-text stress frames at desktop (1280×720) and narrow (390×844) viewports, writes PNGs to `.adv/theme-screenshots/`, and returns JPEG previews so the agent can review the theme. Requires Playwright with Chromium in the project.

**Parameters:**

- `url` (optional): Screenshot a running game instead of starting a preview server
- `viewports` (optional): Such as `["desktop=1280x720", "390x844"]`
- `colorScheme` (optional): Host preference to emulate, `light` or `dark`
- `images` (default `true`): Return image previews in the result

### Visual Review & Narrative Story Map

| Tool                      | Purpose                                                                                                                                                                                                                                                                                                             |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `adv_stage_screenshot`    | Plays a real story route (full motion by default), captures desktop/mobile stage keyframes, computes deterministic layout diagnostics (tachie overlap, clipping, dialog occlusion, overlay blocking UI, broken images, console errors), maps frames to source locations, and returns JSON plus inline PNG previews. |
| `adv_story_node_context`  | Read-only context anchor for one chapter, story node, or choice: returns exact source anchor, canonical `projectRevision` (`sha256:...`), optional `plotSummary`, bounded source window, incoming/outgoing transitions, and diagnostics.                                                                            |
| `adv_story_proposal_plan` | Validates and previews a `schemaVersion: 1` Markdown story proposal without modifying files, returning semantic/structural node diffs, line diffs, zero-error compilation gate status, and blocked reasons.                                                                                                         |
| `adv_flow_read`           | Reads one existing native `.chapter.json` Flow chapter with stable node/line IDs, `expectedRevision`, `projectRevision`, and compiler diagnostics.                                                                                                                                                                  |
| `adv_flow_plan`           | Plans a reviewable edit to one `.chapter.json` Flow chapter without writing files (reuses both revisions from `adv_flow_read` and stable `lineId`).                                                                                                                                                                 |

### Review and change background music

Use a server built from this checkout until these tools are published. Run `pnpm build:advjs` and `pnpm -C packages/mcp-server build` in the repository. Configure an MCP stdio client to run `node` with the absolute path to `packages/mcp-server/bin/mcp-server.mjs` as its argument. Set the working directory to the game project.

Try asking the assistant to list unused music, show where a track starts, then preview switching to it before a specific line. Review the source change before approving a write.

1. `adv_bgm_list({})` returns native music IDs, approval status and usage counts. Use `view: "cues"` for starts and stops, or `view: "targets"` for editable nodes. Filter with `chapterId`, `asset` or `query`. Pagination uses `offset` and `limit`. Counts are unavailable when `complete` is false.
2. Copy `projectRevision`, `chapterId` and `nodeId` from the latest targets result into `adv_bgm_plan`. Supply `change` such as `{ "action": "set", "asset": "rain", "gain": 0.5, "fade": { "in": 400 } }` or `{ "action": "clear", "fade": { "out": 800 } }`. Fade durations are milliseconds. Inspect `path`, `line`, `before` and `after`. Planning compiles the proposed project without changing it.
3. Only after the author approves that diff, call `adv_bgm_apply` with the returned `planId` and `confirmed: true`. Clients supporting MCP form elicitation also display a confirmation form. Other clients must enforce author approval before the write call. Plans are local to a server session, one use, valid for ten minutes. A changed project needs a new plan.

Markdown edits insert a cue before an unconditional story node or replace one BGM instruction in an audio block. Editing a YAML block converts its contents to `advnode` JSON, including removal of YAML comments. Flow edits target an existing audio node. Blocks with multiple BGM instructions require manual editing. These tools cannot approve recordings, upload files or generate music. See the [audio guide](/guide/audio) for import, audition and licensing.

### AI Image Generation & Candidate Review

Provider-neutral tools keep generated images inside an ignored candidate workspace until a human explicitly approves registration:

| Tool                           | Purpose                                                                                                                                                         |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `adv_asset_plan_background`    | Creates a background generation task from a scene `imagePrompt` (candidate workspace only).                                                                     |
| `adv_asset_plan_cg`            | Creates a CG generation task with optional consistency reference images.                                                                                        |
| `adv_asset_plan_expressions`   | Plans a batch of consistent character expression tasks referencing an existing character card and optional reference images.                                    |
| `adv_asset_ingest_candidate`   | Validates and attaches one generated PNG, JPEG, or WebP candidate already copied into the task directory.                                                       |
| `adv_asset_compare_candidates` | Compares ingested candidates side by side (dimensions, aspect ratio delta, bytes, review status) with optional inline previews.                                 |
| `adv_asset_reject_candidate`   | Records a human rejection reason; rejected candidates never enter the formal catalog.                                                                           |
| `adv_asset_accept_candidate`   | Explicitly registers one approved candidate (`confirm: true` required), writes its immutable hashed file and receipt, updates the catalog, and binds the scene. |

## Prompts

Prompts are pre-built templates for common creative tasks:

### `write-chapter`

Generates a comprehensive prompt for writing a new chapter, including world setting, story outline, character information, and glossary terms.

**Parameters:**

- `chapterNumber` (required): Chapter number to write (e.g. "3")
- `summary` (optional): Brief summary of what should happen

### `create-character`

Generates a prompt for creating a new character card with the proper `.character.md` format.

**Parameters:**

- `name` (required): Character name
- `role` (optional): Character role (e.g. "protagonist", "supporting")

### `review-script`

Generates a comprehensive review checklist for an existing chapter script.

**Parameters:**

- `chapterFile` (optional): Chapter filename to review (e.g. "chapter_01.adv.md")

## CLI Alternative: `adv context`

If your AI editor doesn't support MCP, you can use the CLI to export project context:

```bash
# Default: world.md + outline.md + README summaries + glossary
adv context

# Full: include all character cards and chapter scripts
adv context --full

# Chapter-specific: only context relevant to chapter 2
adv context --chapter 2
```

The output is a single Markdown document you can paste into any AI chat.

## Project Structure Expected

The MCP server expects the standard ADV.JS project structure:

```text
my-game/
├── adv.config.json          # { "format": "adv-md", "root": "./adv" }
└── adv/
    ├── settings/game.json   # Title, entryChapterId and initial variables
    ├── world.md             # World bible
    ├── outline.md           # Story outline
    ├── glossary.md          # Terminology (optional)
    ├── chapters/
    │   ├── README.md        # Chapter overview
    │   └── chapter_01.adv.md
    ├── characters/
    │   ├── README.md        # Character overview
    │   └── aria.character.md
    └── scenes/
        ├── README.md        # Scene overview
        └── school.md
```

See [Project Structure](/guide/project-structure) and [AI Formats](/ai/formats) for details on each file format.

## Embedded Web Games

MCP is an optional authoring tool for a structured ADV.JS content project; it is
not the NPC inference service used by a player. Verify the returned project root
against the intended game, since a running server is bound to its startup working
directory. A lightweight host that only compiles its own `.adv.md` files can use
file-based Agent context and its compiler without installing MCP.

See [Web Game AI Integration](/ai/web-game-integration) for a host contract,
an Agent prompt and a runtime NPC activity, and
[Lightweight Embedding](/guide/runtime/embedding) for the player-side adapter.

## References

- [JSON-RPC](https://www.jsonrpc.org/)
- [MCP](https://modelcontextprotocol.io/)
