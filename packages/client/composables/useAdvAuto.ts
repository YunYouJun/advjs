import type { SkipMode } from '../stores/settings/types'
import type { AdvContext } from '../types'
import { useStorage } from '@vueuse/core'
import { computed, getCurrentScope, onScopeDispose, shallowRef, watch } from 'vue'

/**
 * Auto-play and skip mode controller.
 *
 * - **Auto mode**: when the typewriter finishes (notifyPrintDone), wait `delay` ms and advance.
 * - **Skip mode**: advance every `skipInterval` ms regardless of typewriter; pauses on choices/end.
 *   With `skipMode: 'read'` it also stops at the first node `$adv.readLog` had not recorded as read.
 *
 * Both modes are mutually exclusive. Choices and end nodes always halt both.
 */
export function useAdvAuto($adv: AdvContext, options: { skipMode?: () => SkipMode } = {}) {
  const enabled = shallowRef(false)
  const skipEnabled = shallowRef(false)
  const paused = shallowRef(false)
  const delay = useStorage('advjs-auto-delay', 2000)
  const skipInterval = useStorage('advjs-skip-interval', 80)

  let timer: ReturnType<typeof setTimeout> | null = null
  const printDone = shallowRef(false)
  const voiced = shallowRef(false)
  // A short recording can end before the typewriter. Never restart the mouth on that line.
  const speaking = computed<boolean>(() => !paused.value && !skipEnabled.value
    && $adv.store.state.status === 'playing' && $adv.store.current?.kind === 'dialog'
    && ($adv.$audio.voicePlaying.value || (!voiced.value && !printDone.value)))
  let nextPage: (() => boolean) | undefined

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  function shouldHalt() {
    const node = $adv.store.current
    if (!node)
      return true
    const status = $adv.store.state?.status
    return node.kind === 'choices' || node.kind === 'end'
      || (status !== undefined && status !== 'playing')
  }

  /** Without a read log (e.g. before a program is installed) every line counts as read. */
  function stopsAtUnread() {
    return options.skipMode?.() !== 'all' && $adv.readLog?.currentWasRead.value === false
  }

  function scheduleAdvance() {
    clearTimer()
    if (shouldHalt()) {
      enabled.value = false
      skipEnabled.value = false
      return
    }
    if (skipEnabled.value && stopsAtUnread()) {
      skipEnabled.value = false
      return
    }
    if (paused.value)
      return
    if (skipEnabled.value) {
      timer = setTimeout(advance, skipInterval.value)
      return
    }
    if (!enabled.value || !printDone.value || $adv.$audio.voicePlaying.value)
      return
    timer = setTimeout(advance, delay.value)
  }

  async function advance() {
    timer = null
    if (paused.value || shouldHalt() || (!enabled.value && !skipEnabled.value))
      return
    if (skipEnabled.value && stopsAtUnread()) {
      skipEnabled.value = false
      return
    }
    try {
      if (!skipEnabled.value && nextPage?.()) {
        scheduleAdvance()
        return
      }
      await $adv.runtime.next()
    }
    catch (error) {
      stop()
      console.warn('[advjs] Automatic playback stopped', error)
    }
  }

  function stop() {
    enabled.value = false
    skipEnabled.value = false
    clearTimer()
  }

  /** Remember completion even when auto-play is enabled after the line finishes. */
  function notifyPrintDone(page?: () => boolean) {
    nextPage = page
    printDone.value = true
    scheduleAdvance()
  }

  watch(() => $adv.$audio.voicePlaying.value, (playing) => {
    if (playing)
      voiced.value = true
    scheduleAdvance()
  }, { flush: 'sync' })

  // Skip mode keeps the flow running even if a node has no typewriter
  // (scene transitions, narration without PrintWords, etc.).
  watch(() => $adv.store.current, () => {
    nextPage = undefined
    printDone.value = false
    voiced.value = false
    scheduleAdvance()
  }, { flush: 'sync' })

  watch([enabled, skipEnabled, paused], scheduleAdvance, { flush: 'sync' })
  watch(() => $adv.store.state?.status, scheduleAdvance, { flush: 'sync' })
  if (getCurrentScope())
    onScopeDispose(clearTimer)

  function toggle() {
    enabled.value = !enabled.value
    if (enabled.value)
      skipEnabled.value = false
  }

  function toggleSkip() {
    skipEnabled.value = !skipEnabled.value
    if (skipEnabled.value) {
      enabled.value = false
      $adv.$audio.stopVoice()
    }
  }

  return {
    enabled,
    skipEnabled,
    paused,
    stop,
    delay,
    skipInterval,
    toggle,
    toggleSkip,
    notifyPrintDone,
    speaking,
  }
}
