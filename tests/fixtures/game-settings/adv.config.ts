import type { AdvConfig } from '@advjs/types'

export default {
  id: 'harbor',
  format: 'adv-md',
  root: 'adv',
  settings: {
    sections: [{
      id: 'story',
      title: { 'en': 'Story', 'zh-CN': '剧情', 'ja': 'ストーリー' },
      items: [
        { key: 'hints', icon: 'hint', global: true, type: 'toggle', label: { en: 'Show hints', zh: '显示提示', ja: 'ヒントを表示' }, default: true },
        {
          key: 'difficulty',
          icon: 'difficulty',
          component: 'DifficultyPicker',
          visibleWhen: { key: 'hints', equals: false },
          label: { en: 'Difficulty', zh: '难度', ja: '難易度' },
          type: 'select',
          default: 'normal',
          options: [
            { value: 'normal', label: { en: 'Normal', zh: '普通', ja: '普通' } },
            { value: 'hard', label: { en: 'Hard', zh: '困难', ja: '難しい' } },
          ],
        },
        { key: 'shake', icon: 'shake', type: 'slider', label: { en: 'Camera shake', zh: '镜头震动', ja: '画面の揺れ' }, min: 0, max: 10, step: 1, default: 5 },
      ],
    }],
  },
} satisfies Partial<AdvConfig>
