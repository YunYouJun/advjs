import type { AdvRuntime, RuntimeProgram, RuntimeSnapshot } from '@advjs/runtime'
import type { Stop } from './journey'
import type { Post } from './postcards'
import type { Stamp } from './wallet'
import { createAdvRuntime, visibleRuntimeChoices } from '@advjs/runtime'
import { computed, onBeforeUnmount, shallowRef, triggerRef, watch } from 'vue'
import { createAlbum, prints } from './album'
import { backgrounds, conductor, createArtCache, reader } from './art'
import { chapter, letterVariables, names, plugins, remember, stops, transitions } from './journey'
import { canReadPost, finishPost, loadPost, postTitles, postVariables } from './postcards'
import { parseTicket, ticketFor, ticketPath } from './ticket'
import { useTickets } from './useTickets'

class ChapterLoadError extends Error {}
class TicketError extends Error {}

export function useJourney() {
  const tickets = useTickets()
  const game = shallowRef<AdvRuntime>()
  const hash = shallowRef('')
  const memories = shallowRef<boolean[]>([])
  const index = computed(() => memories.value.length)
  const stop = computed(() => stops[index.value])
  const state = computed(() => game.value?.state)
  const data = computed(() => game.value?.current?.data)
  const choices = computed(() => state.value?.status === 'waiting-choice' ? visibleRuntimeChoices(data.value, state.value) : [])
  const ended = computed(() => state.value?.status === 'ended')
  const complete = computed(() => ended.value && stop.value === 'letter')
  const post = shallowRef<Post>()
  const reading = computed(() => post.value?.reading !== undefined)
  const canOpenPost = computed(() => ended.value && canReadPost(stop.value, post.value))
  const postTitle = computed(() => postTitles[stop.value])
  const home = computed(() => post.value?.reading ?? state.value?.visited.includes('letter#home'))
  const ending = computed(() => home.value ? '欢迎回来' : '明日再会')
  function stationMemory() {
    return post.value?.reading ?? (complete.value ? !!home.value : remember(index.value, state.value!))
  }
  const bridge = computed(() => ended.value && !complete.value
    ? transitions[index.value][Number(stationMemory())]
    : '')
  const busy = shallowRef(false)
  const error = shallowRef('')
  const repeatedFailure = shallowRef(false)
  let failedStop: string | undefined
  const background = shallowRef('')
  const portrait = shallowRef('')
  const missing = shallowRef(false)
  const restart = shallowRef<{ label: string, confirm: () => Promise<boolean> }>()
  let art = createArtCache()
  const album = createAlbum()
  watch([index, ended, reading, home], () => {
    if (game.value)
      album.record(index.value, ended.value || reading.value, !!home.value)
  })

  async function preview(id: string) {
    const print = prints.find(item => item.id === id)
    if (!print || !album.unlocked.value.includes(id))
      return
    const { stale } = await art.enter([backgrounds[0], conductor, print.image])
    if (!stale)
      return art.get(print.image)
  }
  let disposed = false
  onBeforeUnmount(() => {
    disposed = true
    art.dispose()
  })

  const loadingArt = shallowRef(false)
  async function illustrate(cover = false, enabled = true) {
    if (!enabled) {
      background.value = portrait.value = ''
      loadingArt.value = missing.value = false
      art.dispose()
      art = createArtCache()
      return
    }
    const station = cover ? 0 : index.value
    const scene = backgrounds[station]
    const actor = station === 1 ? reader : [0, 6].includes(station) ? conductor : ''
    portrait.value = art.get(actor) ?? ''
    background.value = art.get(scene) ?? ''
    loadingArt.value = !background.value || (!!actor && !portrait.value)
    missing.value = false
    const { stale, failures } = await art.enter(actor ? [scene, actor] : [scene])
    if (stale)
      return
    loadingArt.value = false
    background.value = art.get(scene) ?? ''
    portrait.value = art.get(actor) ?? ''
    missing.value = failures.size > 0
  }

  async function run(action: () => Promise<boolean>) {
    if (busy.value)
      return false
    busy.value = true
    error.value = ''
    try {
      return await action()
    }
    catch (cause) {
      if (cause instanceof ChapterLoadError) {
        repeatedFailure.value = failedStop === cause.message
        failedStop = cause.message
        error.value = '车站暂时无法抵达。请检查网络后再次点击重试。'
      }
      else if (cause instanceof TicketError) {
        error.value = '无法读取当前进度，已保留原档。请确认游戏版本或导出车票。'
      }
      else {
        error.value = '剧情未能继续，请返回封面从上次存档重试。'
      }
      return false
    }
    finally {
      busy.value = false
    }
  }

  async function load(stop: Stop, postcard = false) {
    try {
      const data = postcard ? { program: await loadPost(stop), variables: {} } : await chapter(stop)
      failedStop = undefined
      repeatedFailure.value = false
      return data
    }
    catch (cause) {
      throw new ChapterLoadError(stop, { cause })
    }
  }

  function show(runtime: AdvRuntime, program: RuntimeProgram, path: boolean[], extras?: Post) {
    if (disposed)
      return false
    game.value = runtime
    memories.value = path
    post.value = extras
    hash.value = program.hash
    return true
  }

  function openPost() {
    return run(async () => {
      if (!canOpenPost.value)
        return false
      const extras = { reading: stationMemory(), replies: post.value?.replies ?? {} }
      const { program } = await load(stop.value, true)
      const runtime = createAdvRuntime({ program, initialVariables: postVariables(extras.reading, extras) })
      await runtime.start()
      if (runtime.state.error || disposed)
        throw new Error('Cannot open postcard')
      await tickets.save(ticketFor(memories.value, runtime.snapshot(), extras))
      return show(runtime, program, memories.value, extras)
    })
  }

  async function start(path: boolean[], expected?: Stamp, extras?: Post) {
    const id = stops[path.length]
    const { program, variables } = await load(id)
    const runtime = createAdvRuntime({ program, plugins, initialVariables: id === 'letter' ? letterVariables(path) : variables })
    await runtime.start()
    if (runtime.state.error || disposed)
      throw new Error('Cannot start station')
    if (!path.length)
      tickets.beginSlot(expected)
    await tickets.save(ticketFor(path, runtime.snapshot(), extras))
    return show(runtime, program, path, extras)
  }

  async function restore(program: RuntimeProgram, snapshot: RuntimeSnapshot, path: boolean[], expected: Stamp | undefined, fork: boolean, extras?: Post) {
    const runtime = createAdvRuntime({ program, plugins })
    runtime.restore(snapshot)
    if (runtime.state.error || disposed)
      throw new TicketError()
    if (fork) {
      if (!await tickets.save(ticketFor(path, snapshot, extras), { fork: true, expected }))
        return false
    }
    else if (expected) {
      tickets.accept(expected)
    }
    return show(runtime, program, path, extras)
  }

  function resume(source?: { id: string } | { raw: string }) {
    return run(async () => {
      try {
        const expected = source ? await tickets.head() : undefined
        const input: { raw: string, stamp?: Stamp } = source && 'raw' in source ? source : await tickets.read(source?.id)
        const base = source ? expected : input.stamp
        const ticket = parseTicket(input.raw)
        const path = ticketPath(ticket)
        const { program } = await load(ticket.stop, ticket.post?.reading !== undefined)
        const snapshot = ticket.snapshot
        if (snapshot.program.hash === program.hash)
          return await restore(program, snapshot, path, base, !!source || base?.id === 'legacy', ticket.post)
        if (ticket.post?.reading !== undefined)
          throw new TicketError('Unknown postcard revision')
        const { prepareUpgrade } = await import('./upgrades')
        const upgrade = await prepareUpgrade(ticket.stop, snapshot, program)
        if (upgrade.migrated)
          return await restore(program, upgrade.migrated, path, base, true, ticket.post)
        const point = upgrade.anchor
        const label = program.chapters[point.chapterId].nodes[point.nodeId].data?.text ?? point.nodeId
        restart.value = {
          label: `${names[path.length]} · ${label}`,
          confirm: async () => restore(program, await upgrade.confirm(), path, base, true, ticket.post),
        }
        return false
      }
      catch (cause) {
        if (cause instanceof ChapterLoadError)
          throw cause
        throw new TicketError('Incompatible ticket', { cause })
      }
    })
  }

  function confirmRestart() {
    return run(async () => {
      if (!restart.value)
        return false
      try {
        const ok = await restart.value.confirm()
        if (ok)
          restart.value = undefined
        return ok
      }
      catch (cause) {
        throw new TicketError('Restart failed', { cause })
      }
    })
  }

  function advance(choice?: string, dial?: number) {
    return run(async () => {
      const runtime = game.value!
      if (ended.value && !complete.value)
        return start([...memories.value, stationMemory()], undefined, finishPost(index.value, post.value, runtime.state.variables.reply))
      if (choice)
        await runtime.choose(choice)
      else if (dial !== undefined)
        await runtime.completeActivity(dial)
      else if (runtime.state.status === 'playing')
        await runtime.next()
      if (runtime.state.error || disposed)
        throw new Error('Invalid state')
      await tickets.save(ticketFor(memories.value, runtime.snapshot(), post.value))
      triggerRef(game)
      return true
    })
  }

  return {
    game,
    hash,
    index,
    stop,
    state,
    data,
    choices,
    ended,
    complete,
    ending,
    bridge,
    reading,
    postTitle,
    unlocked: album.unlocked,
    preview,
    canOpenPost,
    openPost,
    ...tickets,
    retrySave: () => run(tickets.retry),
    busy,
    error,
    repeatedFailure,
    background,
    portrait,
    missing,
    loadingArt,
    illustrate,
    resume,
    advance,
    restart,
    confirmRestart,
    begin: () => run(async () => start([], tickets.saved.value ? await tickets.head() : undefined)),
    keepBranch: () => run(tickets.activateBranch),
  }
}
