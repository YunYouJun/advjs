import type { InjectionKey, TemplateRef } from 'vue'
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useHomeCopy, useInView, useReducedMotion, useTimer } from './home'
import { useHomeSkin } from './skin'

export interface PlayOptions {
  tab?: 'stage' | 'flow' | 'json'
  xray?: boolean
}

export const playKey: InjectionKey<(options?: PlayOptions) => void> = Symbol('home-play')

export interface HeroChoice {
  label: string
  /** where the choice leads, shown under the label */
  sub: string
  link: string
  external: boolean
  onClick?: (event: MouseEvent) => void
}

const HEAD_SPEED = 64
const LINE_SPEED = 22
const AUTO_DELAY = 5200

/**
 * The opening scene every skin plays: the headline types out, then the pitch line by line,
 * with auto-advance, a backlog and the three ways in. Each skin only draws it.
 */
export function useHero({ stage, logButton, logClose }: {
  stage: TemplateRef<HTMLElement>
  logButton: TemplateRef<HTMLButtonElement>
  logClose: TemplateRef<HTMLButtonElement>
}) {
  const t = useHomeCopy()
  const { skin } = useHomeSkin()
  const play = inject(playKey)!
  const lines = computed(() => t.value.hero.lines)

  const choices = computed<HeroChoice[]>(() => [
    {
      label: t.value.hero.play,
      sub: t.value.skins[skin.value].name,
      link: '#play',
      external: false,
      onClick(event) {
        if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey)
          return
        event.preventDefault()
        play()
      },
    },
    { label: t.value.hero.guide, sub: `docs.advjs.org${t.value.guide}`, link: t.value.guide, external: false },
    { label: t.value.hero.editor, sub: 'editor.advjs.org', link: 'https://editor.advjs.org', external: true },
  ])

  const inView = useInView(stage)
  const reduced = useReducedMotion()
  const timer = useTimer()

  const index = ref(0)
  const advances = ref(0)
  const visited = ref<number[]>([0])
  const headInstant = ref(true)
  const lineInstant = ref(false)
  const lineDone = ref(false)
  const auto = ref(true)
  const logOpen = ref(false)

  const lineDelay = computed(() => 0)
  const backlog = computed(() => visited.value
    .map(i => lines.value[i])
    .filter((line): line is string => line !== undefined))

  function recordVisited(target: number) {
    if (!visited.value.includes(target))
      visited.value = [...visited.value, target]
  }

  function complete() {
    headInstant.value = true
    lineInstant.value = true
  }

  function advance() {
    if (!lineDone.value)
      return complete()
    index.value = (index.value + 1) % lines.value.length
    recordVisited(index.value)
    advances.value++
    lineInstant.value = false
    lineDone.value = false
  }

  function selectLine(target: number) {
    if (target < 0 || target >= lines.value.length)
      return
    auto.value = false
    if (target === index.value && lineDone.value)
      return
    index.value = target
    recordVisited(target)
    advances.value++
    lineInstant.value = false
    lineDone.value = false
  }

  watch([lineDone, auto, inView, logOpen], () => {
    timer.clear()
    if (lineDone.value && auto.value && inView.value && !logOpen.value)
      timer.start(advance, AUTO_DELAY)
  })

  watch(reduced, (value) => {
    if (value)
      auto.value = false
  }, { immediate: true })

  async function openLog() {
    logOpen.value = true
    await nextTick()
    logClose.value?.focus()
  }

  function closeLog() {
    logOpen.value = false
    logButton.value?.focus()
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && logOpen.value)
      closeLog()
  }

  onMounted(() => window.addEventListener('keydown', onKeydown))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

  return {
    t,
    lines,
    choices,
    stage,
    inView,
    index,
    advances,
    headInstant,
    lineInstant,
    lineDone,
    lineDelay,
    auto,
    logOpen,
    backlog,
    advance,
    selectLine,
    openLog,
    closeLog,
    HEAD_SPEED,
    LINE_SPEED,
  }
}

/**
 * The closing scene: one last line, typed when it first comes into view, and the ways onward.
 */
export function useFinale(root: TemplateRef<HTMLElement>) {
  const t = useHomeCopy()

  const choices = computed<(HeroChoice & { primary?: boolean })[]>(() => [
    { label: t.value.finale.start, sub: t.value.finale.quickStart, link: '/guide/quick-start', external: false, primary: true },
    { label: t.value.finale.github, sub: 'github.com/YunYouJun/advjs', link: 'https://github.com/YunYouJun/advjs', external: true },
    { label: t.value.finale.sponsor, sub: 'sponsors.yunyoujun.cn', link: 'https://sponsors.yunyoujun.cn', external: true },
  ])

  const inView = useInView(root, 0.5)
  const plays = ref(0)

  watch(inView, (visible) => {
    if (visible && plays.value === 0)
      plays.value++
  })

  return { t, choices, inView, plays }
}
