import type { RuntimeProgram, RuntimeSnapshot } from '@advjs/runtime'
import type { StoryRestartRule } from '../../packages/core/src/compiler/restart-snapshot'
import type { Stop } from './journey'
import { validateRuntimeSnapshot } from '@advjs/runtime'
import { migrateStoryText } from '../../packages/core/src/compiler/markdown-snapshot'
import { restartStorySnapshot } from '../../packages/core/src/compiler/restart-snapshot'
import { plugins } from './journey'

interface Release {
  toHash: string
  previous: () => Promise<{ default: unknown }>
  mode: 'text' | 'restart'
}

// Frozen programs are loaded only for an exact pair of releases. Never guess a rule from node IDs.
export const releases: Record<Stop, Record<string, Release>> = {
  tram: {
    '48c4846b26b3137cc9ab7ad835a0744a76a6194707b3d6d4d0bdd6195fee60be': {
      toHash: '10fe43be85f303c206e743b4be6a4f9fdaa14e16224189b2f63b021428977364',
      previous: () => import('./releases/last-tram.json'),
      mode: 'restart',
    },
  },
  romance: {
    '44efa0692b234b26bacff18ec91fc20eb22e745763025e715eb9e31861e3332b': {
      toHash: 'e5c00e30e8dbe30c2ed127ff1715a083aea5eefc1325c56b7911bbf389ba4df5',
      previous: () => import('./releases/after-school.json'),
      mode: 'restart',
    },
  },
  book: {
    f0e2ef2603bfa8fefe0ec85d348232eb3b9b34ba4105dcb5d890b4582160f544: {
      toHash: '32698c4c2dc403e5eee9dfc2b53854be22784d063f7498a1c0aa4f5a77c5b5ba',
      previous: () => import('./releases/hamster-summer.json'),
      mode: 'restart',
    },
  },
  life: {
    '53cc9d935bae38adcc8ee8a3907dd77e079ae2c9228ce53e615a93132e0ecf2c': {
      toHash: '6d62d833fd7463516b4c5f64039c8486ade0f1c5fb1d21558c2927e0ff4a61cd',
      previous: () => import('./releases/life-sim.json'),
      mode: 'text',
    },
  },
  fantasy: {
    '1319c92e07e96eb2559d1673e6c201db2b5aa87de557aadb25e2a5a4d8905802': {
      toHash: '296c48a6a659784af6ac775aa11e7e6edb4ad7e42574e82c187893d68252bc7d',
      previous: () => import('./releases/beyond-the-map.json'),
      mode: 'text',
    },
  },
  scifi: {
    '351f6a8dff3a905f8dcd256dadeb91ef43308a78ef4dbf4503f154ba907d2eb9': {
      toHash: '4514809fce009666f9fcf47bc933efe15026050ee046a1cb15592f1b9a316562',
      previous: () => import('./releases/observatory.json'),
      mode: 'restart',
    },
  },
  letter: {
    b241d3d19406ee77178be072871f4a7140ca5c0a0ea296c2acf5a73bb9ca5139: {
      toHash: '5f8c2c311249ded952ea06856c16e313575d7567078813fee5732261c03b8d5d',
      previous: () => import('./releases/letter-v1.json'),
      mode: 'text',
    },
  },
}

type Restart = Pick<StoryRestartRule, 'anchor' | 'defaults' | 'transfer' | 'optional'>

function restartPoint(stop: Stop, { state }: RuntimeSnapshot): Restart {
  const chapterId = state.cursor.chapterId
  const visited = (id: string) => state.visited.includes(`${chapterId}#${id}`)
  const point = (nodeId: string): Restart => ({ anchor: { chapterId, nodeId }, transfer: {} })

  // Re-enter the chosen branch so the new script replays the stage and records the same memory.
  if (!state.pendingActivity) {
    if (stop === 'tram') {
      if (chapterId === 'tram' && visited('bookshop'))
        return point('bookshop')
      if (chapterId === 'clock')
        return point(visited('sea') ? 'sea' : visited('observatory') ? 'observatory' : 'clock')
    }
    if (stop === 'book' && chapterId === 'evening') {
      if (state.stage.cg === 'night' || visited('knock'))
        return point('knock')
      if (visited('seed'))
        return point('seed')
    }
    if (stop === 'romance' && chapterId === 'closing')
      return { ...point('closing'), transfer: { affection: 'affection' }, defaults: { affection: 0 } }
    if (stop === 'scifi' && ['watch', 'contact'].includes(chapterId)) {
      return {
        ...point(chapterId === 'watch' ? 'observe' : 'contact'),
        transfer: { civilizationLevel: 'civilizationLevel', observationCount: 'observationCount' },
        defaults: { civilizationLevel: 1, observationCount: 0, aligned: false },
        optional: ['civilizationLevel', 'observationCount'],
      }
    }
  }
  throw new Error('没有可安全重启的锚点')
}

export async function prepareUpgrade(stop: Stop, snapshot: RuntimeSnapshot, current: RuntimeProgram) {
  const fromHash = snapshot.program.hash
  const registry = releases[stop]
  const entry = Object.hasOwn(registry, fromHash) && registry[fromHash]
  if (snapshot.program.id !== current.id || !entry || entry.toHash !== current.hash)
    throw new Error('未登记的车票版本')
  const previous = (await entry.previous()).default as RuntimeProgram
  const original = validateRuntimeSnapshot(snapshot, previous)
  if (entry.mode === 'text')
    return { migrated: (await migrateStoryText(original, previous, current)).migrated }

  const rule = restartPoint(stop, original)
  return {
    anchor: rule.anchor,
    async confirm() {
      const { migrated } = await restartStorySnapshot(original, previous, current, {
        ...rule,
        fromChapter: original.state.cursor.chapterId,
        fromHash,
        toHash: entry.toHash,
      }, plugins)
      return migrated
    },
  }
}
