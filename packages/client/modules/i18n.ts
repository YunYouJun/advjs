import type { Locale } from 'vue-i18n'
import type { UserModule } from '../types'
import { createI18n } from 'vue-i18n'

// Import i18n resources
// https://vitejs.dev/guide/features.html#glob-import
//
// Don't need this? Try vitesse-lite: https://github.com/antfu/vitesse-lite
// const messages = Object.fromEntries(
//   Object.entries(import.meta.globEager('../../locales/*.y(a)?ml')).map(
//     ([key, value]) => {
//       const yaml = key.endsWith('.yaml')
//       return [key.slice(14, yaml ? -5 : -4), value.default]
//     },
//   ),
// )

// @ts-expect-error virtual
import messages from '/@advjs/locales'

const preferred = navigator.language.startsWith('zh') ? 'zh-CN' : navigator.language.startsWith('ja') ? 'ja' : 'en'
const locales = Object.keys(messages) as Locale[]
const i18n = createI18n({
  legacy: false,
  locale: locales.find(code => code === preferred) ?? 'en',
  fallbackLocale: 'en',
  messages,
})

export const $t = i18n.global.t
export type AdvTranslation = typeof $t

export const install: UserModule = ({ app }) => {
  app.use(i18n)
}
