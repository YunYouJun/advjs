import type { EnhanceAppContext } from 'vitepress'
import { inBrowser } from 'vitepress'
import Theme from 'vitepress/theme'

import { defineAsyncComponent, h } from 'vue'
import { mountCssVarsRootStyle } from '../../../packages/gui/client/styles/icons'
import AdvNotFound from './components/AdvNotFound.vue'
import FeatureStatus from './components/FeatureStatus.vue'

import 'uno.css'
import 'virtual:group-icons.css'

// custom
import './styles/vars.scss'

import './styles/index.scss'
import './styles/docs.scss'
import './styles/home.scss'
import './styles/skins.scss'
import './styles/skin-transitions.scss'
import '../../../packages/gui/client/styles/css-vars.scss'
import '../../../packages/gui/client/styles/checkbox.scss'
import '../../../packages/gui/client/styles/slider.scss'
import '../../../packages/gui/client/styles/layout.scss'

export default {
  ...Theme,
  enhanceApp(ctx: EnhanceAppContext) {
    Theme.enhanceApp?.(ctx)
    ctx.app.component('Mermaid', defineAsyncComponent(() => import('vitepress-plugin-mermaid/Mermaid.vue')))
    if (inBrowser)
      mountCssVarsRootStyle()

    // `<FeatureStatus id="…" />` in any Markdown page tags an unfinished feature.
    ctx.app.component('FeatureStatus', FeatureStatus)
  },
  Layout() {
    return h(Theme.Layout, null, { 'not-found': () => h(AdvNotFound) })
  },
}
