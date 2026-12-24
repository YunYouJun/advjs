# @advjs/plugin-interactions

Small, JSON-only Runtime activity plugins used by the ADV.JS demo and as
reference implementations for custom plugins:

- `starMap()` registers `star-map/compare`.
- `civilization()` registers `civilization/initialize`.
- `dice()` registers `dice/check` for deterministic tabletop dice checks (`NdS±M`, optional `modifierVariable`, DC comparison, critical rules, and seeded replay).
- `randomEncounter()` registers `encounter/random` for weighted encounter decks or host/AI-generated events with whitelisted, bounded variable deltas and history tracking.

All plugins pause the Runtime with an `activity.request` effect. Browser or CLI
hosts render the interaction and submit a JSON result with
`runtime.completeActivity()`. Each factory also includes a static client-module
descriptor, so ADV.JS can recreate the same plugin in the browser without
serializing functions.

Star map comparison normally requires a match. When the story handles both
outcomes, set `input.allowImperfect` to `true` on the activity. Players can then
keep the current offset and continue with `matched: false` and the measured
score. Aligning the map still yields a match.

Example `.adv.md` usage:

````adv
```yaml
type: activity
use: dice/check
input:
  title: 观测说服检定
  notation: 1d20+2
  modifierVariable: empathy
  dc: 12
```
````

Pure deterministic helpers (`parseDiceNotation`, `evaluateDiceRoll`,
`nextSeededRandom`, `pickWeightedEncounter`, `clampVariableDeltas`) are
exported from `@advjs/plugin-interactions` so scripts, tests, and custom hosts
share the same rules.
