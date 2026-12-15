import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const studioSourceRoot = resolve(import.meta.dirname, '..')

function readStudioFile(path: string): string {
  return readFileSync(resolve(studioSourceRoot, path), 'utf8')
}

describe('studio privacy policy', () => {
  it('publishes a same-origin public privacy route', () => {
    const router = readStudioFile('router/index.ts')
    const settings = readStudioFile('views/settings/SettingsPrivacyPage.vue')

    expect(router).toContain('path: \'/privacy\'')
    expect(router).toContain('import(\'@/views/PrivacyPolicyPage.vue\')')
    expect(settings).toContain('href="/privacy"')
    expect(settings).not.toContain('href="https://advjs.org/privacy"')
  })

  it('discloses the product data flows and user controls', () => {
    const policy = readStudioFile('views/PrivacyPolicyPage.vue')

    for (const disclosure of [
      '云乐坊账号',
      '云同步与发布',
      '托管 AI',
      '当前版本已停止收集与上报',
      '清除旧版统计队列',
      '你的权利与选择',
      '个人信息处理者',
    ]) {
      expect(policy).toContain(disclosure)
    }
  })

  it('renders inside the Studio scroll container', () => {
    const policy = readStudioFile('views/PrivacyPolicyPage.vue')

    expect(policy).toContain('import SContent from \'../components/ui/SContent.vue\'')
    expect(policy).toContain('import SPage from \'../components/ui/SPage.vue\'')
    expect(policy).toContain('<SPage>')
    expect(policy).toContain('<SContent :fullscreen="true">')
  })
})
