// @vitest-environment jsdom

import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'
import MenuItem from '../../../packages/client/components/menu/settings/MenuItem.vue'
import SpeechSynthesis from '../../../packages/client/components/menu/speech/SpeechSynthesis.vue'
import { speak } from '../../../packages/client/utils/speech'
import AdvSelect from '../../../themes/theme-default/components/ui/AdvSelect.vue'

const storage = reactive({ speech: false, speechOptions: { lang: 'zh-CN', voiceURI: '' } })
vi.mock('../../../packages/client/stores', () => ({ useSettingsStore: () => ({ storage, speech: {} }) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: { value: 'zh-CN' } }) }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('loads speech options on enable, groups voices by language and accepts late device updates', async () => {
  const first = { name: 'Lin', lang: 'zh-CN', voiceURI: 'device-a' }
  const second = { name: 'Yun', lang: 'zh-CN', voiceURI: 'device-b' }
  const other = { name: 'Lin', lang: 'en-US', voiceURI: 'device-c' }
  const getVoices = vi.fn(() => [first, second, second, other])
  const synth = Object.assign(new EventTarget(), { getVoices, speak: vi.fn() })
  vi.stubGlobal('speechSynthesis', synth)
  vi.stubGlobal('SpeechSynthesisUtterance', class {})
  const wrapper = mount(SpeechSynthesis, {
    global: {
      components: { MenuItem, AdvSelect },
      stubs: { AdvCheckbox: true, AdvRadioGroup: true, AdvSlider: true },
    },
  })
  try {
    expect(wrapper.findAll('select')).toHaveLength(0)
    expect(getVoices).not.toHaveBeenCalled()
    storage.speech = true
    await nextTick()
    const [language, voice] = wrapper.findAll('select')
    expect(language.findAll('option').map(item => item.element.value)).toEqual(['zh-CN', 'en-US'])
    expect(voice.findAll('option').map(item => item.element.value)).toEqual(['', 'device-a', 'device-b'])
    await voice.setValue('device-b')
    expect(storage.speechOptions.voiceURI).toBe('device-b')
    speak('云乐坊', 'zh-CN', storage.speechOptions.voiceURI)
    expect(synth.speak).toHaveBeenCalledWith(expect.objectContaining({ voice: second, lang: 'zh-CN' }))
    getVoices.mockReturnValue([first, other])
    synth.dispatchEvent(new Event('voiceschanged'))
    await nextTick()
    expect(wrapper.findAll('select')).toHaveLength(1)
    await language.setValue('en-US')
    expect(storage.speechOptions.lang).toBe('en-US')
    expect(storage.speechOptions.voiceURI).toBeFalsy()
    storage.speech = false
    await nextTick()
    getVoices.mockClear()
    synth.dispatchEvent(new Event('voiceschanged'))
    expect(getVoices).not.toHaveBeenCalled()
  }
  finally {
    wrapper.unmount()
  }
})
