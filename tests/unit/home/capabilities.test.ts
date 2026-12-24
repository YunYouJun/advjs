import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { assert, describe, expect, it } from 'vitest'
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

  it.each([
    'bgm-download',
    'timeline-rewind',
    'checkpoint-history',
    'save-summaries',
    'story-map',
    'speaking-sprites',
    'localized-settings',
    'video-export',
  ])('marks the post-v0.1.6 feature %s as unreleased in its guide', (id) => {
    const entry = featureStatus[id]
    expect(entry.status).toBe('unreleased')
    assert.isDefined(entry.docs)
    expect(readFileSync(markdownFile(entry.docs), 'utf8'), entry.docs).toContain(`<FeatureStatus id="${id}" />`)
  })

  it('keeps the video-export badge on the recording guide too', () => {
    expect(readFileSync(markdownFile('/guide/record'), 'utf8')).toContain('<FeatureStatus id="video-export" />')
  })
})
