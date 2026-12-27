import type { AdvAst, AdvProjectCompileResult, RuntimeAddress } from '@advjs/types'
import { inspectMusicReview } from '@advjs/audio'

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
      const operations = node.data?.operations
      if (node.kind !== 'effects' || !Array.isArray(operations))
        continue
      for (const value of operations) {
        if (!value || typeof value !== 'object' || Array.isArray(value) || value.type !== 'bgm')
          continue
        const location = sourceMap.nodes?.[`${chapter.id}#${nodeId}`]
        const operation = value as unknown as AdvAst.Bgm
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
