import { nextTick, shallowRef, watch } from 'vue'

export function usePanels(list: () => Promise<void>) {
  const Desk = shallowRef<typeof import('./TicketDesk.vue')['default']>()
  const Album = shallowRef<typeof import('./Album.vue')['default']>()
  const Settings = shallowRef<typeof import('./ReadingSettings.vue')['default']>()
  const opening = shallowRef(false)
  const failed = shallowRef(false)

  let trigger: HTMLElement | undefined
  watch([Desk, Album, Settings], (panels) => {
    if (!panels.some(Boolean)) {
      trigger?.focus()
      trigger = undefined
    }
  }, { flush: 'post' })

  async function openPanel(panel: 'desk' | 'album' | 'settings', event: MouseEvent) {
    if (opening.value)
      return
    trigger = event.currentTarget as HTMLElement
    failed.value = false
    opening.value = true
    try {
      if (panel === 'desk') {
        const [component] = await Promise.all([import('./TicketDesk.vue'), list()])
        Desk.value = component.default
      }
      else if (panel === 'album') {
        Album.value = (await import('./Album.vue')).default
      }
      else {
        Settings.value = (await import('./ReadingSettings.vue')).default
      }
    }
    catch {
      failed.value = true
    }
    finally {
      opening.value = false
      if (failed.value) {
        await nextTick()
        trigger?.focus()
        trigger = undefined
      }
    }
  }

  return { Album, Desk, Settings, openPanel, opening, failed }
}
