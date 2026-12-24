/**
 * Compiles the landing page stories. Each folder in
 * `docs/.vitepress/theme/components/home/data/stories/` is a small ADV.JS project
 * (`adv.config.json`, `adv/settings/game.json`, `adv/chapters/<chapter>/*.adv.md`, …) and goes
 * through `compileProject`, the same path `adv check` and `adv build` use. Each one is written to
 * `stories/compiled/<story>.json`: the RuntimeProgram, the chapters and their source files, the
 * initial variables, and the file and lines behind every node.
 *
 * Run after editing a story: `pnpm tsx scripts/home-stories.ts`
 */
import { compileStories } from './compile-stories'

await compileStories(new URL('../docs/.vitepress/theme/components/home/data/stories/', import.meta.url))
