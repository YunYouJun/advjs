// @vitest-environment jsdom

import type { RuntimeNode, RuntimeProgram, RuntimeReadingState, RuntimeStatus } from '@advjs/types'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive, shallowRef } from 'vue'
import AdvNvlBox from '../../../packages/client/components/adv/AdvNvlBox.vue'
import PrintWords from '../../../packages/client/components/animation/PrintWords.vue'

const next = vi.fn()
const choose = vi.fn()
const notifyPrintDone = vi.fn()
const speak = vi.fn()
const settingsStorage = reactive({
  speech: false,
  speechOptions: { lang: 'zh-CN', voiceURI: '' },
  text: { curFontSize: '2xl', curDisplayMode: 'type', curSpeed: 'normal' },
})

const state = reactive<{
  status: RuntimeStatus
  cursor: { chapterId: string, nodeId: string }
  stage: { reading?: RuntimeReadingState }
}>({
  status: 'playing',
  cursor: { chapterId: 'ch1', nodeId: 'n2' },
  stage: {},
})

const program = shallowRef<RuntimeProgram>()
const current = shallowRef<RuntimeNode>()
const app = reactive<{ showGlossary: boolean, glossaryTerm?: unknown, showUi: boolean }>({
  showGlossary: false,
  showUi: true,
})

const adv = {
  store: {
    get state() { return state },
    get current() { return current.value },
    get program() { return program.value },
  },
  runtime: { next, choose },
  gameConfig: shallowRef({ characters: [{ id: 'guide', name: '小云' }] }),
  resources: { readingCueRef: shallowRef(undefined) },
  readLog: { revision: shallowRef(0), isChoiceTaken: (_addr: string, id: string) => id === 'taken' },
  $auto: { notifyPrintDone, enabled: shallowRef(false), skipEnabled: shallowRef(false) },
  $audio: { voiceHighlight: shallowRef(undefined) },
}

vi.mock('@advjs/client', () => ({
  speak: (...args: unknown[]) => speak(...args),
  useAdvContext: () => ({ $adv: adv }),
  useAppStore: () => app,
  useSettingsStore: () => ({ storage: settingsStorage }),
}))
vi.mock('../../../packages/client/composables/useAdvMotionPreference', () => ({
  useAdvMotionPreference: () => shallowRef('none'),
}))
vi.mock('../../../packages/client/composables/useGameControlsI18n', () => ({
  useGameControlsI18n: () => ({ t: (key: string) => key }),
}))

let wrapper: ReturnType<typeof mount> | undefined
beforeEach(() => {
  vi.clearAllMocks()
  program.value = {
    schemaVersion: 3,
    id: 'nvl-test',
    hash: 'h',
    entry: { chapterId: 'ch1', nodeId: 'n1' },
    requiredPlugins: {},
    chapters: {
      ch1: {
        id: 'ch1',
        entry: 'n1',
        order: ['n1', 'n2', 'c1'],
        nodes: {
          n1: { id: 'n1', kind: 'narration', data: { text: '历史段落' } },
          n2: { id: 'n2', kind: 'dialog', data: { character: 'guide', text: '当前对白', marks: [{ type: 'strong', start: 0, end: 2 }] } },
          c1: {
            id: 'c1',
            kind: 'choices',
            data: {
              options: [
                { id: 'taken', label: '已选选项' },
                { id: 'fresh', label: '新选项' },
              ],
            },
          },
        },
      },
    },
  }
  state.status = 'playing'
  state.cursor = { chapterId: 'ch1', nodeId: 'n2' }
  state.stage.reading = {
    mode: 'nvl',
    surface: 'letter',
    title: '窗边的来信',
    choiceStyle: 'inline',
    echoChoice: true,
    entries: [
      { kind: 'node', address: 'ch1#n1' },
      { kind: 'divider' },
      { kind: 'choice', address: 'ch1#c1', choiceId: 'taken' },
      { kind: 'node', address: 'ch1#n2' },
    ],
  }
  current.value = program.value.chapters.ch1.nodes.n2
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
})

function mountBox() {
  wrapper = mount(AdvNvlBox, { global: { components: { PrintWords } } })
  return wrapper
}

describe('advNvlBox', () => {
  it('renders surface, title, history/active distinction, divider and choice echo', () => {
    const box = mountBox()
    expect(box.attributes('data-surface')).toBe('letter')
    expect(box.find('.adv-nvl-title').text()).toBe('窗边的来信')
    expect(box.findAll('.adv-nvl-entry.is-history')).toHaveLength(1)
    expect(box.findAll('.adv-nvl-entry.is-active')).toHaveLength(1)
    expect(box.find('.adv-nvl-divider').exists()).toBe(true)
    expect(box.find('.adv-nvl-choice-echo').text()).toContain('已选选项')
    expect(box.find('.adv-nvl-speaker').text()).toBe('小云')
    expect(box.findAll('.adv-text-strong').map(el => el.text()).join('')).toBe('当前')
  })

  it('never marks tail entries active during waiting-choice or divider tails and renders inline choices without bubbling', async () => {
    state.status = 'waiting-choice'
    state.cursor = { chapterId: 'ch1', nodeId: 'c1' }
    current.value = program.value!.chapters.ch1.nodes.c1
    const box = mountBox()
    expect(box.findAll('.adv-nvl-entry.is-active')).toHaveLength(0)
    const buttons = box.findAll('.adv-nvl-choice-btn')
    expect(buttons).toHaveLength(2)
    expect(buttons[0].classes()).toContain('adv-option-read')
    await buttons[1].trigger('click')
    expect(choose).toHaveBeenCalledWith('fresh')
    expect(next).not.toHaveBeenCalled()

    // Overlay choiceStyle suppresses inline choices.
    state.stage.reading!.choiceStyle = 'overlay'
    await box.vm.$nextTick()
    expect(box.findAll('.adv-nvl-choice-btn')).toHaveLength(0)

    // Divider tail during playing stays inactive.
    state.status = 'playing'
    state.cursor = { chapterId: 'ch1', nodeId: 'n2' }
    current.value = program.value!.chapters.ch1.nodes.n2
    state.stage.reading!.entries.push({ kind: 'divider' })
    await box.vm.$nextTick()
    expect(box.findAll('.adv-nvl-entry.is-active')).toHaveLength(0)
  })

  it('speaks active NVL dialogue when speech synthesis is enabled and resets on same-size page transitions', async () => {
    settingsStorage.speech = true
    const box = mountBox()
    expect(speak).toHaveBeenCalledWith('当前对白', 'zh-CN', '')

    // Replace entries with a single-entry page of identical length and advance cursor.
    state.cursor = { chapterId: 'ch1', nodeId: 'n1' }
    current.value = program.value!.chapters.ch1.nodes.n1
    state.stage.reading = {
      ...state.stage.reading!,
      entries: [{ kind: 'node', address: 'ch1#n1' }],
    }
    await box.vm.$nextTick()
    expect(box.findAll('.adv-nvl-entry.is-active')).toHaveLength(1)
    expect(box.find('.adv-nvl-entry.is-active').text()).toContain('历史段落')
    settingsStorage.speech = false
  })
})
