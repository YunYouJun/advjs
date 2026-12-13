import { presetAdv } from '@advjs/unocss'

import {
  defineConfig,
  presetAttributify,
  presetIcons,
  presetTypography,
  presetWind4,
  transformerDirectives,
  transformerVariantGroup,
} from 'unocss'

const safelist = [...[
  'i-ri-file-text-line',
  'i-ri-video-chat-line',
  'i-ri-html5-line',
  'i-ri-markdown-line',
], ...'prose prose-sm m-auto text-left'.split(' ')]

export default defineConfig({
  presets: [
    presetWind4(),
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
      warn: true,
    }),
    presetTypography(),
    // advjs
    presetAdv(),
  ],
  transformers: [
    transformerDirectives(),
    transformerVariantGroup(),
  ],
  safelist,
})
