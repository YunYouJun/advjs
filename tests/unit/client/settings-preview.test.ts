// @vitest-environment jsdom

import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import TextPlayPreview from '../../../packages/client/components/menu/settings/TextPlayPreview.vue'

const sample = ref('Sample text')
vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key === 'settings.example_text' ? sample.value : key }),
}))
vi.mock('../../../packages/client/stores', () => ({
  useSettingsStore: () => ({ storage: { text: { curFontSize: 'xl', curSpeed: 'normal', curDisplayMode: 'type' } } }),
}))

it('exposes one complete localized sample while the visual preview restarts', async () => {
  vi.useFakeTimers()
  const wrapper = mount(TextPlayPreview, {
    global: { stubs: { MenuItem: true, PrintWords: { name: 'PrintWords', props: ['words'], template: '<span>{{ words }}</span>' } } },
  })
  try {
    const preview = wrapper.get('.adv-settings-reading-sample')
    expect(preview.get('.sr-only').text()).toBe('Sample text')
    const animation = wrapper.getComponent({ name: 'PrintWords' })
    expect(preview.get('[aria-hidden="true"]').text()).toBe('Sample text')
    animation.vm.$emit('end')
    await vi.advanceTimersByTimeAsync(2000)
    expect(animation.props('words')).toBe('')
    expect(preview.get('.sr-only').text()).toBe('Sample text')
    sample.value = '示例文本'
    await nextTick()
    expect(preview.get('.sr-only').text()).toBe('示例文本')
  }
  finally {
    wrapper.unmount()
    vi.useRealTimers()
  }
})
