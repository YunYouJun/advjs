import {
  addAdvAssetGenerationCandidate,
  advAssetGenerationCandidateDirectory,
  advAssetGenerationTaskPath,
  createAdvAssetGenerationTask,
  markAdvAssetGenerationRunning,
} from '@advjs/assets'
import { describe, expect, it } from 'vitest'
import {
  discoverAssetGenerationTasks,
  findExistingManifestAsset,
  planTaskAcceptanceWrite,
  planTaskRegistrationWrites,
  planTaskRejectionWrite,
} from '../../../editor/core/app/utils/asset-generation-review'

const SHA_A = 'a'.repeat(64)
const SHA_B = 'b'.repeat(64)

function sampleTask() {
  const created = createAdvAssetGenerationTask({
    id: 'task-bg-cafe',
    projectId: 'demo',
    kind: 'background',
    sceneId: 'cafe',
    assetId: 'bg-cafe',
    prompt: 'Quiet morning cafe interior',
    width: 1280,
    height: 720,
    createdAt: '2026-12-25T00:00:00.000Z',
  })
  const running = markAdvAssetGenerationRunning(created, '2026-12-25T00:00:01.000Z')
  const candidateDir = advAssetGenerationCandidateDirectory('task-bg-cafe')
  const withFirst = addAdvAssetGenerationCandidate(running, {
    id: 'cand-1',
    path: `${candidateDir}/cand-1.png`,
    sha256: SHA_A,
    bytes: 12345,
    mimeType: 'image/png',
    width: 1280,
    height: 720,
    executor: { id: 'mock', model: 'mock-v1' },
    createdAt: '2026-12-25T00:00:02.000Z',
  })
  return addAdvAssetGenerationCandidate(withFirst, {
    id: 'cand-2',
    path: `${candidateDir}/cand-2.png`,
    sha256: SHA_B,
    bytes: 23456,
    mimeType: 'image/png',
    width: 1280,
    height: 720,
    executor: { id: 'mock', model: 'mock-v1' },
    createdAt: '2026-12-25T00:00:03.000Z',
  })
}

describe('editor AI asset generation review', () => {
  it('discovers valid tasks and ignores unrelated JSON files', () => {
    const task = sampleTask()
    const taskPath = advAssetGenerationTaskPath(task.id)
    const files: Record<string, string> = {
      [taskPath]: `${JSON.stringify(task, null, 2)}\n`,
      'adv/tasks/not-a-task.json': '{"hello":"world"}',
      'adv/settings/game.json': '{"title":"Demo"}',
    }
    const discovered = discoverAssetGenerationTasks(files)
    expect(discovered).toHaveLength(1)
    expect(discovered[0].task.id).toBe('task-bg-cafe')
    expect(discovered[0].validationErrors).toEqual([])
  })

  it('plans rejection, acceptance, scene binding, and atomic manifest+task+receipt registration writes', () => {
    const task = sampleTask()
    const taskPath = advAssetGenerationTaskPath(task.id)
    const files: Record<string, string> = {
      'adv.config.json': '{"format":"adv-md","root":"./adv"}\n',
      'adv/assets.json': JSON.stringify({
        schemaVersion: 2,
        id: 'demo',
        defaultProfile: 'local',
        profiles: { local: { provider: 'project', root: 'adv/assets' } },
        assets: [],
      }, null, 2),
      'adv/scenes/cafe.md': '---\nid: cafe\n---\n',
      [taskPath]: `${JSON.stringify(task, null, 2)}\n`,
    }

    const rejectWrite = planTaskRejectionWrite(files, taskPath, task, 'cand-1', 'Too dark', '2026-12-25T00:01:00.000Z')
    expect(rejectWrite.expected).toBe(files[taskPath])
    const rejectedTask = JSON.parse(rejectWrite.content)
    expect(rejectedTask.candidates[0].status).toBe('rejected')
    expect(rejectedTask.candidates[0].rejectionReason).toBe('Too dark')
    files[taskPath] = rejectWrite.content

    const acceptWrite = planTaskAcceptanceWrite(files, taskPath, rejectedTask, 'cand-2', '2026-12-25T00:02:00.000Z')
    const acceptedTask = JSON.parse(acceptWrite.content)
    expect(acceptedTask.status).toBe('accepted')
    expect(acceptedTask.candidates[1].status).toBe('accepted')
    files[taskPath] = acceptWrite.content

    const relPath = `backgrounds/cafe.${SHA_B.slice(0, 12)}.png`
    const projPath = `adv/assets/${relPath}`

    // Rejects raw candidate path
    expect(() => planTaskRegistrationWrites({
      files,
      rootPath: 'adv/assets.json',
      catalogId: 'demo',
      taskPath,
      task: acceptedTask,
      assetRelativePath: acceptedTask.candidates[1].path,
      assetProjectPath: acceptedTask.candidates[1].path,
      now: '2026-12-25T00:03:00.000Z',
    })).toThrow(/profile root/i)

    const regWrites = planTaskRegistrationWrites({
      files,
      rootPath: 'adv/assets.json',
      catalogId: 'demo',
      taskPath,
      task: acceptedTask,
      assetRelativePath: relPath,
      assetProjectPath: projPath,
      scenePath: 'adv/scenes/cafe.md',
      now: '2026-12-25T00:03:00.000Z',
    })
    const manifestWrite = regWrites.find(w => w.path === 'adv/assets.json')
    const sceneWrite = regWrites.find(w => w.path === 'adv/scenes/cafe.md')
    const taskWrite = regWrites.find(w => w.path === taskPath)
    const receiptWrite = regWrites.find(w => w.path.endsWith('/task-bg-cafe.json'))
    expect(manifestWrite).toBeDefined()
    expect(sceneWrite?.content).toContain('assetId: "bg-cafe"')
    expect(taskWrite).toBeDefined()
    expect(receiptWrite).toBeDefined()
    expect(JSON.parse(manifestWrite!.content).assets).toHaveLength(1)
    expect(JSON.parse(manifestWrite!.content).assets[0].path).toBe(relPath)
    expect(JSON.parse(taskWrite!.content).status).toBe('registered')
    expect(JSON.parse(receiptWrite!.content).candidate.id).toBe('cand-2')

    // Collision guard refuses silent overwrite unless replaceExisting: true
    files['adv/assets.json'] = manifestWrite!.content
    expect(findExistingManifestAsset(files, 'adv/assets.json', 'bg-cafe')?.path).toBe(relPath)
    expect(() => planTaskRegistrationWrites({
      files,
      rootPath: 'adv/assets.json',
      catalogId: 'demo',
      taskPath,
      task: acceptedTask,
      assetRelativePath: `backgrounds/cafe.${SHA_A.slice(0, 12)}.png`,
      assetProjectPath: `adv/assets/backgrounds/cafe.${SHA_A.slice(0, 12)}.png`,
      now: '2026-12-25T00:04:00.000Z',
    })).toThrow(/already exists/i)
  })

  it('refuses candidate acceptance while a task is still running/reserved', () => {
    const task = markAdvAssetGenerationRunning(createAdvAssetGenerationTask({
      id: 'task-running',
      projectId: 'demo',
      kind: 'cg',
      cgId: 'intro',
      assetId: 'cg-intro',
      prompt: 'Opening CG',
      width: 1280,
      height: 720,
      createdAt: '2026-12-25T00:00:00.000Z',
      budget: { maxCandidates: 2, maxCostMicros: 1000, allowUnknownCost: false },
    }), '2026-12-25T00:00:01.000Z', { estimatedCostMicros: 500 })

    const taskPath = advAssetGenerationTaskPath(task.id)
    const files = { [taskPath]: JSON.stringify(task) }
    expect(() => planTaskAcceptanceWrite(files, taskPath, task, 'cand-1', '2026-12-25T00:01:00.000Z')).toThrow(/unresolved|active/i)
  })
})
