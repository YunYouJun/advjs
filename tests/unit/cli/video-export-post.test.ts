import type { ExecutionRecord } from '../../../packages/advjs/node/cli/video/route'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'pathe'
import { afterEach, describe, expect, it } from 'vitest'
import { validateTarget } from '../../../packages/advjs/node/cli/export'
import {
  extractChapterMarkers,
  extractSubtitleCues,
  generateAss,
  generateEdl,
  generateFcpxml,
  generateFfmetadataChapters,
  generateSrt,
  generateYoutubeChapters,
  parseBatchRoutes,
  writePostProductionSidecars,
} from '../../../packages/advjs/node/cli/video/post'

const tempDirs: string[] = []
afterEach(async () => {
  while (tempDirs.length)
    await rm(tempDirs.pop()!, { recursive: true, force: true })
})

function sampleRecord(durationMs = 12_500): ExecutionRecord {
  return {
    schemaVersion: 1,
    recordedAt: '2026-12-25T00:00:00.000Z',
    durationMs,
    program: { id: 'demo-ch1', hash: 'abc123' },
    chapters: ['ch1', 'ch2'],
    steps: 1,
    status: 'ended',
    endCursor: { chapterId: 'ch2', nodeId: 'end' },
    replayRoute: [{ chapter: 'ch1', choice: 'go-ch2' }],
    timeline: [
      { elapsedMs: 0, chapter: 'ch1', node: 'start', status: 'playing', kind: 'anchor', text: '第一章 · 晨曦' },
      { elapsedMs: 200, chapter: 'ch1', node: 's1', status: 'playing', kind: 'scene', text: '教室 · 早晨 · 内景' },
      { elapsedMs: 1500, chapter: 'ch1', node: 'd1', status: 'playing', kind: 'dialog', speaker: '小云', text: '早安！\n今天天气不错 {微笑}' },
      { elapsedMs: 4200, chapter: 'ch1', node: 'n1', status: 'playing', kind: 'narration', text: '窗外的风轻轻吹过。' },
      { elapsedMs: 6000, chapter: 'ch1', node: 'c1', status: 'waiting-choice', kind: 'choices' },
      { elapsedMs: 8000, chapter: 'ch2', node: 'start', status: 'playing', kind: 'anchor', text: '第二章 · 走廊 & 操场' },
      { elapsedMs: 8500, chapter: 'ch2', node: 'd2', status: 'playing', kind: 'dialog', speaker: '阿明', text: '走吧！' },
      { elapsedMs: 11000, chapter: 'ch2', node: 'end', status: 'ended', kind: 'end' },
    ],
    trace: [],
  }
}

describe('video export post-production sidecars', () => {
  it('extracts subtitle cues and formats valid SRT', () => {
    const rec = sampleRecord()
    const cues = extractSubtitleCues(rec)
    expect(cues).toHaveLength(4)
    expect(cues[0].text).toContain('教室')
    expect(cues[1].speaker).toBe('小云')
    expect(cues[1].endMs).toBeLessThanOrEqual(cues[2].startMs)

    const srt = generateSrt(rec)
    expect(srt).toContain('1\n00:00:00,200 --> 00:00:01,500\n教室 · 早晨 · 内景')
    expect(srt).toContain('小云: 早安！\n今天天气不错 {微笑}')
    expect(srt).toContain('阿明: 走吧！')
  })

  it('formats ASS with per-speaker styles and escaped control characters', () => {
    const ass = generateAss(sampleRecord(), { width: 1280, height: 720, title: 'Hamster' })
    expect(ass).toContain('PlayResX: 1280')
    expect(ass).toContain('PlayResY: 720')
    expect(ass).toContain('Style: Speaker_小云,')
    expect(ass).toContain('Style: Speaker_阿明,')
    expect(ass).toContain('Style: Narration,')
    expect(ass).toContain('小云: 早安！\\N今天天气不错 (微笑)')
  })

  it('formats YouTube/Bilibili and FFmpeg chapter metadata', () => {
    const shortRec = sampleRecord()
    const chapters = extractChapterMarkers(shortRec)
    expect(chapters).toHaveLength(2)
    expect(chapters[0].title).toBe('第一章 · 晨曦')
    expect(chapters[1].title).toBe('第二章 · 走廊 & 操场')

    const yt = generateYoutubeChapters(shortRec)
    expect(yt).toBe('00:00 第一章 · 晨曦\n00:08 第二章 · 走廊 & 操场\n')

    const longRec = sampleRecord(4_000_000)
    longRec.timeline[5].elapsedMs = 3_700_000
    expect(generateYoutubeChapters(longRec)).toContain('01:01:40 第二章')

    const ffmeta = generateFfmetadataChapters(shortRec)
    expect(ffmeta).toContain(';FFMETADATA1')
    expect(ffmeta).toContain('[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=8000')
  })

  it('formats CMX 3600 EDL with Resolve markers and valid FCPXML 1.10', () => {
    const rec = sampleRecord()
    const edl = generateEdl(rec, { fps: 30, title: 'Demo' })
    expect(edl).toContain('TITLE: Demo')
    expect(edl).toContain('FCM: NON-DROP FRAME')
    expect(edl).toContain('00:00:00:00')
    expect(edl).toContain('|C:ResolveColorBlue |M:第一章 · 晨曦 |D:1')
    expect(edl).toContain('|C:ResolveColorYellow |M:Choice (ch1/c1) |D:1')

    const xml = generateFcpxml(rec, { fps: 24, width: 1280, height: 720, title: 'Demo <1>' })
    expect(xml).toContain('<fcpxml version="1.10">')
    expect(xml).toContain('name="FFVideoFormat1280x720p24"')
    expect(xml).toContain('Demo &lt;1&gt;')
    expect(xml).toContain('走廊 &amp; 操场')
    expect(xml).toContain('<chapter-marker ')
    expect(xml).toContain('<marker ')
  })

  it('validates batch routes manifest and target extension guards', () => {
    const routes = parseBatchRoutes([
      { name: 'true-end', route: [{ chapter: 'ch1', choice: 'a' }] },
      { name: 'bad-end', until: 'ch2' },
    ])
    expect(routes).toHaveLength(2)
    expect(() => parseBatchRoutes([])).toThrow()
    expect(() => parseBatchRoutes([{ name: '../escape' }])).toThrow()
    expect(() => parseBatchRoutes([{ name: 'dup' }, { name: 'dup' }])).toThrow()

    expect(() => validateTarget('http://localhost:3333/', 'out.webm', 1280, 720, 60, 1000, undefined, { srt: 'bad.txt' })).toThrow(/\.srt/)
    expect(() => validateTarget('http://localhost:3333/', 'out.webm', 1280, 720, 60, 1000, undefined, { mode: 'frames', timeline: 'deterministic', srt: 'out.srt' })).toThrow(/deterministic/)
    expect(() => validateTarget('http://localhost:3333/', 'out.webm', 1280, 720, 60, 1000, undefined, { chapters: 'ch.ffmetadata' })).not.toThrow()
  })

  it('writes all requested sidecar files to disk', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'adv-post-'))
    tempDirs.push(dir)
    const written = await writePostProductionSidecars(sampleRecord(), {
      srt: join(dir, 'sub.srt'),
      ass: join(dir, 'sub.ass'),
      chapters: join(dir, 'chapters.ffmetadata'),
      edl: join(dir, 'markers.edl'),
      fcpxml: join(dir, 'project.fcpxml'),
    }, { fps: 30, width: 1280, height: 720 })

    expect(Object.keys(written).sort()).toEqual(['ass', 'chapters', 'edl', 'fcpxml', 'srt'])
    expect(await readFile(written.srt, 'utf8')).toContain('-->')
    expect(await readFile(written.chapters, 'utf8')).toContain(';FFMETADATA1')
    expect(await readFile(written.fcpxml, 'utf8')).toContain('<fcpxml version="1.10">')
  })
})
