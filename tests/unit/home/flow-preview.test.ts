// @vitest-environment jsdom
import type { RuntimeProgram } from '@advjs/types'
import type { StoryKey } from '../../../docs/.vitepress/theme/components/home/data/skins'
import { describe, expect, it, vi } from 'vitest'
import { createApp, h, ref, shallowRef } from 'vue'
import { loadStory } from '../../../docs/.vitepress/theme/components/home/data/skins'
import { useStoryPlayer } from '../../../docs/.vitepress/theme/composables/player'
import {
  buildHomeFlowGraph,
  evaluateHomeFlowState,
  formatFlowWhen,
  layoutHomeFlow,
} from '../../../docs/.vitepress/theme/utils/home-flow'

const STORY_KEYS: StoryKey[] = ['tram', 'life', 'scifi', 'romance', 'fantasy', 'book']

interface Rect { x: number, y: number, width: number, height: number }

function rectsOverlap(a: Rect, b: Rect) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

function pointInsideRect(px: number, py: number, rect: Rect, pad = 1): boolean {
  return px > rect.x + pad && px < rect.x + rect.width - pad && py > rect.y + pad && py < rect.y + rect.height - pad
}

/** Samples interior points along an SVG path made of M / L / Q / C commands. */
function sampleSvgPath(d: string, steps = 16): Array<{ x: number, y: number }> {
  const tokens = d.match(/[MLQC]|-?\d+(?:\.\d+)?/g) ?? []
  const pts: Array<{ x: number, y: number }> = []
  let i = 0
  let cx = 0
  let cy = 0
  while (i < tokens.length) {
    const cmd = tokens[i++]
    if (cmd === 'M') {
      cx = Number(tokens[i++])
      cy = Number(tokens[i++])
      pts.push({ x: cx, y: cy })
    }
    else if (cmd === 'L') {
      const nx = Number(tokens[i++])
      const ny = Number(tokens[i++])
      for (let s = 1; s <= steps; s++) {
        const t = s / steps
        pts.push({ x: cx + (nx - cx) * t, y: cy + (ny - cy) * t })
      }
      cx = nx
      cy = ny
    }
    else if (cmd === 'Q') {
      const x1 = Number(tokens[i++])
      const y1 = Number(tokens[i++])
      const x2 = Number(tokens[i++])
      const y2 = Number(tokens[i++])
      for (let s = 1; s <= steps; s++) {
        const t = s / steps
        const u = 1 - t
        pts.push({
          x: u * u * cx + 2 * u * t * x1 + t * t * x2,
          y: u * u * cy + 2 * u * t * y1 + t * t * y2,
        })
      }
      cx = x2
      cy = y2
    }
    else if (cmd === 'C') {
      const x1 = Number(tokens[i++])
      const y1 = Number(tokens[i++])
      const x2 = Number(tokens[i++])
      const y2 = Number(tokens[i++])
      const x3 = Number(tokens[i++])
      const y3 = Number(tokens[i++])
      for (let s = 1; s <= steps; s++) {
        const t = s / steps
        const u = 1 - t
        pts.push({
          x: u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
          y: u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
        })
      }
      cx = x3
      cy = y3
    }
  }
  return pts
}

function circleOverlapsRect(cx: number, cy: number, r: number, rect: Rect): boolean {
  const closestX = Math.max(rect.x, Math.min(cx, rect.x + rect.width))
  const closestY = Math.max(rect.y, Math.min(cy, rect.y + rect.height))
  return Math.hypot(cx - closestX, cy - closestY) < r - 0.5
}

describe('home flow projection and layout', () => {
  it.each(STORY_KEYS)('builds a collision-free LR & TB layout for %s', async (key) => {
    const story = await loadStory(key)
    const graph = buildHomeFlowGraph(story.program, story.nodes)

    expect(graph.stations.length).toBeGreaterThanOrEqual(3)
    const stationIds = new Set(graph.stations.map(s => s.id))
    expect(stationIds.has(graph.entryStationId)).toBe(true)

    for (const edge of graph.edges) {
      expect(stationIds.has(edge.from)).toBe(true)
      expect(stationIds.has(edge.to)).toBe(true)
      expect(edge.sourceNodeKey).toContain('#')
    }

    for (const dir of ['LR', 'TB'] as const) {
      const layout = layoutHomeFlow(graph, dir)
      expect(Number.isFinite(layout.width)).toBe(true)
      expect(Number.isFinite(layout.height)).toBe(true)
      expect(layout.nodes.length).toBe(graph.stations.length)
      expect(layout.edges.length).toBe(graph.edges.length)

      for (const node of layout.nodes) {
        expect(Number.isFinite(node.x)).toBe(true)
        expect(Number.isFinite(node.y)).toBe(true)
        expect(node.x).toBeGreaterThanOrEqual(0)
        expect(node.y).toBeGreaterThanOrEqual(0)
      }

      for (let i = 0; i < layout.nodes.length; i++) {
        for (let j = i + 1; j < layout.nodes.length; j++)
          expect(rectsOverlap(layout.nodes[i], layout.nodes[j])).toBe(false)
      }

      for (const edge of layout.edges) {
        expect(edge.path).toMatch(/^M [\d.-]+ [\d.-]+ [LQC] /)
        expect(Number.isFinite(edge.labelX)).toBe(true)
        expect(Number.isFinite(edge.labelY)).toBe(true)

        // Ensure sampled path points never cut through any unrelated station rectangle.
        const samples = sampleSvgPath(edge.path)
        for (const node of layout.nodes) {
          if (node.id === edge.from || node.id === edge.to)
            continue
          const hit = samples.find(pt => pointInsideRect(pt.x, pt.y, node))
          expect(hit, `${key}/${dir}: edge ${edge.id} crossed node ${node.id}`).toBeUndefined()
        }

        // Ensure visible edge badges never overlap any station rectangle.
        if (edge.when || edge.isBackEdge || edge.parallelCount > 1) {
          for (const node of layout.nodes) {
            expect(
              circleOverlapsRect(edge.labelX, edge.labelY, 9, node),
              `${key}/${dir}: badge on ${edge.id} overlapped node ${node.id}`,
            ).toBe(false)
          }
        }
      }
    }
  })

  it('does not follow lingering next pointers on end nodes (last-tram)', async () => {
    const story = await loadStory('tram')
    const graph = buildHomeFlowGraph(story.program, story.nodes)
    const sea = graph.stations.find(s => s.id === 'clock#sea')!
    expect(sea.isEnding).toBe(true)
    expect(graph.edges.filter(e => e.from === 'clock#sea')).toEqual([])
  })

  it('preserves parallel choice edges and fans them separately', async () => {
    const romance = await loadStory('romance')
    const rGraph = buildHomeFlowGraph(romance.program, romance.nodes)
    const pageToClosing = rGraph.edges.filter(e => e.from === 'library#page' && e.to === 'closing#closing')
    expect(pageToClosing).toHaveLength(2)
    expect(pageToClosing[0].parallelCount).toBe(2)
    expect(pageToClosing[1].parallelCount).toBe(2)
    const rLayout = layoutHomeFlow(rGraph, 'LR')
    const laidOut = rLayout.edges.filter(e => e.from === 'library#page' && e.to === 'closing#closing')
    expect(laidOut[0].path).not.toBe(laidOut[1].path)

    const life = await loadStory('life')
    const lGraph = buildHomeFlowGraph(life.program, life.nodes)
    expect(lGraph.edges.filter(e => e.from === 'sketch#age6' && e.to === 'sketch#age12')).toHaveLength(2)
  })

  it('preserves back-edges, conditional activity bypasses, and precedence-aware negated labels', async () => {
    const fantasy = await loadStory('fantasy')
    const fGraph = buildHomeFlowGraph(fantasy.program, fantasy.nodes)
    const reedBack = fGraph.edges.find(e => e.from === 'ferry#reeds' && e.to === 'ferry#shore')
    expect(reedBack?.isBackEdge).toBe(true)

    const scifi = await loadStory('scifi')
    const sGraph = buildHomeFlowGraph(scifi.program, scifi.nodes)
    const activity = sGraph.stations.find(s => s.activityType === 'observatory/calibrate')
    expect(activity).toBeDefined()
    expect(activity?.isActivity).toBe(true)
    const bypass = sGraph.edges.find(e => e.from === 'watch#evolve' && e.kind === 'bypass')
    expect(bypass).toBeDefined()
    expect(bypass?.when).toBe('!(civilizationLevel >= 3)')
    expect(sGraph.edges.some(e => e.to === 'watch#observe' && e.isBackEdge)).toBe(true)

    expect(formatFlowWhen({
      type: 'unary',
      operator: '!',
      argument: {
        type: 'binary',
        operator: '>=',
        left: { type: 'variable', path: ['score'] },
        right: { type: 'literal', value: 2 },
      },
    })).toBe('!(score >= 2)')
  })

  it('never leaks conditional-only dialogue as static station snippet (scifi & romance)', async () => {
    const romance = await loadStory('romance')
    const rGraph = buildHomeFlowGraph(romance.program, romance.nodes)
    const closing = rGraph.stations.find(s => s.id === 'closing#closing')!
    expect(closing.snippet).not.toContain('明天放学')
    expect(closing.beats.some(b => b.whenExpr)).toBe(true)

    const scifi = await loadStory('scifi')
    const sGraph = buildHomeFlowGraph(scifi.program, scifi.nodes)
    const afterCalibrate = sGraph.stations.find(s => s.memberKeys.includes('watch#node-12'))!
    expect(afterCalibrate.snippet).toBeUndefined()
  })

  it('keeps direct dialogue choice targets and unconditional activity successors, avoids phantom fallback, and handles future variables safely', () => {
    const program: RuntimeProgram = {
      schemaVersion: 2,
      id: 'synthetic-edge-cases',
      entry: { chapterId: 'main', nodeId: 'start' },
      requiredPlugins: {},
      hash: 'synthetic',
      chapters: {
        main: {
          id: 'main',
          title: 'Main',
          entry: 'start',
          order: ['start', 'pick', 'directDlg', 'act', 'afterAct', 'fallback', 'end'],
          nodes: {
            start: { id: 'start', kind: 'dialog', data: { text: 'Opening' }, next: { chapterId: 'main', nodeId: 'pick' } },
            pick: {
              id: 'pick',
              kind: 'choices',
              data: {
                options: [
                  { id: 'c1', label: 'Direct', target: { chapterId: 'main', nodeId: 'directDlg' } },
                  {
                    id: 'c2',
                    label: 'Secret',
                    target: { chapterId: 'main', nodeId: 'act' },
                    when: {
                      type: 'binary',
                      operator: '>=',
                      left: { type: 'variable', path: ['futureScore'] },
                      right: { type: 'literal', value: 2 },
                    },
                  },
                ],
              },
              next: { chapterId: 'main', nodeId: 'fallback' },
            },
            directDlg: { id: 'directDlg', kind: 'dialog', data: { text: 'Direct line' }, next: { chapterId: 'main', nodeId: 'end' } },
            act: { id: 'act', kind: 'demo/minigame', next: { chapterId: 'main', nodeId: 'afterAct' } },
            afterAct: { id: 'afterAct', kind: 'dialog', data: { text: 'After activity' }, next: { chapterId: 'main', nodeId: 'end' } },
            fallback: { id: 'fallback', kind: 'dialog', data: { text: 'Impossible fallback' }, next: { chapterId: 'main', nodeId: 'end' } },
            end: { id: 'end', kind: 'end' },
          },
        },
      },
    }

    const graph = buildHomeFlowGraph(program)
    const covered = new Set(graph.stations.flatMap(s => s.memberKeys))
    // Every reachable non-silent node belongs to a station.
    for (const id of ['start', 'pick', 'directDlg', 'act', 'afterAct', 'end'])
      expect(covered.has(`main#${id}`)).toBe(true)

    // Because choice c1 is unconditional and targeted, fallback must NOT be reachable.
    expect(covered.has('main#fallback')).toBe(false)
    expect(graph.edges.some(e => e.to === 'main#fallback')).toBe(false)

    // Uninitialized future variable must NOT throw; classifies edge as unknown.
    const state = evaluateHomeFlowState(graph, {
      currentKey: 'main#start',
      visited: ['main#start'],
      choices: [],
      variables: {},
    })
    const secretEdge = graph.edges.find(e => e.choiceId === 'c2')!
    expect(state.unknownEdgeIds.has(secretEdge.id)).toBe(true)
    expect(state.lockedEdgeIds.has(secretEdge.id)).toBe(false)
  })

  it('evaluates confirmed choices and unlocked conditions from authoritative RuntimeState after restore()', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const story = shallowRef(await loadStory('fantasy'))
    const active = ref(false)
    let player!: ReturnType<typeof useStoryPlayer>
    const app = createApp({
      setup() {
        player = useStoryPlayer(story, active)
        player.auto.value = false
        return () => h('div')
      },
    })
    app.mount(document.createElement('div'))
    try {
      const graph = buildHomeFlowGraph(story.value.program, story.value.nodes)
      await player.jump({ chapterId: 'ferry', nodeId: 'shore' })

      const before = evaluateHomeFlowState(graph, {
        currentKey: player.currentKey.value,
        visited: player.state.value.visited,
        choices: player.state.value.choices,
        variables: player.variables.value,
      })
      const ropeEdge = graph.edges.find(e => e.to === 'far-bank#around')!
      expect(before.lockedEdgeIds.has(ropeEdge.id)).toBe(true)
      expect(before.chosenEdgeIds.size).toBe(0)

      // Search reeds to gain the rope, then snapshot & replay & restore.
      const reedsChoice = player.choices.value.find(c => c.target === '#reeds')!
      await player.choose(reedsChoice)
      const snapshot = player.save()
      await player.replay()
      expect(player.load(snapshot)).toBe(true)
      // Diagnostic trace only holds `restore`, NOT the earlier choice.
      expect(player.trace().every(entry => entry.command !== 'choose')).toBe(true)

      const after = evaluateHomeFlowState(graph, {
        currentKey: player.currentKey.value,
        visited: player.state.value.visited,
        choices: player.state.value.choices,
        variables: player.variables.value,
      })
      const reedsEdge = graph.edges.find(e => e.from === 'ferry#shore' && e.to === 'ferry#reeds')!
      expect(after.chosenEdgeIds.has(reedsEdge.id)).toBe(true)
      expect(after.unlockedEdgeIds.has(ropeEdge.id)).toBe(true)
      expect(after.visitedStationIds.has('ferry#reeds')).toBe(true)
      expect(after.inferredLinearEdgeIds.size).toBeGreaterThanOrEqual(0)
    }
    finally {
      app.unmount()
      vi.unstubAllGlobals()
    }
  })
})
