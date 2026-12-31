import type { JsonObject, RuntimeProgram } from '@advjs/types'
import lastTram from './stories/compiled/last-tram.json'

/**
 * A story the script demo plays: a small ADV.JS project under `stories/<id>/`, compiled by
 * `scripts/home-stories.ts` through `compileProject` into `stories/compiled/<id>.json`.
 */
export interface Story {
  id: string
  title: string
  program: RuntimeProgram
  /** From `adv/settings/game.json`. */
  variables: JsonObject
  /** Chapters in project order, each with the files joined into it. */
  chapters: { id: string, sources: string[] }[]
  /** Every file in the project, sorted. */
  files: string[]
  /** `chapter#node` → the file and lines that produced it. */
  nodes: Record<string, { file: string, lines: number[] }>
}

const story = (id: string, data: unknown) => ({ id, ...(data as Omit<Story, 'id'>) })

export const storyIds = {
  tram: 'last-tram',
  life: 'life-sim',
  scifi: 'observatory',
  romance: 'after-school',
  fantasy: 'beyond-the-map',
  book: 'hamster-summer',
} as const

export type StoryKey = keyof typeof storyIds

export const tramStory = story(storyIds.tram, lastTram)
const loaders = {
  life: () => import('./stories/compiled/life-sim.json'),
  scifi: () => import('./stories/compiled/observatory.json'),
  romance: () => import('./stories/compiled/after-school.json'),
  fantasy: () => import('./stories/compiled/beyond-the-map.json'),
  book: () => import('./stories/compiled/hamster-summer.json'),
}

export async function loadStory(id: StoryKey): Promise<Story> {
  if (id === 'tram')
    return tramStory
  return story(storyIds[id], (await loaders[id]()).default)
}
