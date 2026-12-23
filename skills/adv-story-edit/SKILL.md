---
name: adv-story-edit
description: Edit an ADV.JS Markdown story safely using Story Map AI context anchors and schemaVersion 1 Markdown proposals verified through the zero-error MCP planning gate.
---

# ADV Story Edit Skill

Use this skill when modifying an existing ADV.JS `.adv.md` story through MCP or generating a reviewable `MarkdownStoryProposal` for ADV.JS Editor or iOS Studio.

## Workflow

### 1. Gather a Pinned Context Anchor

Call the read-only MCP tool `adv_story_node_context` before drafting any change:

- Supply `chapterId`, and optionally `nodeId` / `choiceId` for surgical edits.
- Record the returned `projectRevision` (`sha256:...`), `plotSummary`, `sourceWindow`, incoming/outgoing transitions, and diagnostics.
- Do not edit files outside active compiled `.adv.md` chapter sources (config, assets, and unreferenced scratch files are rejected by proposal review).

### 2. Draft a Minimal `MarkdownStoryProposal` (`schemaVersion: 1`)

Build a JSON object strictly matching the proposal schema:

```json
{
  "schemaVersion": 1,
  "projectRevision": "sha256:<exact revision from adv_story_node_context>",
  "summary": "Short description of the story edit",
  "patches": [
    {
      "kind": "raw-text",
      "path": "adv/chapters/start.adv.md",
      "content": "<full updated file content>"
    }
  ]
}
```

Guidelines:

- Read the complete baseline `.adv.md` chapter file before emitting a `raw-text` patch; never construct a whole-file replacement from only the bounded `sourceWindow` snippet.
- Preserve every unrelated line, branch, explicit heading anchor (`{#id}`), `lineId`, and byte outside the intended edit.
- Only use allowlisted patch kinds: `raw-text` or `frontmatter-set` (`title`, `id`, `plotSummary`, `summary`, `description`, `tags`).
- Keep line endings consistent with the baseline file and never emit unpaired UTF-16 surrogates.
- Never silently alter `variables/set` actions or unrelated branches.

### 3. Dry-Run Against the Zero-Error Gate

Call the read-only MCP tool `adv_story_proposal_plan` with your proposal:

- Verify `canApply === true` and `afterErrorCount === 0`.
- Inspect `nodeChanges` (including `actions`, `next`, `when`, `data`, and `identity` fields) and watch for any `ambiguous` shifts.
- Check `fileDiffs` and `lineEndingChanged`.
- If `blockedReasons` is non-empty (e.g., `ADV_STORY_PROPOSAL_REVISION_MISMATCH` or `ADV_STORY_PROPOSAL_COMPILE_ERRORS`), refresh context via `adv_story_node_context`, fix the proposal, and re-run `adv_story_proposal_plan`.

### 4. Hand Off for Review or Local Commit

- **Editor / iOS Studio review**: Return the verified proposal JSON so the author can paste it into Editor's `变更审阅` drawer or iOS Studio's `Review Story Proposal` screen and apply through coordinated atomic writes.
- **Direct local workspace edit**: Only when explicitly asked to edit files directly, apply the minimal change and verify with `adv check` before finishing.
