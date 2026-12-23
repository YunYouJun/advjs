# @advjs/plugin-interactions

Two small, JSON-only Runtime activity plugins used by the ADV.JS demo and as
reference implementations for custom plugins:

- `starMap()` registers `star-map/compare`.
- `civilization()` registers `civilization/initialize`.

Both pause the Runtime with an `activity.request` effect. Browser or CLI hosts
render the interaction and submit a JSON result with `runtime.completeActivity()`.
Each factory also includes a static client-module descriptor, so ADV.JS can
recreate the same plugin in the browser without serializing functions.

Star map comparison normally requires a match. When the story handles both
outcomes, set `input.allowImperfect` to `true` on the activity. Players can then
keep the current offset and continue with `matched: false` and the measured
score. Aligning the map still yields a match.
