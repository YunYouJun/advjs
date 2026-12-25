import type { ExecutionRecord, RouteStep } from './route'
import { existsSync } from 'node:fs'
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { dirname, resolve } from 'pathe'

export interface PostProductionOptions {
  fps?: number
  width?: number
  height?: number
  title?: string
  minCueMs?: number
  tailMs?: number
  mediaPath?: string
  excludePaths?: string[]
}

export interface SubtitleCue {
  index: number
  startMs: number
  endMs: number
  chapter: string
  node: string
  kind?: string
  speaker?: string
  text: string
}

export interface ChapterMarker {
  index: number
  title: string
  chapter: string
  startMs: number
  endMs: number
}

export interface EditMarker {
  kind: 'chapter' | 'scene' | 'choice'
  timeMs: number
  label: string
  note?: string
}

export interface PostProductionOutputs {
  srt?: string
  ass?: string
  chapters?: string
  edl?: string
  fcpxml?: string
}

export interface BatchRouteEntry {
  name: string
  route?: RouteStep[]
  start?: string
  until?: string
}

const SPEAKER_ASS_COLORS = [
  '&H008CC7FF', // warm amber
  '&H00FFD29D', // soft cyan
  '&H00B5E5A8', // sage green
  '&H00C6B2FF', // muted rose
  '&H00FFE6A3', // pale blue
  '&H00A3D8FF', // apricot
]

const SKIP_SUBTITLE_KINDS = new Set(['choices', 'end', 'anchor', 'actions', 'effects'])
const SAFE_ROUTE_NAME_RE = /^[\w.-]+$/iu

function clampMs(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0
}

function pad(value: number, width = 2): string {
  return String(Math.max(0, Math.floor(value))).padStart(width, '0')
}

function formatSrtTime(ms: number): string {
  const total = clampMs(ms)
  const hours = Math.floor(total / 3_600_000)
  const minutes = Math.floor((total % 3_600_000) / 60_000)
  const seconds = Math.floor((total % 60_000) / 1000)
  const millis = total % 1000
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(millis, 3)}`
}

function formatAssTime(ms: number): string {
  const total = clampMs(ms)
  const hours = Math.floor(total / 3_600_000)
  const minutes = Math.floor((total % 3_600_000) / 60_000)
  const seconds = Math.floor((total % 60_000) / 1000)
  const centis = Math.floor((total % 1000) / 10)
  return `${hours}:${pad(minutes)}:${pad(seconds)}.${pad(centis)}`
}

function formatChapterTimestamp(ms: number, forceHours: boolean): string {
  const totalSec = Math.floor(clampMs(ms) / 1000)
  const hours = Math.floor(totalSec / 3600)
  const minutes = Math.floor((totalSec % 3600) / 60)
  const seconds = totalSec % 60
  if (forceHours || hours > 0)
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
  return `${pad(minutes)}:${pad(seconds)}`
}

function formatSmpteTimecode(ms: number, fps: number): string {
  const safeFps = Math.max(1, Math.round(fps))
  const totalFrames = Math.floor((clampMs(ms) * safeFps) / 1000)
  const frames = totalFrames % safeFps
  const totalSec = Math.floor(totalFrames / safeFps)
  const seconds = totalSec % 60
  const minutes = Math.floor(totalSec / 60) % 60
  const hours = Math.floor(totalSec / 3600)
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}:${pad(frames)}`
}

function escapeAssText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\\/g, '＼')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/\n/g, '\\N')
}

function sanitizeAssStyleName(name: string): string {
  const clean = name.replace(/[,\r\n{}]/g, '_').trim()
  return clean || 'Speaker'
}

function escapeFfmetadataValue(value: string): string {
  return value.replace(/[=;#\\\n]/g, (ch) => {
    if (ch === '\n')
      return '\\\n'
    return `\\${ch}`
  })
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function resolveDurationMs(record: ExecutionRecord, tailMs: number): number {
  if (typeof record.durationMs === 'number' && Number.isFinite(record.durationMs) && record.durationMs > 0)
    return Math.max(1, Math.round(record.durationMs))
  const lastElapsed = record.timeline.at(-1)?.elapsedMs ?? 0
  return Math.max(lastElapsed + tailMs, 1000)
}

export function extractSubtitleCues(record: ExecutionRecord, options: PostProductionOptions = {}): SubtitleCue[] {
  const minCueMs = options.minCueMs ?? 600
  const tailMs = options.tailMs ?? 1500
  const totalDurationMs = resolveDurationMs(record, tailMs)
  const timeline = record.timeline

  const cues: SubtitleCue[] = []
  for (let i = 0; i < timeline.length; i++) {
    const stop = timeline[i]
    const rawText = typeof stop.text === 'string' ? stop.text.trim() : ''
    if (!rawText)
      continue
    if (stop.kind && SKIP_SUBTITLE_KINDS.has(stop.kind))
      continue
    // Instantaneous scene traversals logged at the same timestamp as the following line belong in edit markers, not 1ms subtitle cues.
    if (stop.kind === 'scene' && stop.status === 'entered')
      continue
    const startMs = clampMs(stop.elapsedMs)
    const nextElapsed = timeline[i + 1]?.elapsedMs
    let endMs = nextElapsed !== undefined ? clampMs(nextElapsed) : Math.max(startMs + 1, totalDurationMs)
    if (endMs < startMs + minCueMs)
      endMs = nextElapsed !== undefined ? startMs + minCueMs : Math.min(Math.max(startMs + 1, totalDurationMs), startMs + minCueMs)
    if (nextElapsed !== undefined && endMs > clampMs(nextElapsed))
      endMs = Math.max(startMs + 1, clampMs(nextElapsed))
    cues.push({
      index: cues.length + 1,
      startMs,
      endMs,
      chapter: stop.chapter,
      node: stop.node,
      ...(stop.kind ? { kind: stop.kind } : {}),
      ...(stop.speaker ? { speaker: stop.speaker.trim() } : {}),
      text: rawText,
    })
  }
  return cues
}

export function extractChapterMarkers(record: ExecutionRecord, options: PostProductionOptions = {}): ChapterMarker[] {
  const tailMs = options.tailMs ?? 1500
  const totalDurationMs = resolveDurationMs(record, tailMs)
  const markers: ChapterMarker[] = []

  let currentChapter: string | undefined
  for (const stop of record.timeline) {
    if (!stop.chapter || stop.chapter === currentChapter)
      continue
    currentChapter = stop.chapter
    const title = stop.kind === 'anchor' && stop.text?.trim() ? stop.text.trim() : stop.chapter
    markers.push({
      index: markers.length + 1,
      title,
      chapter: stop.chapter,
      startMs: clampMs(stop.elapsedMs),
      endMs: totalDurationMs,
    })
  }

  if (!markers.length && record.chapters.length) {
    record.chapters.forEach((chapter, index) => {
      markers.push({
        index: index + 1,
        title: chapter,
        chapter,
        startMs: index === 0 ? 0 : Math.floor((totalDurationMs * index) / record.chapters.length),
        endMs: totalDurationMs,
      })
    })
  }

  for (let i = 0; i < markers.length - 1; i++)
    markers[i].endMs = Math.max(markers[i].startMs + 1, markers[i + 1].startMs)
  return markers
}

export function extractEditMarkers(record: ExecutionRecord): EditMarker[] {
  const markers: EditMarker[] = []
  let currentChapter: string | undefined
  for (const stop of record.timeline) {
    if (stop.chapter && stop.chapter !== currentChapter) {
      currentChapter = stop.chapter
      markers.push({
        kind: 'chapter',
        timeMs: clampMs(stop.elapsedMs),
        label: stop.kind === 'anchor' && stop.text?.trim() ? stop.text.trim() : stop.chapter,
        note: `${stop.chapter}/${stop.node}`,
      })
    }
    if (stop.kind === 'scene' && stop.text?.trim()) {
      markers.push({
        kind: 'scene',
        timeMs: clampMs(stop.elapsedMs),
        label: stop.text.trim(),
        note: `${stop.chapter}/${stop.node}`,
      })
    }
    if (stop.status === 'waiting-choice') {
      markers.push({
        kind: 'choice',
        timeMs: clampMs(stop.elapsedMs),
        label: `Choice (${stop.chapter}/${stop.node})`,
      })
    }
  }
  return markers
}

export function generateSrt(record: ExecutionRecord, options: PostProductionOptions = {}): string {
  const cues = extractSubtitleCues(record, options)
  if (!cues.length)
    return ''
  return cues.map((cue) => {
    const body = cue.speaker ? `${cue.speaker}: ${cue.text}` : cue.text
    return `${cue.index}\n${formatSrtTime(cue.startMs)} --> ${formatSrtTime(cue.endMs)}\n${body}\n`
  }).join('\n')
}

export function generateAss(record: ExecutionRecord, options: PostProductionOptions = {}): string {
  const width = options.width ?? 1920
  const height = options.height ?? 1080
  const title = options.title ?? record.program?.id ?? 'ADV.JS Export'
  const cues = extractSubtitleCues(record, options)
  const speakerStyles = new Map<string, string>()

  const styleLines = [
    'Style: Default,Noto Sans CJK SC,42,&H00FFFFFF,&H000000FF,&H00101010,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,80,80,54,1',
    'Style: Narration,Noto Sans CJK SC,38,&H00E8E8E8,&H000000FF,&H00101010,&H80000000,0,-1,0,0,100,100,0,0,1,2,1,2,80,80,54,1',
  ]

  for (const cue of cues) {
    if (!cue.speaker || speakerStyles.has(cue.speaker))
      continue
    const styleName = `Speaker_${sanitizeAssStyleName(cue.speaker)}`
    const color = SPEAKER_ASS_COLORS[speakerStyles.size % SPEAKER_ASS_COLORS.length]
    speakerStyles.set(cue.speaker, styleName)
    styleLines.push(`Style: ${styleName},Noto Sans CJK SC,42,${color},&H000000FF,&H00101010,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,80,80,54,1`)
  }

  const events = cues.map((cue) => {
    const style = cue.speaker
      ? (speakerStyles.get(cue.speaker) ?? 'Default')
      : cue.kind === 'narration' ? 'Narration' : 'Default'
    const nameField = cue.speaker ? sanitizeAssStyleName(cue.speaker) : ''
    const text = cue.speaker
      ? `${escapeAssText(cue.speaker)}: ${escapeAssText(cue.text)}`
      : escapeAssText(cue.text)
    return `Dialogue: 0,${formatAssTime(cue.startMs)},${formatAssTime(cue.endMs)},${style},${nameField},0,0,0,,${text}`
  })

  return [
    '[Script Info]',
    `Title: ${title}`,
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...styleLines,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events,
    '',
  ].join('\n')
}

export function generateYoutubeChapters(record: ExecutionRecord, options: PostProductionOptions = {}): string {
  const markers = extractChapterMarkers(record, options)
  if (!markers.length)
    return ''
  const totalMs = resolveDurationMs(record, options.tailMs ?? 1500)
  const forceHours = totalMs >= 3_600_000
  return `${markers.map(marker => `${formatChapterTimestamp(marker.startMs, forceHours)} ${marker.title}`).join('\n')}\n`
}

export function generateFfmetadataChapters(record: ExecutionRecord, options: PostProductionOptions = {}): string {
  const markers = extractChapterMarkers(record, options)
  const lines = [';FFMETADATA1']
  for (const marker of markers) {
    lines.push(
      '[CHAPTER]',
      'TIMEBASE=1/1000',
      `START=${marker.startMs}`,
      `END=${marker.endMs}`,
      `title=${escapeFfmetadataValue(marker.title)}`,
    )
  }
  return `${lines.join('\n')}\n`
}

export function generateEdl(record: ExecutionRecord, options: PostProductionOptions = {}): string {
  const fps = Math.max(1, Math.round(options.fps ?? 30))
  const title = (options.title ?? record.program?.id ?? 'ADVJS_EXPORT').replace(/[\r\n]+/g, ' ').trim()
  const totalMs = resolveDurationMs(record, options.tailMs ?? 1500)
  const endTc = formatSmpteTimecode(totalMs, fps)
  const markers = extractEditMarkers(record)

  const lines = [
    `TITLE: ${title}`,
    'FCM: NON-DROP FRAME',
    '',
    `001  AX       V     C        00:00:00:00 ${endTc} 00:00:00:00 ${endTc}`,
    `* FROM CLIP NAME: ${title}`,
    '',
  ]

  markers.forEach((marker, idx) => {
    const num = String(idx + 2).padStart(3, '0')
    const tc = formatSmpteTimecode(marker.timeMs, fps)
    const endMarkerTc = formatSmpteTimecode(marker.timeMs + Math.ceil(1000 / fps), fps)
    const color = marker.kind === 'chapter'
      ? 'ResolveColorBlue'
      : marker.kind === 'choice' ? 'ResolveColorYellow' : 'ResolveColorGreen'
    const label = marker.label.replace(/[\r\n|]+/g, ' ').trim()
    lines.push(`${num}  AX       V     C        ${tc} ${endMarkerTc} ${tc} ${endMarkerTc}`)
    lines.push(`|C:${color} |M:${label} |D:1`)
  })

  return `${lines.join('\n')}\n`
}

export function generateFcpxml(record: ExecutionRecord, options: PostProductionOptions = {}): string {
  const fps = Math.max(1, Math.round(options.fps ?? 30))
  const width = options.width ?? 1920
  const height = options.height ?? 1080
  const title = options.title ?? record.program?.id ?? 'ADV.JS Export'
  const totalMs = resolveDurationMs(record, options.tailMs ?? 1500)
  const durationFrames = Math.max(1, Math.round((totalMs * fps) / 1000))
  const chapters = extractChapterMarkers(record, options)
  const editMarkers = extractEditMarkers(record).filter(marker => marker.kind !== 'chapter')

  const markerElements = [
    ...chapters.map((chapter) => {
      const startFrames = Math.round((chapter.startMs * fps) / 1000)
      return `              <chapter-marker start="${startFrames}/${fps}s" duration="1/${fps}s" value="${escapeXml(chapter.title)}" posterOffset="0s"/>`
    }),
    ...editMarkers.map((marker) => {
      const startFrames = Math.round((marker.timeMs * fps) / 1000)
      return `              <marker start="${startFrames}/${fps}s" duration="1/${fps}s" value="${escapeXml(marker.label)}"${marker.note ? ` note="${escapeXml(marker.note)}"` : ''}/>`
    }),
  ]

  const hasMedia = Boolean(options.mediaPath?.trim())
  const mediaSrc = hasMedia ? escapeXml(pathToFileURL(resolve(options.mediaPath!)).href) : ''
  const resources = [
    `    <format id="r1" name="FFVideoFormat${width}x${height}p${fps}" frameDuration="1/${fps}s" width="${width}" height="${height}"/>`,
    ...(hasMedia
      ? [
          `    <asset id="r2" name="${escapeXml(title)}" start="0s" duration="${durationFrames}/${fps}s" hasVideo="1" hasAudio="1" format="r1">`,
          `      <media-rep kind="original-media" src="${mediaSrc}"/>`,
          '    </asset>',
        ]
      : []),
  ]
  const spineClip = hasMedia
    ? [
        `            <asset-clip ref="r2" offset="0s" name="${escapeXml(title)}" start="0s" duration="${durationFrames}/${fps}s">`,
        ...markerElements,
        '            </asset-clip>',
      ]
    : [
        `            <gap name="${escapeXml(title)}" offset="0s" duration="${durationFrames}/${fps}s" start="0s">`,
        ...markerElements,
        '            </gap>',
      ]

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE fcpxml>',
    '<fcpxml version="1.10">',
    '  <resources>',
    ...resources,
    '  </resources>',
    '  <library>',
    `    <event name="${escapeXml(title)}">`,
    `      <project name="${escapeXml(title)}">`,
    `        <sequence format="r1" duration="${durationFrames}/${fps}s" tcStart="0s" tcFormat="NDF">`,
    '          <spine>',
    ...spineClip,
    '          </spine>',
    '        </sequence>',
    '      </project>',
    '    </event>',
    '  </library>',
    '</fcpxml>',
    '',
  ].join('\n')
}

export function parseBatchRoutes(input: unknown): BatchRouteEntry[] {
  if (!Array.isArray(input) || input.length === 0)
    throw new TypeError('Expected a non-empty JSON array of batch route entries')
  const seen = new Set<string>()
  const entries: BatchRouteEntry[] = []
  for (let i = 0; i < input.length; i++) {
    const raw = input[i]
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw new TypeError(`Invalid batch route entry ${i + 1}`)
    const entry = raw as Record<string, unknown>
    if (typeof entry.name !== 'string' || !SAFE_ROUTE_NAME_RE.test(entry.name))
      throw new TypeError(`Invalid batch route name at entry ${i + 1} (expected [a-zA-Z0-9._-]+)`)
    if (seen.has(entry.name))
      throw new TypeError(`Duplicate batch route name: ${entry.name}`)
    seen.add(entry.name)
    if (entry.start !== undefined && (typeof entry.start !== 'string' || !entry.start.trim()))
      throw new TypeError(`Invalid start selector for batch route "${entry.name}"`)
    if (entry.until !== undefined && (typeof entry.until !== 'string' || !entry.until.trim()))
      throw new TypeError(`Invalid until chapter for batch route "${entry.name}"`)
    if (entry.route !== undefined && !Array.isArray(entry.route))
      throw new TypeError(`Invalid route array for batch route "${entry.name}"`)
    entries.push({
      name: entry.name,
      ...(entry.route ? { route: entry.route as RouteStep[] } : {}),
      ...(entry.start ? { start: entry.start as string } : {}),
      ...(entry.until ? { until: entry.until as string } : {}),
    })
  }
  return entries
}

export interface RenderedSidecar {
  key: keyof PostProductionOutputs
  target: string
  content: string
}

export function renderPostProductionSidecars(
  record: ExecutionRecord,
  outputs: PostProductionOutputs,
  options: PostProductionOptions = {},
): RenderedSidecar[] {
  const excluded = new Set((options.excludePaths ?? []).map(p => resolve(p)))
  const seen = new Set<string>()
  const jobs: Array<[keyof PostProductionOutputs, string | undefined, () => string]> = [
    ['srt', outputs.srt, () => generateSrt(record, options)],
    ['ass', outputs.ass, () => generateAss(record, options)],
    ['chapters', outputs.chapters, () => (outputs.chapters?.endsWith('.ffmetadata') || outputs.chapters?.endsWith('.ffmeta'))
      ? generateFfmetadataChapters(record, options)
      : generateYoutubeChapters(record, options)],
    ['edl', outputs.edl, () => generateEdl(record, options)],
    ['fcpxml', outputs.fcpxml, () => generateFcpxml(record, options)],
  ]

  const rendered: RenderedSidecar[] = []
  for (const [key, target, render] of jobs) {
    if (!target)
      continue
    const full = resolve(target)
    if (excluded.has(full))
      throw new Error(`Sidecar output cannot overwrite reserved path: ${full}`)
    if (seen.has(full))
      throw new Error(`Duplicate sidecar output destination: ${full}`)
    seen.add(full)
    rendered.push({ key, target: full, content: render() })
  }
  return rendered
}

export async function writePostProductionSidecars(
  record: ExecutionRecord,
  outputs: PostProductionOutputs,
  options: PostProductionOptions = {},
): Promise<Record<string, string>> {
  const rendered = renderPostProductionSidecars(record, outputs, options)
  for (const item of rendered) {
    if (existsSync(item.target))
      throw new Error(`Sidecar output already exists: ${item.target}`)
  }

  const written: Record<string, string> = {}
  const created: Array<{ path: string, ino: bigint, dev: bigint }> = []
  try {
    for (const item of rendered) {
      await mkdir(dirname(item.target), { recursive: true })
      await writeFile(item.target, item.content, { encoding: 'utf8', flag: 'wx' })
      const info = await stat(item.target, { bigint: true })
      created.push({ path: item.target, ino: info.ino, dev: info.dev })
      written[item.key] = item.target
    }
    return written
  }
  catch (error) {
    for (const entry of created.reverse()) {
      try {
        const current = await stat(entry.path, { bigint: true })
        if (current.ino === entry.ino && current.dev === entry.dev)
          await unlink(entry.path)
      }
      catch {
        // Ignore rollback cleanup errors if already removed.
      }
    }
    throw error
  }
}
