import type { MusicGenerationStore, MusicGenerationStoreDocument } from '@advjs/audio'
import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, realpath, rename, rm, stat } from 'node:fs/promises'
import { canonicalAudioJson, emptyMusicGenerationStore, parseMusicGenerationStore, pruneMusicGenerationStore } from '@advjs/audio'
import { isAbsolute, relative, resolve } from 'pathe'
import { withProjectWriteLock } from '../project/write-lock'
import { defaultVoiceGenerationStoreDirectory } from './job-store'

export const MUSIC_GENERATION_STORE_MAX_BYTES = 16 * 1024 * 1024

function inside(root: string, path: string) {
  const coordinate = relative(root, path)
  return !isAbsolute(coordinate) && coordinate !== '..' && !coordinate.startsWith('../')
}

/** Durable local music job state lives outside the project Git/export tree. */
export async function createNodeMusicGenerationStore(options: { projectRoot: string, directory?: string }): Promise<MusicGenerationStore> {
  const projectRoot = await realpath(resolve(options.projectRoot))
  const directory = resolve(options.directory ?? defaultVoiceGenerationStoreDirectory())
  if (inside(projectRoot, directory))
    throw new Error('MUSIC_JOB_STORE_PROJECT_PATH: Music job state must remain outside the project')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const root = await realpath(directory)
  if (inside(projectRoot, root))
    throw new Error('MUSIC_JOB_STORE_PROJECT_PATH: Music job state cannot resolve into the project')
  const path = resolve(root, 'music-jobs.json')

  async function read(): Promise<MusicGenerationStoreDocument> {
    try {
      const target = await realpath(path)
      const info = await stat(target)
      if (!inside(root, target) || !info.isFile() || info.size > MUSIC_GENERATION_STORE_MAX_BYTES)
        throw new Error('MUSIC_JOB_STORE_INVALID: Invalid or oversized music job store')
      return parseMusicGenerationStore(JSON.parse(await readFile(target, 'utf8')))
    }
    catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')
        return emptyMusicGenerationStore()
      throw error
    }
  }

  return {
    read,
    async mutate<T>(mutation: (document: MusicGenerationStoreDocument) => T) {
      return await withProjectWriteLock(root, async () => {
        const state = await read()
        const jobIds = new Set(Object.keys(state.jobs))
        const result = mutation(state)
        let checked = parseMusicGenerationStore(state)
        if (Object.keys(checked.jobs).some(id => !jobIds.has(id)))
          checked = pruneMusicGenerationStore(checked, Date.now())
        const content = canonicalAudioJson(checked)
        if (new TextEncoder().encode(content).byteLength > MUSIC_GENERATION_STORE_MAX_BYTES)
          throw new Error('MUSIC_JOB_STORE_CAPACITY: Music job store capacity exceeded')
        const temp = resolve(root, `.music-jobs.${randomUUID()}.tmp`)
        const handle = await open(temp, 'wx', 0o600)
        try {
          await handle.writeFile(content, 'utf8')
          await handle.sync()
        }
        finally {
          await handle.close()
        }
        try {
          await rename(temp, path)
        }
        catch (error) {
          await rm(temp, { force: true }).catch(() => {})
          throw error
        }
        return result
      })
    },
  }
}
