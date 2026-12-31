import type { StoryLocale } from '../../../../../../packages/ai/src'

export interface StorySeed {
  /** Project files, `adv.config.json` and `adv/…`. */
  files: Record<string, string>
  /** Stands in when the model's segment fails twice. */
  fallback: string
  /** Optional branchless farewell segment when `last === true` fails twice. */
  fallbackLast?: string
}

const FALLBACK = 'fallback.adv.md'
const FALLBACK_LAST = 'fallback-last.adv.md'

// Raw source of each seed and sample, bundled into the AI chunk only.
const tramSeedFiles = import.meta.glob('./seeds/endless-tram/*/**/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const tramSampleFiles = import.meta.glob('./samples/endless-tram/*/**/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const lifeSeedFiles = import.meta.glob('./seeds/life-sim/*/**/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const lifeSampleFiles = import.meta.glob('./samples/life-sim/*/**/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
// Hand-written home stories loaded raw ONLY inside the lazy AI chunk for P2 continuation.
const handWrittenFiles = import.meta.glob(['../../../../../../demo/shared-stories/stories/*/**/*', '!../../../../../../demo/shared-stories/stories/compiled/**/*'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

function filesUnder(all: Record<string, string>, prefix: string): Record<string, string> {
  return Object.fromEntries(Object.entries(all)
    .filter(([path]) => path.startsWith(prefix))
    .map(([path, source]) => [path.slice(prefix.length), source]))
}

export function endlessTramSeed(locale: StoryLocale): StorySeed {
  const { [FALLBACK]: fallback, ...files } = filesUnder(tramSeedFiles, `./seeds/endless-tram/${locale}/`)
  return { files, fallback }
}

/** The sample run's project files, if one has been generated for this language. */
export function endlessTramSample(locale: StoryLocale): Record<string, string> | undefined {
  const files = filesUnder(tramSampleFiles, `./samples/endless-tram/${locale}/`)
  return Object.keys(files).length ? files : undefined
}

export function lifeSimSeed(locale: StoryLocale): StorySeed {
  const { [FALLBACK]: fallback, [FALLBACK_LAST]: fallbackLast, ...files } = filesUnder(lifeSeedFiles, `./seeds/life-sim/${locale}/`)
  return { files, fallback, fallbackLast }
}

/** Pre-generated Life Simulator sample journey for visitors without an API key. */
export function lifeSimSample(locale: StoryLocale): Record<string, string> | undefined {
  const files = filesUnder(lifeSampleFiles, `./samples/life-sim/${locale}/`)
  return Object.keys(files).length ? files : undefined
}

/** Raw project files of a hand-written home story (used for P2 AI continuation). */
export function handWrittenStoryFiles(storyId: string): Record<string, string> {
  return filesUnder(handWrittenFiles, `../../../../../../demo/shared-stories/stories/${storyId}/`)
}
