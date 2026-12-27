import type { AdvAst, AdvProjectCompileResult, RuntimeAddress } from '@advjs/types'
import { inspectMusicReview } from '@advjs/audio'
import { projectAudioOperations } from './audio-operations'

export interface ProjectBgmCue extends RuntimeAddress {
  chapterTitle: string
  source?: { path: string, line?: number, column?: number }
  operation: AdvAst.Bgm
}

/**
 * Index cues in story order. A stop belongs to a scene because different
 * branches may arrive there playing different tracks.
 */
export function indexProjectBgm(compilation: AdvProjectCompileResult) {
  const { project, sourceMap } = compilation
  const complete = Boolean(project.program) && !compilation.diagnostics.some(issue => issue.severity === 'error')
  const tracks = (project.assets?.assets ?? [])
    .filter(asset => asset.type === 'audio' && asset.kind === 'bgm')
    .map(asset => ({
      id: asset.id,
      title: asset.title ?? asset.id,
      usage: asset.music?.usage,
      review: inspectMusicReview(asset),
      cues: [] as ProjectBgmCue[],
    }))
  const byId = new Map(tracks.map(track => [track.id, track]))
  const stops: ProjectBgmCue[] = []
  for (const chapter of Object.values(project.program?.chapters ?? {})) {
    for (const nodeId of chapter.order) {
      const node = chapter.nodes[nodeId]!
      if (node.kind !== 'effects')
        continue
      for (const operation of projectAudioOperations(node.data?.operations)) {
        if (operation.type !== 'bgm')
          continue
        const location = sourceMap.nodes?.[`${chapter.id}#${nodeId}`]
        const cue: ProjectBgmCue = {
          chapterId: chapter.id,
          chapterTitle: chapter.title || chapter.id,
          nodeId,
          source: location && { path: location.path, line: location.line, column: location.column },
          operation,
        }
        if (operation.action === 'clear')
          stops.push(cue)
        else if (operation.asset)
          byId.get(operation.asset)?.cues.push(cue)
      }
    }
  }
  return { complete, tracks, stops }
}
