import type { UserModule } from '../types'
import { createI18n } from 'vue-i18n'

const locales = import.meta.glob<Record<string, string>>('../../locales/*.{yml,yaml}', {
  import: 'default',
  eager: true,
})
const messages = Object.fromEntries(Object.entries(locales).map(([path, value]) => [
  path.split('/').pop()!.split('.')[0],
  value,
]))

export const install: UserModule = ({ app }) => {
  app.use(createI18n({
    legacy: false,
    locale: 'zh-CN',
    fallbackLocale: 'en',
    messages,
  }))
}
