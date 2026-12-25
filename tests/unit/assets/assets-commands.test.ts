import { Buffer } from 'node:buffer'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import Ajv2020 from 'ajv/dist/2020'
import { afterEach, describe, expect, it } from 'vitest'
import {
  acceptAssetGenerationCandidate,
  compareAssetGenerationCandidates,
  ingestAssetGenerationCandidate,
  planBackgroundAssetGeneration,
  planCgAssetGeneration,
  planCharacterExpressionBatch,
  rejectAssetGenerationCandidate,
} from '../../../packages/advjs/node/commands/assets'

const roots: string[] = []

function makeVp8x(width: number, height: number) {
  const bytes = Buffer.alloc(30)
  bytes.write('RIFF', 0, 'ascii')
  bytes.writeUInt32LE(22, 4)
  bytes.write('WEBP', 8, 'ascii')
  bytes.write('VP8X', 12, 'ascii')
  bytes.writeUInt32LE(10, 16)
  bytes.writeUIntLE(width - 1, 24, 3)
  bytes.writeUIntLE(height - 1, 27, 3)
  return bytes
}

async function project() {
  const root = await mkdtemp(join(tmpdir(), 'advjs-assets-'))
  roots.push(root)
  await mkdir(join(root, 'adv/scenes'), { recursive: true })
  await writeFile(join(root, 'adv.config.json'), JSON.stringify({ id: 'asset-test', format: 'adv-md', root: './adv' }))
  await writeFile(join(root, 'adv/scenes/library.md'), [
    '---',
    'id: library',
    'name: Library',
    'imagePrompt: A quiet library at dusk, no people, 16:9',
    '---',
    '',
    'Keep this body.',
    '',
  ].join('\n'))
  return root
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('asset authoring commands', () => {
  it('plans, ingests, explicitly accepts, registers, and binds a background', async () => {
    const root = await project()
    const planned = await planBackgroundAssetGeneration({
      root,
      sceneId: 'library',
      taskId: 'library-task',
      now: '2026-08-13T08:00:00.000Z',
    })
    const candidatePath = `${planned.candidateDirectory}/candidate-1.webp`
    await writeFile(join(root, candidatePath), makeVp8x(1536, 864))
    const ingested = await ingestAssetGenerationCandidate({
      root,
      taskId: planned.task.id,
      candidatePath,
      executor: { id: 'codex-imagegen', model: 'imagegen-built-in' },
      now: '2026-08-13T08:01:00.000Z',
    })
    const accepted = await acceptAssetGenerationCandidate({
      root,
      taskId: planned.task.id,
      candidateId: ingested.candidate!.id,
      now: '2026-08-13T08:02:00.000Z',
    })

    const scene = await readFile(join(root, 'adv/scenes/library.md'), 'utf8')
    const manifest = JSON.parse(await readFile(join(root, 'adv/assets.json'), 'utf8'))
    const fragment = JSON.parse(await readFile(join(root, 'adv/assets/backgrounds.json'), 'utf8'))
    expect(accepted.task.status).toBe('registered')
    expect(scene).toContain('assetId: "background/library"')
    expect(scene).toContain('Keep this body.')
    expect(manifest.includes).toEqual(['assets/backgrounds.json'])
    expect(fragment.assets[0]).toMatchObject({
      id: 'background/library',
      path: expect.stringMatching(/^backgrounds\/library\.[a-f0-9]{12}\.webp$/u),
    })
    await expect(readFile(join(root, accepted.receipt.registration.receiptPath), 'utf8')).resolves.toContain('codex-imagegen')
    await expect(readFile(join(root, '.gitignore'), 'utf8')).resolves.toContain('.adv/generated/')
  })

  it('records rejection without creating formal assets or a manifest', async () => {
    const root = await project()
    const planned = await planBackgroundAssetGeneration({
      root,
      sceneId: 'library',
      taskId: 'rejected-task',
      now: '2026-08-13T08:00:00.000Z',
    })
    const candidatePath = `${planned.candidateDirectory}/bad.webp`
    await writeFile(join(root, candidatePath), makeVp8x(1024, 1024))
    const ingested = await ingestAssetGenerationCandidate({
      root,
      taskId: planned.task.id,
      candidatePath,
      executor: { id: 'codex-imagegen' },
      now: '2026-08-13T08:01:00.000Z',
    })
    const rejected = await rejectAssetGenerationCandidate({
      root,
      taskId: planned.task.id,
      candidateId: ingested.candidate!.id,
      reason: 'Composition does not leave room for dialogue UI',
      now: '2026-08-13T08:02:00.000Z',
    })

    expect(rejected.task.status).toBe('reviewed')
    await expect(readFile(join(root, 'adv/assets.json'))).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(readFile(join(root, 'adv/generations/rejected-task.json'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses to create generated files through an escaping symbolic link', async () => {
    const root = await project()
    const outside = await mkdtemp(join(tmpdir(), 'advjs-assets-outside-'))
    roots.push(outside)
    await symlink(outside, join(root, '.adv'), 'dir')

    await expect(planBackgroundAssetGeneration({
      root,
      sceneId: 'library',
      taskId: 'unsafe-task',
      now: '2026-08-13T08:00:00.000Z',
    })).rejects.toThrow('Project write parent escapes the project root')
    await expect(readdir(outside)).resolves.toEqual([])
  })

  it('plans, compares, and registers CG and character expression batches with consistency references', async () => {
    const root = await project()
    await mkdir(join(root, 'adv/characters'), { recursive: true })
    await mkdir(join(root, 'adv/refs'), { recursive: true })
    await writeFile(join(root, 'adv/characters/hero.character.md'), [
      '---',
      'id: hero',
      'name: Hero',
      'imagePrompt: anime protagonist portrait',
      '---',
      '',
    ].join('\n'))
    await writeFile(join(root, 'adv/refs/hero-ref.webp'), makeVp8x(1024, 1536))

    const cgPlanned = await planCgAssetGeneration({
      root,
      cgId: 'star-cg',
      prompt: 'dramatic starry sky reveal',
      taskId: 'cg-star-task',
      referenceImages: [{ path: 'adv/refs/hero-ref.webp', role: 'identity' }],
      now: '2026-08-13T08:00:00.000Z',
    })
    const cgCandidate = `${cgPlanned.candidateDirectory}/v1.webp`
    await writeFile(join(root, cgCandidate), makeVp8x(1536, 864))
    const cgIngested = await ingestAssetGenerationCandidate({
      root,
      taskId: cgPlanned.task.id,
      candidatePath: cgCandidate,
      executor: { id: 'codex-imagegen' },
      now: '2026-08-13T08:01:00.000Z',
    })
    const compared = await compareAssetGenerationCandidates({ root, taskId: cgPlanned.task.id, inline: true })
    expect(compared.comparison.candidateCount).toBe(1)
    expect(compared.comparison.candidates[0]?.matchesTargetSize).toBe(true)
    expect(compared.previews[0]?.base64.length).toBeGreaterThan(0)

    const cgAccepted = await acceptAssetGenerationCandidate({
      root,
      taskId: cgPlanned.task.id,
      candidateId: cgIngested.candidate!.id,
      now: '2026-08-13T08:02:00.000Z',
    })
    expect(cgAccepted.asset).toMatchObject({ id: 'cg/star-cg', kind: 'cg' })
    expect(cgAccepted.bindingNote).toContain('gallery')

    const batch = await planCharacterExpressionBatch({
      root,
      characterId: 'hero',
      expressions: ['happy', 'sad'],
      referenceImages: [{ path: 'adv/refs/hero-ref.webp', role: 'identity' }],
      batchId: 'hero-batch',
      now: '2026-08-13T08:03:00.000Z',
    })
    expect(batch.tasks).toHaveLength(2)
    const happyTask = batch.tasks[0]!
    const happyCand = `${happyTask.candidateDirectory}/happy.webp`
    await writeFile(join(root, happyCand), makeVp8x(1024, 1536))
    const happyIngested = await ingestAssetGenerationCandidate({
      root,
      taskId: happyTask.task.id,
      candidatePath: happyCand,
      executor: { id: 'codex-imagegen' },
      now: '2026-08-13T08:04:00.000Z',
    })
    const happyAccepted = await acceptAssetGenerationCandidate({
      root,
      taskId: happyTask.task.id,
      candidateId: happyIngested.candidate!.id,
      now: '2026-08-13T08:05:00.000Z',
    })
    expect(happyAccepted.asset).toMatchObject({
      id: 'character/hero/happy',
      kind: 'character',
      characterId: 'hero',
      expression: 'happy',
    })
    expect(happyAccepted.receipt.referenceImages?.[0]?.sha256).toMatch(/^[a-f0-9]{64}$/u)
    expect(happyAccepted.bindingNote).toContain('tachies')

    // Tampered candidate bytes must be rejected by inline compare previews.
    await writeFile(join(root, cgCandidate), makeVp8x(1536, 864))
    await writeFile(join(root, happyCand), makeVp8x(800, 600))
    await expect(compareAssetGenerationCandidates({ root, taskId: happyTask.task.id, inline: true })).rejects.toThrow('Candidate changed after ingestion')
  })

  it('serializes concurrent expression acceptances so no manifest entry is lost', async () => {
    const root = await project()
    await mkdir(join(root, 'adv/characters'), { recursive: true })
    await writeFile(join(root, 'adv/characters/hero.character.md'), [
      '---',
      'id: hero',
      'name: Hero',
      'imagePrompt: anime protagonist portrait',
      '---',
      '',
    ].join('\n'))
    const batch = await planCharacterExpressionBatch({
      root,
      characterId: 'hero',
      expressions: ['happy', 'sad'],
      batchId: 'concurrent-batch',
      now: '2026-08-13T08:00:00.000Z',
    })
    const [happyTask, sadTask] = batch.tasks
    await writeFile(join(root, `${happyTask.candidateDirectory}/happy.webp`), makeVp8x(1024, 1536))
    await writeFile(join(root, `${sadTask.candidateDirectory}/sad.webp`), makeVp8x(1024, 1536))
    const happyIng = await ingestAssetGenerationCandidate({
      root,
      taskId: happyTask.task.id,
      candidatePath: `${happyTask.candidateDirectory}/happy.webp`,
      executor: { id: 'codex-imagegen' },
      now: '2026-08-13T08:01:00.000Z',
    })
    const sadIng = await ingestAssetGenerationCandidate({
      root,
      taskId: sadTask.task.id,
      candidatePath: `${sadTask.candidateDirectory}/sad.webp`,
      executor: { id: 'codex-imagegen' },
      now: '2026-08-13T08:01:00.000Z',
    })

    await Promise.all([
      acceptAssetGenerationCandidate({ root, taskId: happyTask.task.id, candidateId: happyIng.candidate!.id, now: '2026-08-13T08:02:00.000Z' }),
      acceptAssetGenerationCandidate({ root, taskId: sadTask.task.id, candidateId: sadIng.candidate!.id, now: '2026-08-13T08:02:00.000Z' }),
    ])

    const manifest = JSON.parse(await readFile(join(root, 'adv/assets.json'), 'utf8')) as { includes: string[] }
    const fragmentPath = join(root, 'adv', manifest.includes[0]!)
    const fragment = JSON.parse(await readFile(fragmentPath, 'utf8')) as { assets: Array<{ id: string }> }
    expect(fragment.assets.map(item => item.id).sort()).toEqual(['character/hero/happy', 'character/hero/sad'])

    // Verify CLI JSON output exposes bindingNote and satisfies cli-output.schema.json.
    const execute = promisify(execFile)
    const cg = await planCgAssetGeneration({
      root,
      cgId: 'schema-cg',
      prompt: 'starry sky',
      taskId: 'cg-schema-task',
      now: '2026-08-13T08:03:00.000Z',
    })
    const candPath = `${cg.candidateDirectory}/v1.webp`
    await writeFile(join(root, candPath), makeVp8x(1536, 864))
    const candIng = await ingestAssetGenerationCandidate({
      root,
      taskId: cg.task.id,
      candidatePath: candPath,
      executor: { id: 'codex-imagegen' },
      now: '2026-08-13T08:04:00.000Z',
    })
    const { stdout } = await execute(process.execPath, [
      resolve('packages/advjs/bin/adv.mjs'),
      'assets',
      'accept',
      '--root',
      root,
      '--task',
      cg.task.id,
      '--candidate-id',
      candIng.candidate!.id,
      '--confirm',
      '--json',
    ])
    const envelope = JSON.parse(stdout) as { ok: boolean, data: { bindingNote?: string } }
    expect(envelope.ok).toBe(true)
    expect(envelope.data.bindingNote).toContain('gallery')
    const schema = JSON.parse(await readFile(resolve('tests/launch/contracts/cli-output.schema.json'), 'utf8'))
    const ajv = new Ajv2020({ strict: false })
    const validate = ajv.compile({ $ref: 'https://advjs.org/schemas/cli-output.v1.json#/$defs/assetsSuccess', ...schema })
    expect(validate(envelope), JSON.stringify(validate.errors)).toBe(true)
  })
})
