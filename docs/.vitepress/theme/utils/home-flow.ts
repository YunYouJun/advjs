import type {
  JsonObject,
  JsonValue,
  RuntimeActionCall,
  RuntimeAddress,
  RuntimeChoice,
  RuntimeChoiceRecord,
  RuntimeExpression,
  RuntimeNode,
  RuntimeProgram,
} from '@advjs/types'
import type { Story } from '../components/home/data/skins'
import { runtimeAddressKey, runtimeConditionMatches } from '../../../../packages/core/src/runtime/headless'

export type HomeFlowDirection = 'LR' | 'TB'
export type HomeFlowStationKind = 'entry' | 'anchor' | 'choice' | 'activity' | 'end'
export type HomeFlowEdgeKind = 'choice' | 'linear' | 'bypass'
export type HomeFlowConditionState = 'true' | 'false' | 'unknown'

export interface HomeFlowSourceLocation {
  file: string
  line: number
}

export interface HomeFlowBeat {
  key: string
  text: string
  speaker?: string
  when?: string
  whenExpr?: RuntimeExpression
}

export interface HomeFlowOpenChoice {
  id: string
  label: string
  when?: string
  effects: string[]
}

export interface HomeFlowStation {
  id: string
  chapterId: string
  chapterTitle: string
  nodeId: string
  kind: HomeFlowStationKind
  title: string
  stopNumber: number
  anchorTag: string
  snippet?: string
  speaker?: string
  beats: HomeFlowBeat[]
  isEnding: boolean
  isEntry: boolean
  isActivity: boolean
  activityType?: string
  when?: string
  whenExpr?: RuntimeExpression
  jumpTarget: RuntimeAddress
  memberKeys: string[]
  choiceNodeKey?: string
  openChoices: HomeFlowOpenChoice[]
  source?: HomeFlowSourceLocation
  layer: number
  orderInLayer: number
}

export interface HomeFlowEdge {
  id: string
  from: string
  to: string
  kind: HomeFlowEdgeKind
  sourceNodeKey: string
  choiceId?: string
  label?: string
  when?: string
  whenExpr?: RuntimeExpression
  effects: string[]
  crossChapter: boolean
  isBackEdge: boolean
  isSkipEdge: boolean
  parallelIndex: number
  parallelCount: number
}

export interface HomeFlowChapterGroup {
  id: string
  title: string
  isEntry: boolean
  stationIds: string[]
}

export interface HomeFlowChapterBounds extends HomeFlowChapterGroup {
  x: number
  y: number
  width: number
  height: number
}

export interface HomeFlowGraph {
  programId: string
  entryStationId: string
  stations: HomeFlowStation[]
  edges: HomeFlowEdge[]
  chapters: HomeFlowChapterGroup[]
}

export interface HomeFlowLayoutNode extends HomeFlowStation {
  x: number
  y: number
  width: number
  height: number
}

export interface HomeFlowLayoutEdge extends HomeFlowEdge {
  path: string
  labelX: number
  labelY: number
  routedLane: boolean
  points: { x1: number, y1: number, x2: number, y2: number }
}

export interface HomeFlowLayout {
  direction: HomeFlowDirection
  width: number
  height: number
  nodeWidth: number
  nodeHeight: number
  nodes: HomeFlowLayoutNode[]
  edges: HomeFlowLayoutEdge[]
  chapters: HomeFlowChapterGroup[]
  chapterBounds: HomeFlowChapterBounds[]
  entryStationId: string
}

export interface HomeFlowRuntimeInput {
  currentKey: string
  visited: readonly string[]
  choices: readonly RuntimeChoiceRecord[]
  variables: JsonObject
}

export interface HomeFlowEvaluation {
  activeStationId: string
  visitedStationIds: ReadonlySet<string>
  chosenEdgeIds: ReadonlySet<string>
  inferredLinearEdgeIds: ReadonlySet<string>
  lockedEdgeIds: ReadonlySet<string>
  unlockedEdgeIds: ReadonlySet<string>
  unknownEdgeIds: ReadonlySet<string>
}

const BINARY_PRECEDENCE: Record<string, number> = {
  '||': 1,
  '&&': 2,
  '==': 3,
  '!=': 3,
  '<': 4,
  '<=': 4,
  '>': 4,
  '>=': 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
  '%': 6,
}

function expressionPrecedence(expr: RuntimeExpression): number {
  if (expr.type === 'binary')
    return BINARY_PRECEDENCE[expr.operator] ?? 7
  if (expr.type === 'unary')
    return 8
  return 9
}

export function formatFlowWhen(expression: RuntimeExpression, parentPrecedence = 0): string {
  let out: string
  switch (expression.type) {
    case 'literal':
      out = JSON.stringify(expression.value)
      break
    case 'variable':
      out = expression.path.join('.')
      break
    case 'unary': {
      const arg = expression.argument
      const inner = formatFlowWhen(arg, expressionPrecedence(expression))
      out = `${expression.operator}${inner}`
      break
    }
    case 'binary': {
      const prec = expressionPrecedence(expression)
      const left = formatFlowWhen(expression.left, prec)
      const right = formatFlowWhen(expression.right, prec + 1)
      out = `${left} ${expression.operator} ${right}`
      break
    }
  }
  return expressionPrecedence(expression) < parentPrecedence ? `(${out})` : out
}

export function safeFlowConditionState(
  expression: RuntimeExpression | undefined,
  variables: JsonObject,
): HomeFlowConditionState {
  if (!expression)
    return 'true'
  try {
    return runtimeConditionMatches(expression, variables) ? 'true' : 'false'
  }
  catch {
    return 'unknown'
  }
}

export function formatFlowAction(action: RuntimeActionCall): string {
  const { key, value, by } = (action.args ?? {}) as { key?: string, value?: JsonValue, by?: number }
  switch (action.type) {
    case 'variables/increment':
      return `${key} +${by ?? 1}`
    case 'variables/decrement':
      return `${key} -${by ?? 1}`
    case 'variables/set':
      return `${key} = ${JSON.stringify(value)}`
    case 'variables/toggle':
      return `!${key}`
    case 'variables/push':
    case 'variables/push-unique':
      return `${key} + ${JSON.stringify(value)}`
    case 'variables/remove':
      return `${key} - ${JSON.stringify(value)}`
    default:
      return action.type
  }
}

function getChoiceOptions(node: RuntimeNode): RuntimeChoice[] {
  const raw = node.data?.options
  return Array.isArray(raw) ? raw as unknown as RuntimeChoice[] : []
}

function getNode(program: RuntimeProgram, address: RuntimeAddress | undefined): RuntimeNode | undefined {
  if (!address)
    return undefined
  return program.chapters[address.chapterId]?.nodes[address.nodeId]
}

function resolveAddress(program: RuntimeProgram, raw: RuntimeAddress | string | undefined, fallbackChapter: string): RuntimeAddress | undefined {
  if (!raw)
    return undefined
  const addr = typeof raw === 'string'
    ? { chapterId: fallbackChapter, nodeId: raw }
    : raw
  return getNode(program, addr) ? addr : undefined
}

/**
 * Determines whether a `choices` node can statically fall through to `node.next`.
 * Mirrors `packages/runtime/src/transition.ts`: fall-through happens only when no choices
 * exist or when all choices can be hidden by `when` conditions.
 */
function choiceCanFallThrough(options: RuntimeChoice[], fallback: RuntimeAddress | undefined): boolean {
  if (!fallback)
    return false
  if (options.length === 0)
    return true
  return options.every(option => Boolean(option.when))
}

/**
 * Returns executable successor addresses following `packages/runtime/src/transition.ts`.
 * `end` nodes NEVER follow lingering `node.next` pointers.
 */
function executableSuccessors(program: RuntimeProgram, address: RuntimeAddress, node: RuntimeNode): {
  addresses: RuntimeAddress[]
  branchTargets: RuntimeAddress[]
} {
  if (node.kind === 'end')
    return { addresses: [], branchTargets: [] }
  if (node.kind !== 'choices') {
    const next = resolveAddress(program, node.next, address.chapterId)
    return { addresses: next ? [next] : [], branchTargets: [] }
  }

  const options = getChoiceOptions(node)
  const out: RuntimeAddress[] = []
  const branchTargets: RuntimeAddress[] = []
  const seen = new Set<string>()
  const push = (addr: RuntimeAddress | undefined, isBranch = false) => {
    if (!addr)
      return
    const key = runtimeAddressKey(addr)
    if (isBranch)
      branchTargets.push(addr)
    if (!seen.has(key)) {
      seen.add(key)
      out.push(addr)
    }
  }

  const fallback = resolveAddress(program, node.next, address.chapterId)
  for (const option of options) {
    const target = resolveAddress(program, option.target, address.chapterId) ?? fallback
    push(target, true)
  }
  if (choiceCanFallThrough(options, fallback))
    push(fallback, true)
  return { addresses: out, branchTargets }
}

function trimSnippet(text: string, max = 64): string {
  const compact = text.replace(/\s+/g, ' ').trim()
  return compact.length > max ? `${compact.slice(0, max - 1)}…` : compact
}

function shortTitle(text: string, max = 14): string {
  const compact = text.replace(/\s+/g, ' ').trim()
  return compact.length > max ? `${compact.slice(0, max - 1)}…` : compact
}

function resolveSourceLocation(memberKeys: string[], sourceNodes?: Story['nodes']): HomeFlowSourceLocation | undefined {
  if (!sourceNodes)
    return undefined
  for (const key of memberKeys) {
    const entry = sourceNodes[key]
    if (entry?.file && entry.lines.length > 0)
      return { file: entry.file, line: entry.lines[0] }
  }
  return undefined
}

function isActivityNode(node: RuntimeNode): boolean {
  return node.kind.includes('/')
}

/**
 * Compresses a compiled `RuntimeProgram` into a concise, skin-agnostic Story Station graph
 * that faithfully follows executable runtime semantics:
 * - `end` nodes never follow lingering `node.next` pointers;
 * - choice fall-through mirrors `transition.ts`;
 * - every reachable branch target, activity successor, and non-silent node maps to a station;
 * - conditional activity bypasses and parallel choices are preserved;
 * - beats carry their own `when` expressions so skipped dialogue is never misrepresented.
 */
export function buildHomeFlowGraph(
  program: RuntimeProgram,
  sourceNodes?: Story['nodes'],
): HomeFlowGraph {
  const entryKey = runtimeAddressKey(program.entry)
  const reachable = new Map<string, { address: RuntimeAddress, node: RuntimeNode }>()
  const directIncoming = new Map<string, Set<string>>()
  const promotedTargets = new Set<string>()
  const queue: RuntimeAddress[] = []

  const enqueue = (addr: RuntimeAddress | undefined) => {
    if (!addr)
      return
    const key = runtimeAddressKey(addr)
    if (reachable.has(key))
      return
    const node = getNode(program, addr)
    if (!node)
      return
    reachable.set(key, { address: addr, node })
    queue.push(addr)
  }

  enqueue(program.entry)

  while (queue.length > 0) {
    const addr = queue.shift()!
    const key = runtimeAddressKey(addr)
    const node = getNode(program, addr)!
    const { addresses: succs, branchTargets } = executableSuccessors(program, addr, node)

    // Promote every branch target and every activity successor so no reachable node can be dropped.
    for (const target of branchTargets)
      promotedTargets.add(runtimeAddressKey(target))
    if (isActivityNode(node)) {
      for (const next of succs)
        promotedTargets.add(runtimeAddressKey(next))
    }

    for (const next of succs) {
      const nextKey = runtimeAddressKey(next)
      if (!directIncoming.has(nextKey))
        directIncoming.set(nextKey, new Set())
      directIncoming.get(nextKey)!.add(key)
      enqueue(next)
    }
  }

  // Build stable chapter order starting with entry chapter, then declaration order.
  const chapterIds = Object.keys(program.chapters)
  chapterIds.sort((a, b) => {
    if (a === program.entry.chapterId)
      return -1
    if (b === program.entry.chapterId)
      return 1
    return 0
  })

  // Identify station roots deterministically.
  const rootKeys = new Set<string>()
  const rootOrder: string[] = []
  const addRoot = (key: string) => {
    if (rootKeys.has(key) || !reachable.has(key))
      return
    rootKeys.add(key)
    rootOrder.push(key)
  }

  addRoot(entryKey)
  for (const chapterId of chapterIds) {
    const chapter = program.chapters[chapterId]
    for (const nodeId of chapter.order) {
      const key = runtimeAddressKey({ chapterId, nodeId })
      const entry = reachable.get(key)
      if (!entry)
        continue
      const { node } = entry
      const incomingCount = directIncoming.get(key)?.size ?? 0
      if (
        node.kind === 'anchor'
        || isActivityNode(node)
        || promotedTargets.has(key)
        || (node.kind === 'choices' && incomingCount > 1)
        || (node.kind === 'end' && incomingCount > 1)
      ) {
        addRoot(key)
      }
    }
  }

  const nodeToStation = new Map<string, string>()
  const stationRecords = new Map<string, {
    rootKey: string
    address: RuntimeAddress
    rootNode: RuntimeNode
    memberKeys: string[]
    tailNode: RuntimeNode
    tailAddress: RuntimeAddress
    choiceNode?: { key: string, address: RuntimeAddress, node: RuntimeNode }
    hasEnd: boolean
  }>()

  const claimFromRoot = (rootKey: string) => {
    const { address: rootAddr, node: rootNode } = reachable.get(rootKey)!
    const memberKeys: string[] = [rootKey]
    let tailAddr = rootAddr
    let tailNode = rootNode
    let choiceNode: { key: string, address: RuntimeAddress, node: RuntimeNode } | undefined
    let hasEnd = rootNode.kind === 'end'

    if (rootNode.kind === 'choices') {
      choiceNode = { key: rootKey, address: rootAddr, node: rootNode }
    }
    else if (!isActivityNode(rootNode) && rootNode.kind !== 'end') {
      let currentAddr = rootAddr
      let currentNode = rootNode
      const guard = new Set<string>([rootKey])

      while (true) {
        const nextAddr = resolveAddress(program, currentNode.next, currentAddr.chapterId)
        if (!nextAddr)
          break
        const nextKey = runtimeAddressKey(nextAddr)
        if (guard.has(nextKey) || rootKeys.has(nextKey) || nodeToStation.has(nextKey))
          break
        const nextNode = reachable.get(nextKey)?.node
        if (!nextNode)
          break

        guard.add(nextKey)
        nodeToStation.set(nextKey, rootKey)
        memberKeys.push(nextKey)
        tailAddr = nextAddr
        tailNode = nextNode

        if (nextNode.kind === 'choices') {
          choiceNode = { key: nextKey, address: nextAddr, node: nextNode }
          break
        }
        if (nextNode.kind === 'end') {
          hasEnd = true
          break
        }
        currentAddr = nextAddr
        currentNode = nextNode
      }
    }

    stationRecords.set(rootKey, {
      rootKey,
      address: rootAddr,
      rootNode,
      memberKeys,
      tailNode,
      tailAddress: tailAddr,
      choiceNode,
      hasEnd,
    })
  }

  for (const key of rootOrder)
    nodeToStation.set(key, key)
  for (const rootKey of rootOrder)
    claimFromRoot(rootKey)

  // Guarantee zero dropped reachable non-silent nodes (e.g. disconnected cycle components).
  for (const [key, { node }] of reachable.entries()) {
    if (nodeToStation.has(key))
      continue
    if (['dialog', 'narration', 'choices', 'end'].includes(node.kind) || isActivityNode(node)) {
      addRoot(key)
      nodeToStation.set(key, key)
      claimFromRoot(key)
    }
  }

  // Build station objects.
  const stations: HomeFlowStation[] = []
  const stationById = new Map<string, HomeFlowStation>()

  rootOrder.forEach((rootKey, idx) => {
    const rec = stationRecords.get(rootKey)!
    const chapter = program.chapters[rec.address.chapterId]
    const chapterTitle = chapter?.title ?? rec.address.chapterId
    const isEntry = rootKey === entryKey
    const isActivity = isActivityNode(rec.rootNode)

    const beats: HomeFlowBeat[] = []
    let scenePlace: string | undefined
    let anchorText: string | undefined

    for (const key of rec.memberKeys) {
      const node = reachable.get(key)?.node
      if (!node)
        continue
      if (!scenePlace && node.kind === 'scene' && typeof node.data?.place === 'string' && node.data.place.trim())
        scenePlace = node.data.place.trim()
      if (!anchorText && node.kind === 'anchor' && typeof node.data?.text === 'string' && node.data.text.trim())
        anchorText = node.data.text.trim()
      if ((node.kind === 'dialog' || node.kind === 'narration') && typeof node.data?.text === 'string' && node.data.text.trim()) {
        const speaker = node.kind === 'dialog' && typeof node.data?.character === 'string' && node.data.character.trim()
          ? node.data.character.trim()
          : undefined
        beats.push({
          key,
          text: trimSnippet(node.data.text),
          speaker,
          when: node.when ? formatFlowWhen(node.when) : undefined,
          whenExpr: node.when,
        })
      }
    }

    // Only keep an unconditional beat as the static station snippet so skipped branches never leak.
    const defaultBeat = beats.find(beat => !beat.whenExpr)

    const openChoices: HomeFlowOpenChoice[] = []
    if (rec.choiceNode) {
      const opts = getChoiceOptions(rec.choiceNode.node)
      const fallback = resolveAddress(program, rec.choiceNode.node.next, rec.choiceNode.address.chapterId)
      for (const opt of opts) {
        const target = resolveAddress(program, opt.target, rec.choiceNode.address.chapterId) ?? fallback
        if (!target) {
          openChoices.push({
            id: opt.id,
            label: opt.label,
            when: opt.when ? formatFlowWhen(opt.when) : undefined,
            effects: (opt.actions ?? []).map(formatFlowAction),
          })
        }
      }
    }

    let kind: HomeFlowStationKind
    if (isEntry)
      kind = 'entry'
    else if (isActivity)
      kind = 'activity'
    else if (rec.rootNode.kind === 'end')
      kind = 'end'
    else if (rec.rootNode.kind === 'choices')
      kind = 'choice'
    else
      kind = 'anchor'

    const activityShort = isActivity ? (rec.rootNode.kind.split('/').pop() ?? rec.rootNode.kind) : undefined
    let title: string
    if (anchorText)
      title = shortTitle(anchorText)
    else if (scenePlace)
      title = shortTitle(scenePlace)
    else if (isActivity && activityShort)
      title = activityShort
    else if (rec.choiceNode && getChoiceOptions(rec.choiceNode.node).length === 1)
      title = shortTitle(getChoiceOptions(rec.choiceNode.node)[0].label)
    else if (defaultBeat)
      title = shortTitle(defaultBeat.text, 12)
    else if (rec.rootNode.kind === 'end')
      title = 'END'
    else
      title = `#${rec.address.nodeId}`

    const anchorTag = isActivity
      ? rec.rootNode.kind
      : rec.address.chapterId === program.entry.chapterId
        ? `#${rec.address.nodeId}`
        : `${rec.address.chapterId}#${rec.address.nodeId}`

    const station: HomeFlowStation = {
      id: rootKey,
      chapterId: rec.address.chapterId,
      chapterTitle,
      nodeId: rec.address.nodeId,
      kind,
      title,
      stopNumber: idx + 1,
      anchorTag,
      snippet: defaultBeat?.text,
      speaker: defaultBeat?.speaker,
      beats,
      isEnding: rec.hasEnd && !rec.choiceNode,
      isEntry,
      isActivity,
      activityType: isActivity ? rec.rootNode.kind : undefined,
      when: rec.rootNode.when ? formatFlowWhen(rec.rootNode.when) : undefined,
      whenExpr: rec.rootNode.when,
      jumpTarget: rec.address,
      memberKeys: rec.memberKeys,
      choiceNodeKey: rec.choiceNode?.key,
      openChoices,
      source: resolveSourceLocation(rec.memberKeys, sourceNodes),
      layer: 0,
      orderInLayer: 0,
    }

    stations.push(station)
    stationById.set(station.id, station)
  })

  // Emit outgoing edges preserving parallel choice edges and conditional activity bypasses.
  const rawEdges: Omit<HomeFlowEdge, 'isBackEdge' | 'isSkipEdge' | 'parallelIndex' | 'parallelCount'>[] = []

  for (const rootKey of rootOrder) {
    const rec = stationRecords.get(rootKey)!
    const fromStation = stationById.get(rootKey)!

    if (rec.choiceNode) {
      const options = getChoiceOptions(rec.choiceNode.node)
      const fallback = resolveAddress(program, rec.choiceNode.node.next, rec.choiceNode.address.chapterId)
      const coveredTargets = new Set<string>()

      options.forEach((option, index) => {
        const targetAddr = resolveAddress(program, option.target, rec.choiceNode!.address.chapterId) ?? fallback
        if (!targetAddr)
          return
        const toStationId = nodeToStation.get(runtimeAddressKey(targetAddr))
        if (!toStationId || !stationById.has(toStationId))
          return
        const toStation = stationById.get(toStationId)!
        coveredTargets.add(toStationId)
        rawEdges.push({
          id: `${rec.choiceNode!.key}::${option.id}::${index}`,
          from: fromStation.id,
          to: toStationId,
          kind: 'choice',
          sourceNodeKey: rec.choiceNode!.key,
          choiceId: option.id,
          label: option.label,
          when: option.when ? formatFlowWhen(option.when) : undefined,
          whenExpr: option.when,
          effects: (option.actions ?? []).map(formatFlowAction),
          crossChapter: fromStation.chapterId !== toStation.chapterId,
        })
      })

      if (choiceCanFallThrough(options, fallback) && fallback) {
        const toStationId = nodeToStation.get(runtimeAddressKey(fallback))
        if (toStationId && stationById.has(toStationId) && !coveredTargets.has(toStationId)) {
          const toStation = stationById.get(toStationId)!
          rawEdges.push({
            id: `${rec.choiceNode.key}::fallback::${toStationId}`,
            from: fromStation.id,
            to: toStationId,
            kind: 'linear',
            sourceNodeKey: rec.choiceNode.key,
            effects: [],
            crossChapter: fromStation.chapterId !== toStation.chapterId,
          })
        }
      }
      continue
    }

    if (rec.tailNode.kind === 'end')
      continue

    const nextAddr = resolveAddress(program, rec.tailNode.next, rec.tailAddress.chapterId)
    if (!nextAddr)
      continue
    const nextKey = runtimeAddressKey(nextAddr)
    const toStationId = nodeToStation.get(nextKey)
    if (!toStationId || !stationById.has(toStationId) || toStationId === fromStation.id)
      continue
    const toStation = stationById.get(toStationId)!
    const nextNode = reachable.get(nextKey)?.node

    rawEdges.push({
      id: `${runtimeAddressKey(rec.tailAddress)}::next::${toStationId}`,
      from: fromStation.id,
      to: toStationId,
      kind: 'linear',
      sourceNodeKey: runtimeAddressKey(rec.tailAddress),
      when: nextNode && isActivityNode(nextNode) && nextNode.when ? formatFlowWhen(nextNode.when) : undefined,
      whenExpr: nextNode && isActivityNode(nextNode) ? nextNode.when : undefined,
      effects: [],
      crossChapter: fromStation.chapterId !== toStation.chapterId,
    })

    // Preserve bypass edge around a conditional activity node.
    if (nextNode && isActivityNode(nextNode) && nextNode.when) {
      const bypassAddr = resolveAddress(program, nextNode.next, nextAddr.chapterId)
      const bypassStationId = bypassAddr ? nodeToStation.get(runtimeAddressKey(bypassAddr)) : undefined
      if (bypassStationId && stationById.has(bypassStationId) && bypassStationId !== fromStation.id) {
        const bypassStation = stationById.get(bypassStationId)!
        const negatedWhen: RuntimeExpression = { type: 'unary', operator: '!', argument: nextNode.when }
        rawEdges.push({
          id: `${runtimeAddressKey(rec.tailAddress)}::bypass::${toStationId}::${bypassStationId}`,
          from: fromStation.id,
          to: bypassStationId,
          kind: 'bypass',
          sourceNodeKey: runtimeAddressKey(rec.tailAddress),
          when: formatFlowWhen(negatedWhen),
          whenExpr: negatedWhen,
          effects: [],
          crossChapter: fromStation.chapterId !== bypassStation.chapterId,
        })
      }
    }
  }

  // Group parallel edges between the same (from, to) pair.
  const pairGroups = new Map<string, number[]>()
  rawEdges.forEach((edge, i) => {
    const pairKey = `${edge.from}->${edge.to}`
    if (!pairGroups.has(pairKey))
      pairGroups.set(pairKey, [])
    pairGroups.get(pairKey)!.push(i)
  })

  // Detect back-edges via deterministic DFS from entry.
  const adj = new Map<string, number[]>()
  rawEdges.forEach((edge, i) => {
    if (!adj.has(edge.from))
      adj.set(edge.from, [])
    adj.get(edge.from)!.push(i)
  })

  const state = new Map<string, 1 | 2>()
  const backEdgeIndices = new Set<number>()
  function dfs(stationId: string) {
    state.set(stationId, 1)
    for (const idx of adj.get(stationId) ?? []) {
      const target = rawEdges[idx].to
      const targetState = state.get(target)
      if (targetState === 1 || target === stationId)
        backEdgeIndices.add(idx)
      else if (!targetState)
        dfs(target)
    }
    state.set(stationId, 2)
  }
  if (stationById.has(entryKey))
    dfs(entryKey)
  for (const s of stations) {
    if (!state.has(s.id))
      dfs(s.id)
  }

  // Assign DAG layers via longest path on non-back-edges.
  const layers = new Map<string, number>()
  for (const s of stations)
    layers.set(s.id, 0)

  for (let pass = 0; pass < stations.length; pass++) {
    let changed = false
    rawEdges.forEach((edge, idx) => {
      if (backEdgeIndices.has(idx))
        return
      const srcLayer = layers.get(edge.from) ?? 0
      const dstLayer = layers.get(edge.to) ?? 0
      if (srcLayer + 1 > dstLayer) {
        layers.set(edge.to, srcLayer + 1)
        changed = true
      }
    })
    if (!changed)
      break
  }

  // Order stations inside each layer deterministically by chapter order then declaration order.
  const chapterRank = new Map(chapterIds.map((id, i) => [id, i]))
  const declRank = new Map(rootOrder.map((id, i) => [id, i]))
  const byLayer = new Map<number, HomeFlowStation[]>()
  for (const s of stations) {
    s.layer = layers.get(s.id) ?? 0
    if (!byLayer.has(s.layer))
      byLayer.set(s.layer, [])
    byLayer.get(s.layer)!.push(s)
  }
  for (const group of byLayer.values()) {
    group.sort((a, b) => {
      const ca = chapterRank.get(a.chapterId) ?? 99
      const cb = chapterRank.get(b.chapterId) ?? 99
      return ca - cb || (declRank.get(a.id) ?? 0) - (declRank.get(b.id) ?? 0)
    })
    group.forEach((s, i) => {
      s.orderInLayer = i
    })
  }

  const edges: HomeFlowEdge[] = rawEdges.map((edge, idx) => {
    const pairKey = `${edge.from}->${edge.to}`
    const group = pairGroups.get(pairKey)!
    const parallelIndex = group.indexOf(idx)
    const srcLayer = layers.get(edge.from) ?? 0
    const dstLayer = layers.get(edge.to) ?? 0
    const isBackEdge = backEdgeIndices.has(idx) || dstLayer <= srcLayer
    const isSkipEdge = !isBackEdge && (dstLayer - srcLayer) > 1
    return {
      ...edge,
      isBackEdge,
      isSkipEdge,
      parallelIndex,
      parallelCount: group.length,
    }
  })

  const chapters: HomeFlowChapterGroup[] = chapterIds
    .map(id => ({
      id,
      title: program.chapters[id]?.title ?? id,
      isEntry: id === program.entry.chapterId,
      stationIds: stations.filter(s => s.chapterId === id).map(s => s.id),
    }))
    .filter(group => group.stationIds.length > 0)

  return {
    programId: program.id,
    entryStationId: entryKey,
    stations,
    edges,
    chapters,
  }
}

function roundedOrthogonalPath(pts: { x: number, y: number }[], radius = 12): string {
  if (pts.length < 2)
    return ''
  let d = `M ${pts[0].x} ${pts[0].y}`
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]
    const curr = pts[i]
    const next = pts[i + 1]
    const d1x = curr.x - prev.x
    const d1y = curr.y - prev.y
    const d2x = next.x - curr.x
    const d2y = next.y - curr.y
    const len1 = Math.hypot(d1x, d1y)
    const len2 = Math.hypot(d2x, d2y)
    const r = Math.min(radius, len1 / 2, len2 / 2)
    if (r < 1) {
      d += ` L ${curr.x} ${curr.y}`
      continue
    }
    const p1x = curr.x - (d1x / len1) * r
    const p1y = curr.y - (d1y / len1) * r
    const p2x = curr.x + (d2x / len2) * r
    const p2y = curr.y + (d2y / len2) * r
    d += ` L ${p1x} ${p1y} Q ${curr.x} ${curr.y} ${p2x} ${p2y}`
  }
  const last = pts.at(-1)!
  d += ` L ${last.x} ${last.y}`
  return d
}

/**
 * Deterministic layered layout (`LR` or `TB`) with unobstructed outer orthogonal lanes
 * for BOTH skip-edges (spanning >1 layer) and back-edges, plus chapter bounding hulls.
 */
export function layoutHomeFlow(graph: HomeFlowGraph, direction: HomeFlowDirection = 'LR'): HomeFlowLayout {
  const isLR = direction === 'LR'
  const nodeWidth = isLR ? 152 : 168
  const nodeHeight = isLR ? 56 : 52
  const colGap = isLR ? 56 : 26
  const rowGap = isLR ? 26 : 44
  const laneStep = 26

  const byLayer = new Map<number, HomeFlowStation[]>()
  let maxLayer = 0
  let maxLayerCount = 1
  for (const station of graph.stations) {
    if (!byLayer.has(station.layer))
      byLayer.set(station.layer, [])
    byLayer.get(station.layer)!.push(station)
    if (station.layer > maxLayer)
      maxLayer = station.layer
  }
  for (const list of byLayer.values()) {
    list.sort((a, b) => a.orderInLayer - b.orderInLayer)
    if (list.length > maxLayerCount)
      maxLayerCount = list.length
  }

  // Assign each routed edge (skip or back) to a dedicated outer side (start = top/left, end = bottom/right).
  const routedEdges = graph.edges.filter(e => e.isBackEdge || e.isSkipEdge)
  const startLaneEdges: string[] = []
  const endLaneEdges: string[] = []
  const stationById = new Map(graph.stations.map(s => [s.id, s]))
  routedEdges.forEach((edge, i) => {
    const from = stationById.get(edge.from)
    const fromIsFirst = from && from.orderInLayer === 0 && (byLayer.get(from.layer)?.length ?? 1) > 1
    // Skip edges prefer the outer top/left lane when originating near top/left, otherwise balance cleanly.
    if (edge.isSkipEdge) {
      if (i % 2 === 0 || fromIsFirst)
        startLaneEdges.push(edge.id)
      else
        endLaneEdges.push(edge.id)
    }
    else {
      // Back-edges go on start side if originating from the top-most row, else bottom/right outer lane.
      if (fromIsFirst)
        startLaneEdges.push(edge.id)
      else
        endLaneEdges.push(edge.id)
    }
  })

  const startLanePad = startLaneEdges.length > 0 ? 22 + startLaneEdges.length * laneStep : 0
  const endLanePad = endLaneEdges.length > 0 ? 22 + endLaneEdges.length * laneStep : 0

  const padTop = 36 + (isLR ? startLanePad : 0)
  const padBottom = 26 + (isLR ? endLanePad : 0)
  const padLeft = 28 + (!isLR ? startLanePad : 0)
  const padRight = 28 + (!isLR ? endLanePad : 0)

  const totalMain = isLR
    ? (maxLayer + 1) * nodeWidth + maxLayer * colGap
    : maxLayerCount * nodeWidth + (maxLayerCount - 1) * colGap
  const totalCross = isLR
    ? maxLayerCount * nodeHeight + (maxLayerCount - 1) * rowGap
    : (maxLayer + 1) * nodeHeight + maxLayer * rowGap

  const nodes: HomeFlowLayoutNode[] = []
  const nodeMap = new Map<string, HomeFlowLayoutNode>()

  for (let layer = 0; layer <= maxLayer; layer++) {
    const list = byLayer.get(layer) ?? []
    const span = isLR
      ? list.length * nodeHeight + Math.max(0, list.length - 1) * rowGap
      : list.length * nodeWidth + Math.max(0, list.length - 1) * colGap
    const offset = isLR ? (totalCross - span) / 2 : (totalMain - span) / 2

    list.forEach((station, idx) => {
      const x = isLR
        ? padLeft + layer * (nodeWidth + colGap)
        : padLeft + offset + idx * (nodeWidth + colGap)
      const y = isLR
        ? padTop + offset + idx * (nodeHeight + rowGap)
        : padTop + layer * (nodeHeight + rowGap)
      const placed: HomeFlowLayoutNode = {
        ...station,
        x,
        y,
        width: nodeWidth,
        height: nodeHeight,
      }
      nodes.push(placed)
      nodeMap.set(placed.id, placed)
    })
  }

  const contentTop = padTop
  const contentBottom = padTop + totalCross
  const contentLeft = padLeft
  const contentRight = padLeft + totalMain

  const edges: HomeFlowLayoutEdge[] = graph.edges.flatMap<HomeFlowLayoutEdge>((edge) => {
    const from = nodeMap.get(edge.from)
    const to = nodeMap.get(edge.to)
    if (!from || !to)
      return []

    const startLaneIdx = startLaneEdges.indexOf(edge.id)
    const endLaneIdx = endLaneEdges.indexOf(edge.id)

    if (startLaneIdx !== -1 || endLaneIdx !== -1) {
      const onStart = startLaneIdx !== -1
      const laneIdx = onStart ? startLaneIdx : endLaneIdx
      const portJitter = (laneIdx % 3 - 1) * 10

      if (isLR) {
        const x1 = from.x + from.width / 2 + portJitter
        const x2 = to.x + to.width / 2 - portJitter
        const y1 = onStart ? from.y : from.y + from.height
        const y2 = onStart ? to.y : to.y + to.height
        const laneY = onStart
          ? contentTop - 20 - laneIdx * laneStep
          : contentBottom + 20 + laneIdx * laneStep

        // If the source/target sits in an inner row of its layer, exit sideways into the nearest gap
        // before running vertically to the outer lane so the wire never crosses a sibling node.
        const fromHasBlocker = nodes.some(n =>
          n.id !== from.id
          && n.x < x1 && n.x + n.width > x1
          && (onStart ? n.y < y1 : n.y > y1),
        )
        const toHasBlocker = nodes.some(n =>
          n.id !== to.id
          && n.x < x2 && n.x + n.width > x2
          && (onStart ? n.y < y2 : n.y > y2),
        )

        const pts: { x: number, y: number }[] = []
        const exitGapX = edge.isBackEdge ? from.x + from.width + 16 : from.x + from.width + 14
        const entryGapX = to.x - 14

        if (fromHasBlocker) {
          const sx = from.x + from.width
          const sy = from.y + from.height / 2
          pts.push({ x: sx, y: sy }, { x: exitGapX, y: sy }, { x: exitGapX, y: laneY })
        }
        else {
          pts.push({ x: x1, y: y1 }, { x: x1, y: laneY })
        }

        if (toHasBlocker) {
          const ex = to.x
          const ey = to.y + to.height / 2
          pts.push({ x: entryGapX, y: laneY }, { x: entryGapX, y: ey }, { x: ex, y: ey })
        }
        else {
          pts.push({ x: x2, y: laneY }, { x: x2, y: y2 })
        }

        const segStart = fromHasBlocker ? exitGapX : x1
        const segEnd = toHasBlocker ? entryGapX : x2
        const first = pts[0]
        const last = pts.at(-1)!
        return [{
          ...edge,
          path: roundedOrthogonalPath(pts, 10),
          labelX: (segStart + segEnd) / 2,
          labelY: laneY,
          routedLane: true,
          points: { x1: first.x, y1: first.y, x2: last.x, y2: last.y },
        }]
      }
      else {
        const y1 = from.y + from.height / 2 + portJitter
        const y2 = to.y + to.height / 2 - portJitter
        const x1 = onStart ? from.x : from.x + from.width
        const x2 = onStart ? to.x : to.x + to.width
        const laneX = onStart
          ? contentLeft - 20 - laneIdx * laneStep
          : contentRight + 20 + laneIdx * laneStep

        const fromHasBlocker = nodes.some(n =>
          n.id !== from.id
          && n.y < y1 && n.y + n.height > y1
          && (onStart ? n.x < x1 : n.x > x1),
        )
        const toHasBlocker = nodes.some(n =>
          n.id !== to.id
          && n.y < y2 && n.y + n.height > y2
          && (onStart ? n.x < x2 : n.x > x2),
        )

        const pts: { x: number, y: number }[] = []
        const exitGapY = from.y + from.height + 14
        const entryGapY = to.y - 14

        if (fromHasBlocker) {
          const sx = from.x + from.width / 2
          const sy = from.y + from.height
          pts.push({ x: sx, y: sy }, { x: sx, y: exitGapY }, { x: laneX, y: exitGapY })
        }
        else {
          pts.push({ x: x1, y: y1 }, { x: laneX, y: y1 })
        }

        if (toHasBlocker) {
          const ex = to.x + to.width / 2
          const ey = to.y
          pts.push({ x: laneX, y: entryGapY }, { x: ex, y: entryGapY }, { x: ex, y: ey })
        }
        else {
          pts.push({ x: laneX, y: y2 }, { x: x2, y: y2 })
        }

        const segStart = fromHasBlocker ? exitGapY : y1
        const segEnd = toHasBlocker ? entryGapY : y2
        const first = pts[0]
        const last = pts.at(-1)!
        return [{
          ...edge,
          path: roundedOrthogonalPath(pts, 10),
          labelX: laneX,
          labelY: (segStart + segEnd) / 2,
          routedLane: true,
          points: { x1: first.x, y1: first.y, x2: last.x, y2: last.y },
        }]
      }
    }

    const fan = edge.parallelCount > 1
      ? (edge.parallelIndex - (edge.parallelCount - 1) / 2) * 28
      : 0

    if (isLR) {
      const x1 = from.x + from.width
      const y1 = from.y + from.height / 2 + fan * 0.25
      const x2 = to.x
      const y2 = to.y + to.height / 2 + fan * 0.25
      const dx = Math.max(26, (x2 - x1) * 0.52)
      const path = `M ${x1} ${y1} C ${x1 + dx} ${y1 + fan * 0.9}, ${x2 - dx} ${y2 + fan * 0.9}, ${x2} ${y2}`
      return [{
        ...edge,
        path,
        labelX: (x1 + x2) / 2,
        labelY: (y1 + y2) / 2 + fan * 0.72,
        routedLane: false,
        points: { x1, y1, x2, y2 },
      }]
    }
    else {
      const x1 = from.x + from.width / 2 + fan * 0.3
      const y1 = from.y + from.height
      const x2 = to.x + to.width / 2 + fan * 0.3
      const y2 = to.y
      const dy = Math.max(22, (y2 - y1) * 0.52)
      const path = `M ${x1} ${y1} C ${x1 + fan * 0.9} ${y1 + dy}, ${x2 + fan * 0.9} ${y2 - dy}, ${x2} ${y2}`
      return [{
        ...edge,
        path,
        labelX: (x1 + x2) / 2 + fan * 0.72,
        labelY: (y1 + y2) / 2,
        routedLane: false,
        points: { x1, y1, x2, y2 },
      }]
    }
  })

  // Compute subtle chapter grouping bounds when a chapter contains 2+ stations (or multiple chapters exist).
  const chapterBounds: HomeFlowChapterBounds[] = []
  if (graph.chapters.length > 1) {
    for (const ch of graph.chapters) {
      const members = ch.stationIds
        .map(id => nodeMap.get(id))
        .filter((n): n is HomeFlowLayoutNode => Boolean(n))
      if (!members.length)
        continue
      const minX = Math.min(...members.map(m => m.x))
      const minY = Math.min(...members.map(m => m.y))
      const maxX = Math.max(...members.map(m => m.x + m.width))
      const maxY = Math.max(...members.map(m => m.y + m.height))
      // Skip bounding frame if any foreign chapter's node overlaps it (prevents misleading nesting).
      const overlapsForeign = nodes.some(n =>
        n.chapterId !== ch.id
        && n.x < maxX + 8 && n.x + n.width > minX - 8
        && n.y < maxY + 8 && n.y + n.height > minY - 22,
      )
      if (!overlapsForeign) {
        chapterBounds.push({
          ...ch,
          x: minX - 8,
          y: minY - 22,
          width: (maxX - minX) + 16,
          height: (maxY - minY) + 30,
        })
      }
    }
  }

  return {
    direction,
    width: Math.max(240, padLeft + totalMain + padRight),
    height: Math.max(180, padTop + totalCross + padBottom),
    nodeWidth,
    nodeHeight,
    nodes,
    edges,
    chapters: graph.chapters,
    chapterBounds,
    entryStationId: graph.entryStationId,
  }
}

/**
 * Evaluates live progression strictly from authoritative `RuntimeState` fields
 * (`visited`, `choices`, `variables`) — never from bounded diagnostic `trace()`.
 */
export function evaluateHomeFlowState(
  graph: HomeFlowGraph,
  input: HomeFlowRuntimeInput,
): HomeFlowEvaluation {
  const visitedSet = new Set(input.visited)
  const visitedStationIds = new Set<string>()
  let activeStationId = graph.entryStationId

  for (const station of graph.stations) {
    if (station.memberKeys.includes(input.currentKey))
      activeStationId = station.id
    if (station.memberKeys.some(key => visitedSet.has(key)))
      visitedStationIds.add(station.id)
  }

  const chosenPairs = new Set(
    input.choices.map(record => `${runtimeAddressKey(record.node)}::${record.choiceId}`),
  )

  const chosenEdgeIds = new Set<string>()
  const inferredLinearEdgeIds = new Set<string>()
  const lockedEdgeIds = new Set<string>()
  const unlockedEdgeIds = new Set<string>()
  const unknownEdgeIds = new Set<string>()

  for (const edge of graph.edges) {
    if (edge.kind === 'choice' && edge.choiceId) {
      if (chosenPairs.has(`${edge.sourceNodeKey}::${edge.choiceId}`))
        chosenEdgeIds.add(edge.id)
    }
    else if (visitedStationIds.has(edge.from) && visitedStationIds.has(edge.to)) {
      inferredLinearEdgeIds.add(edge.id)
    }

    if (edge.whenExpr) {
      const state = safeFlowConditionState(edge.whenExpr, input.variables)
      if (state === 'true')
        unlockedEdgeIds.add(edge.id)
      else if (state === 'false')
        lockedEdgeIds.add(edge.id)
      else
        unknownEdgeIds.add(edge.id)
    }
  }

  return {
    activeStationId,
    visitedStationIds,
    chosenEdgeIds,
    inferredLinearEdgeIds,
    lockedEdgeIds,
    unlockedEdgeIds,
    unknownEdgeIds,
  }
}
