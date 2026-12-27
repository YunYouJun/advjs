import type { AdvAssetManifest, AdvAst, AdvProjectCompileOptions, AdvProjectCompileResult, AdvProjectFileMap, RuntimeAddress } from '@advjs/types'
import type { ProjectAudioOperation } from './audio-operations'
import { inspectMusicReview, musicPlaybackDefaults } from '@advjs/audio'
import { patchFlowAudioOperations, patchMarkdownAudioOperations, projectAudioOperations, readFlowAudioTarget, readMarkdownAudioTarget } from './audio-operations'
import { compileProject } from './compile'
import { flowAudioRange } from './serialize'
import { computeCanonicalProjectRevision } from './story-node-context'

export type BgmEditRequest = RuntimeAddress & {
  projectRevision: string
  change:
    | { action: 'set', asset: string, gain?: number, loop?: boolean, fade?: { in?: number, out?: number } }
    | { action: 'clear', fade?: { out?: number } }
}

/** Only compiled, included, unambiguous source nodes are editable by an agent. */
export function projectBgmTargets({ project, sourceMap, diagnostics }: AdvProjectCompileResult) {
  if (!project.program || diagnostics.some(issue => issue.severity === 'error'))
    return []
  const flowAudio = new Set(project.chapters.flatMap(chapter => chapter.flow?.nodes
    .filter(node => node.type === 'audio')
    .map(node => `${chapter.id}#${node.id}`) ?? []))
  return Object.values(project.program.chapters).flatMap(chapter => chapter.order.flatMap((nodeId) => {
    const node = chapter.nodes[nodeId]!
    const key = `${chapter.id}#${nodeId}`
    const source = sourceMap.nodes?.[key]
    if (!source || !source.path.startsWith(`${project.root}/chapters/`)
      || source.path.includes('\\') || source.path.split('/').some(part => ['', '.', '..', '.git', 'node_modules'].includes(part))) {
      return []
    }
    const audio = projectAudioOperations(node.data?.operations)
    const music = audio.filter(value => value.type === 'bgm')
    if (music.length > 1)
      return []
    if (project.format === 'flow') {
      if (!flowAudio.has(key) || !source.path.endsWith('.chapter.json'))
        return []
    }
    else {
      const replace = node.kind === 'effects' && audio.length > 0
      const insert = !node.when && ['dialog', 'narration', 'text', 'scene'].includes(node.kind)
      if (!source.path.endsWith('.adv.md') || !source.line || (!replace && !insert))
        return []
    }
    return [{
      chapterId: chapter.id,
      nodeId,
      source,
      kind: node.kind,
      text: typeof node.data?.text === 'string' ? node.data.text.slice(0, 160) : undefined,
      current: music[0] ?? null,
    }]
  }))
}

function updatedOperations(operations: ProjectAudioOperation[], change: BgmEditRequest['change'], catalog?: AdvAssetManifest) {
  if (change.action !== 'set' && change.action !== 'clear')
    throw new Error('ADV_AUDIO_INVALID_ACTION')
  const previous = operations.filter(value => value.type === 'bgm')
  if (previous.length > 1)
    throw new Error('ADV_BGM_TARGET_INVALID')
  const old = previous[0]
  // Keep the authored condition and identity when replacing a cue in place.
  const identity = {
    ...(old?.id ? { id: old.id } : {}),
    ...(old && 'when' in old ? { when: old.when } : {}),
  }
  let next: AdvAst.Bgm
  if (change.action === 'set') {
    const asset = catalog?.assets.find(entry => entry.id === change.asset)
    if (!asset || asset.kind !== 'bgm' || asset.type !== 'audio')
      throw new Error('ADV_AUDIO_OPERATION_ASSET_KIND')
    if (!inspectMusicReview(asset).canBind)
      throw new Error('ADV_AUDIO_MUSIC_REVIEW_REQUIRED')
    const defaults = musicPlaybackDefaults(asset.music?.usage ?? 'background')
    next = {
      type: 'bgm',
      action: 'set',
      ...identity,
      asset: asset.id,
      gain: change.gain ?? old?.gain ?? defaults.gain,
      loop: change.loop ?? old?.loop ?? asset.loop ?? defaults.loop,
      fade: { ...defaults.fade, ...old?.fade, ...change.fade },
    }
  }
  else {
    next = { type: 'bgm', action: 'clear', ...identity, fade: { out: change.fade?.out ?? old?.fade?.out ?? musicPlaybackDefaults('background').fade.out } }
  }
  return old ? operations.map(value => value === old ? next : value) : [...operations, next]
}

/** A dry run returns an exact replacement span, including YAML normalization. */
export async function planProjectBgmEdit(files: AdvProjectFileMap, request: BgmEditRequest, options: AdvProjectCompileOptions = {}) {
  if (await computeCanonicalProjectRevision(files) !== request.projectRevision)
    throw new Error('ADV_BGM_REVISION_CONFLICT')
  const compiled = await compileProject({ files }, options)
  const target = projectBgmTargets(compiled).find(item => item.chapterId === request.chapterId && item.nodeId === request.nodeId)
  if (!target || !Object.hasOwn(files, target.source.path))
    throw new Error('ADV_BGM_TARGET_INVALID')
  const { path, line } = target.source
  const expected = files[path]!
  const catalog = compiled.project.assets
  let range: { start: number, end: number }
  let content: string
  if (compiled.project.format === 'flow') {
    const block = readFlowAudioTarget(expected, target.nodeId)
    range = flowAudioRange(expected, target.nodeId)
    content = patchFlowAudioOperations(expected, block, updatedOperations(block.operations, request.change, catalog), catalog)
  }
  else {
    const block = await readMarkdownAudioTarget(expected, line!)
    if (block.existing !== (target.kind === 'effects'))
      throw new Error('ADV_BGM_TARGET_INVALID')
    range = { start: block.start, end: block.existing ? block.end : block.start }
    content = await patchMarkdownAudioOperations(expected, block, updatedOperations(block.operations, request.change, catalog), catalog)
  }
  if (content === expected)
    throw new Error('ADV_BGM_UNCHANGED')
  const next = { ...files, [path]: content }
  const result = await compileProject({ files: next }, options)
  if (!result.project.program || result.diagnostics.some(issue => issue.severity === 'error'))
    throw new Error('ADV_BGM_COMPILE_FAILED')
  return {
    path,
    expected,
    content,
    before: expected.slice(range.start, range.end),
    after: content.slice(range.start, range.end + content.length - expected.length),
    line: line ?? expected.slice(0, range.start).split('\n').length,
    nextRevision: await computeCanonicalProjectRevision(next),
  }
}
