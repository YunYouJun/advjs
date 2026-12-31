import type { GameSettingsConfig } from '@advjs/types'
import { computed } from 'vue'
import { createGameSettings } from '../../packages/client/stores/settings/game'

const config: GameSettingsConfig = {
  sections: [{
    id: 'reading',
    title: { zh: '阅读设置', en: 'Reading settings' },
    items: [
      {
        key: 'language',
        type: 'select',
        default: 'zh-CN',
        label: { zh: '语言', en: 'Language' },
        options: [{ value: 'zh-CN', label: '简体中文' }, { value: 'en', label: 'English' }],
      },
      {
        key: 'size',
        type: 'select',
        default: 'normal',
        label: { zh: '正文字号', en: 'Text size' },
        options: [
          { value: 'normal', label: { zh: '标准', en: 'Standard' } },
          { value: 'large', label: { zh: '大字', en: 'Large' } },
        ],
      },
      { key: 'art', type: 'toggle', default: true, label: { zh: '载入插画', en: 'Load artwork' } },
    ],
  }],
}

export function useReadingSettings() {
  let storage: Storage | undefined
  try {
    storage = localStorage
  }
  catch { /* Reading in a sandbox still supports temporary changes. */ }
  const settings = createGameSettings(() => config, () => 'star-letter', storage)
  return {
    settings,
    language: computed(() => settings.values.language === 'en' ? 'en' : 'zh-CN'),
    illustrated: computed(() => settings.values.art === true),
  }
}
