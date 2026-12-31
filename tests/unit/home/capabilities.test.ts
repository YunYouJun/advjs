import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { capabilities, SOURCE } from '../../../docs/.vitepress/theme/components/home/data/capabilities'
import { en, zh } from '../../../docs/.vitepress/theme/components/home/data/copy'
import { featureStatus } from '../../../docs/.vitepress/theme/data/feature-status'

const links = capabilities.flatMap(({ href, exampleHref }) => exampleHref ? [href, exampleHref] : [href])

function markdownFile(href: string) {
  const path = href.split(/[?#]/)[0]
  const file = path.endsWith('/') ? `${path}index.md` : `${path}.md`
  return resolve(import.meta.dirname, '../../../docs', `.${file}`)
}

describe('home capability index', () => {
  it('matches both translations and references known feature statuses', () => {
    const ids = capabilities.map(item => item.id).sort()
    for (const copy of [zh, en])
      expect(Object.keys(copy.capabilities.items).sort()).toEqual(ids)

    for (const { feature } of capabilities) {
      if (feature)
        expect(featureStatus).toHaveProperty(feature)
    }
  })

  it('explains line-based voice playback in the correct language', () => {
    const zhVoice = zh.capabilities.items.voice.note
    const enVoice = en.capabilities.items.voice.note
    expect(zhVoice).toContain('`lineId`')
    expect(zhVoice).toContain('小云')
    expect(enVoice).toContain('`lineId`')
    expect(enVoice).not.toMatch(/\p{Script=Han}/u)
  })

  it('avoids retired source and recording URLs', () => {
    for (const href of [SOURCE, ...links]) {
      expect(href).not.toContain('blob/dev/')
      expect(href).not.toContain('/guide/record/video')
    }
  })

  it('links to existing Markdown pages, including feature details and examples', () => {
    const details = Object.values(featureStatus).flatMap(entry => entry.docs ? [entry.docs] : [])
    for (const href of [...links, ...details]) {
      if (!href.startsWith('/'))
        continue
      expect(existsSync(markdownFile(href)), href).toBe(true)
    }
  })
})
