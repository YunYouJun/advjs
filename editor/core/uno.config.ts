import { presetAdv } from '@advjs/unocss'
import extractorMdc from '@unocss/extractor-mdc'
import { defineConfig, presetAttributify, presetIcons, presetTypography, presetWind4, transformerDirectives, transformerVariantGroup } from 'unocss'
import { safelist } from '../../packages/gui/unocss'
import { editorIconSafelist } from './app/extensions/icons'
import { STORY_NODE_META } from './app/utils/story-node-icons'

export default defineConfig({
  presets: [
    presetWind4(),
    presetAdv(),
    presetAttributify({
      ignoreAttributes: [
        'placeholder',
        'fill',
        'opacity',
        'stroke-opacity',
        'data-adv-color-scheme',
        'data-adv-ui',
        'data-adv-authoring',
        'data-adv-key-controls',
      ],
    }),
    presetIcons({
      scale: 1.2,
    }),
    presetTypography(),
  ],
  transformers: [
    transformerDirectives(),
    transformerVariantGroup(),
  ],
  extractors: [
    extractorMdc(),
  ],

  safelist: [
    ...safelist,
    ...editorIconSafelist,
    ...new Set(Object.values(STORY_NODE_META).map(meta => meta.icon)),
    'i-ri-play-line',
    'i-ri-edit-line',
  ],
})
