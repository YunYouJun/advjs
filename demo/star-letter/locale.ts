import type { InjectionKey, Ref } from 'vue'
import { computed, inject, provide, shallowRef, watch } from 'vue'

type Messages = Record<string, string>
interface TextPack {
  hash: string
  lines: Messages
}
interface Locale {
  locale: Readonly<Ref<string>>
  t: (source: string) => string
}
const key: InjectionKey<Locale> = Symbol('star-letter-locale')

export function useLocale() {
  return inject(key)!
}

// Only the view changes language. Runtime programs, choices and saves stay identical.
export function provideLocale(preference: Readonly<Ref<string>>, slug: Readonly<Ref<string>>, hash: Readonly<Ref<string>>) {
  const ui = shallowRef<Messages>()
  const lines = shallowRef<Messages>()
  const locale = computed(() => ui.value ? 'en' : 'zh-CN')
  const loading = shallowRef(false)
  const failed = shallowRef(false)
  const retry = shallowRef(0)

  watch([preference, slug, hash, retry], async ([language, station, revision], _, invalidate) => {
    lines.value = undefined
    failed.value = false
    loading.value = false
    if (language !== 'en') {
      ui.value = undefined
      return
    }
    let cancelled = false
    invalidate(() => {
      cancelled = true
    })
    loading.value = true
    try {
      const [messages, pack] = await Promise.all([
        import('./locales/en.json'),
        station ? import(`./locales/en/${station}.en.json`).then(m => m.default as TextPack) : undefined,
      ])
      if (cancelled)
        return
      ui.value = messages.default
      if (pack && pack.hash !== revision)
        throw new Error('Stale translation')
      lines.value = pack?.lines
    }
    catch {
      if (!cancelled)
        failed.value = true
    }
    finally {
      if (!cancelled)
        loading.value = false
    }
  }, { immediate: true })

  function t(source: string) {
    return ui.value?.[source] ?? source
  }
  provide(key, { locale, t })
  return {
    t,
    locale,
    loading,
    failed,
    retry: () => retry.value++,
    line: (address: string, original: string) => lines.value?.[address] ?? original,
  }
}
