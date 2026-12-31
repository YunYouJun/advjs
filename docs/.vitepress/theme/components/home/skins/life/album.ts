import type { ThemeConfig } from '@advjs/types'
import { computed } from 'vue'
import { useHomeSkin } from '../../../../composables/skin'

const sepia: ThemeConfig = {
  ui: {
    tokens: {
      '--adv-c-bg': '#f1dfbf',
      '--adv-c-bg-alt': '#fff4db',
      '--adv-c-primary': '#853f25',
      '--adv-c-text': '#46271e',
    },
  },
}

export function useAlbum() {
  const { vintage } = useHomeSkin()
  return { vintage, style: computed(() => vintage.value ? sepia.ui?.tokens : undefined) }
}
