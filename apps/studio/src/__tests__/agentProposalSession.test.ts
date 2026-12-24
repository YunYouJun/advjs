import type { IFileSystem } from '../utils/fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { AgentProposalReviewService, computeAgentProjectRevision, computeCanonicalProjectRevision } from '@advjs/agent'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'
import { useAgentProposalSession } from '../composables/useAgentProposalSession'
import { useAgentProposalStore } from '../stores/useAgentProposalStore'
import { useManagedAgentStore } from '../stores/useManagedAgentStore'
import { useStudioStore } from '../stores/useStudioStore'
import { createTransactionalStudioAgentWorkspace } from '../utils/studioAgentProposalWorkspace'

function createInMemoryFs(initial: Record<string, string>): IFileSystem & { files: Map<string, string> } {
  const files = new Map(Object.entries(initial))
  const blobs = new Map<string, Blob>()
  return {
    files,
    async exists(path: string) { return files.has(path) || blobs.has(path) },
    async readFile(path: string) {
      if (!files.has(path))
        throw new Error(`Missing file: ${path}`)
      return files.get(path)!
    },
    async writeFile(path: string, content: string) { files.set(path, content) },
    async readBlob(path: string) { return blobs.get(path) ?? new Blob([files.get(path) ?? '']) },
    async writeBlob(path: string, blob: Blob) { blobs.set(path, blob) },
    async deleteFile(path: string) {
      files.delete(path)
      blobs.delete(path)
    },
    async listDir() { return [] },
    async collectAllFiles() {
      return Array.from(files.entries()).map(([path, content]) => ({ path, content }))
    },
    async flush() {},
  } as unknown as IFileSystem & { files: Map<string, string> }
}

async function loadStationFiles(): Promise<Record<string, string>> {
  const path = resolve(import.meta.dirname, '../../../../packages/agent/test/fixtures/creative-team/v2/project.json')
  const fixture = JSON.parse(await readFile(path, 'utf8')) as { files: Record<string, string> }
  return fixture.files
}

const zeroUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cachedInputTokens: 0,
  totalTokens: 0,
  providerCostMicroCny: 0,
  chargedMicroPoints: 0,
}

vi.mock('vue', async () => {
  const actual = await vi.importActual<typeof import('vue')>('vue')
  return {
    ...actual,
    onBeforeUnmount: vi.fn(),
  }
})

let activeFs: IFileSystem | undefined
vi.mock('../composables/useProjectContent', () => ({
  useProjectContent: () => ({
    whenReady: async () => {},
    getFs: () => activeFs,
    reload: async () => {},
  }),
}))

describe('studio agent proposal workspace & session safety (M3/M4)', () => {
  it('commits and undoes canonically reviewed proposals through commitStudioProjectFiles', async () => {
    const initial = await loadStationFiles()
    const stationPath = 'adv/chapters/station.adv.md'
    const revised = initial[stationPath].replace('一个还没回来的人。', '一个必须找到的人。')
    const externalEdit = initial[stationPath].replace('你在等谁？', '雨什么时候才会停？')
    const fs = createInMemoryFs(initial)

    const workspace = createTransactionalStudioAgentWorkspace(fs, 'rain-night-station-v2', {
      identity: { projectId: 'rain-night-station-v2', accountId: 'acc-1' },
    })
    const service = new AgentProposalReviewService(workspace)
    const canonicalRevision = await computeCanonicalProjectRevision(initial)

    const reviewed = await service.review({
      taskId: 'task-1',
      projectId: 'rain-night-station-v2',
      identity: { projectId: 'rain-night-station-v2', accountId: 'acc-1' },
      proposal: {
        summary: 'Refine dialogue',
        projectRevision: canonicalRevision,
        patches: [{ kind: 'raw-text', path: stationPath, content: revised }],
        diagnostics: [],
      },
      usage: zeroUsage,
    })

    const applied = await service.apply(reviewed)
    expect(fs.files.get(stationPath)).toBe(revised)

    // External edit after apply must block undo and preserve author changes.
    fs.files.set(stationPath, externalEdit)
    await expect(service.undo(applied)).rejects.toMatchObject({ code: 'undo_conflict' })
    expect(fs.files.get(stationPath)).toBe(externalEdit)

    // External edit after review must block apply and preserve author changes.
    fs.files.set(stationPath, initial[stationPath])
    const reviewed2 = await service.review({
      taskId: 'task-2',
      projectId: 'rain-night-station-v2',
      proposal: {
        summary: 'Refine dialogue again',
        projectRevision: await computeAgentProjectRevision(initial),
        patches: [{ kind: 'raw-text', path: stationPath, content: revised }],
        diagnostics: [],
      },
      usage: zeroUsage,
    })
    fs.files.set(stationPath, externalEdit)
    await expect(service.apply(reviewed2)).rejects.toMatchObject({ code: 'baseline_conflict' })
    expect(fs.files.get(stationPath)).toBe(externalEdit)
  })

  it('refuses to offer a proposal belonging to another project or unavailable projectId', async () => {
    setActivePinia(createPinia())
    const initial = await loadStationFiles()
    activeFs = createInMemoryFs(initial)

    const studioStore = useStudioStore()
    const managedStore = useManagedAgentStore()
    const proposalStore = useAgentProposalStore()
    const offerSpy = vi.spyOn(proposalStore, 'offer')

    const projectA = { projectId: 'project-a', source: 'local' }
    ;(studioStore as unknown as { currentProject: typeof projectA }).currentProject = reactive(projectA)

    managedStore.$patch({
      task: {
        taskId: 'task-from-b',
        streamText: '',
        connecting: false,
        recovering: false,
        usage: zeroUsage,
        proposal: {
          summary: 'From project B',
          projectRevision: await computeAgentProjectRevision(initial),
          patches: [{ kind: 'raw-text', path: 'adv/chapters/station.adv.md', content: initial['adv/chapters/station.adv.md'] }],
          diagnostics: [],
        },
        snapshot: {
          protocolVersion: 1,
          taskId: 'task-from-b',
          capability: 'generate-chapter-draft',
          status: 'completed',
          billingStatus: 'settled',
          projectId: 'project-b',
          projectRevision: await computeAgentProjectRevision(initial),
          streamText: '',
          streamRevision: 0,
          reservedMicroPoints: 0,
          points: { reservedMicroPoints: 0, chargedMicroPoints: 0 },
          createdAt: 0,
          updatedAt: 0,
        },
      },
    })

    useAgentProposalSession()
    await nextTick()
    await new Promise(resolvePromise => setTimeout(resolvePromise, 0))
    expect(offerSpy).not.toHaveBeenCalled()
  })
})
