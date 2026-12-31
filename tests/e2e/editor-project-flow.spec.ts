import type { Locator, Page, TestInfo } from '@playwright/test'
import type { EditorBridge } from 'advjs/node'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { expect, test } from '@playwright/test'
import { createEditorBridge } from 'advjs/node'

const repositoryRoot = resolve(import.meta.dirname, '../..')
const startPath = 'adv/chapters/start.adv.md'
const resultPath = 'adv/chapters/result.adv.md'
const startContent = [
  '## 岔路 {#start}',
  '',
  '@小雨',
  '原稿：信中的地址通向两条路。',
  '',
  '- [去图书馆](result#arrival)',
  '- [留在房间](#stay)',
  '',
  '## 留下 {#stay}',
  '',
  '@小雨',
  '我在房间等待回信。',
  '',
  '```yaml',
  'type: end',
  '```',
  '',
].join('\n')
const resultContent = [
  '## 抵达图书馆 {#arrival}',
  '',
  '@小雨',
  '图书馆里有一封新的信。',
  '',
  '```yaml',
  'type: end',
  '```',
  '',
].join('\n')

let bridge: EditorBridge | undefined
let editorUrl = ''
let temporaryRoot = ''
let projectRoot = ''

test.beforeEach(async ({ page }) => {
  temporaryRoot = await mkdtemp(join(tmpdir(), 'advjs-project-flow-'))
  projectRoot = join(temporaryRoot, 'project')
  await cp(join(repositoryRoot, 'tests/launch/fixtures/golden-project'), projectRoot, { recursive: true })
  await rm(join(projectRoot, 'adv/chapters/chapter_01.adv.md'))
  await mkdir(join(projectRoot, 'adv/assets'), { recursive: true })
  await writeFile(join(projectRoot, 'adv/assets/room.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#496b87"/></svg>')
  await writeFile(join(projectRoot, 'adv/assets.json'), JSON.stringify({ schemaVersion: 2, id: 'project-flow', defaultProfile: 'local', profiles: { local: { provider: 'project', root: 'adv/assets' } }, assets: [{ id: 'room', kind: 'background', type: 'image', path: 'room.svg' }] }))
  await writeFile(join(projectRoot, 'game.config.json'), JSON.stringify({ id: 'project-flow', title: '分支图验收项目', entryChapterId: 'start', chapters: [{ id: 'start', title: '开端', sources: ['chapters/start.adv.md'] }, { id: 'result', title: '回信', sources: ['chapters/result.adv.md'] }] }))
  await writeFile(join(projectRoot, startPath), startContent)
  await writeFile(join(projectRoot, resultPath), resultContent)
  const publicRoot = process.env.ADVJS_EDITOR_OUTPUT_DIR ? join(process.env.ADVJS_EDITOR_OUTPUT_DIR, 'public') : join(repositoryRoot, 'editor/core/dist')
  bridge = await createEditorBridge({ host: '127.0.0.1', port: 0, projectRoot, publicRoot })
  editorUrl = (await bridge.start()).url
  await page.addInitScript(() => {
    if (!localStorage.getItem('advjs:editor:locale'))
      localStorage.setItem('advjs:editor:locale', 'zh-CN')
    localStorage.setItem('advjs:editor:onboarded', 'true')
    if (!localStorage.getItem('nuxt-color-mode'))
      localStorage.setItem('nuxt-color-mode', 'dark')
  })
  await page.setViewportSize({ width: 1440, height: 900 })
})

test.afterEach(async () => {
  await bridge?.stop()
  bridge = undefined
  if (temporaryRoot)
    await rm(temporaryRoot, { recursive: true, force: true })
})

async function editorState(page: Page) {
  return page.evaluate(() => {
    const root = document.getElementById('__nuxt') as HTMLElement & {
      __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, unknown> } } } }
    }
    const stores = root.__vue_app__.config.globalProperties.$pinia._s
    const file = stores.get('file') as { openedFilePath: string, isDirty: boolean }
    const monaco = stores.get('@advjs/editor:monaco') as { fileContent: string, positions: Record<string, { lineNumber: number, column: number }> }
    const project = stores.get('@advjs/editor:project') as { chapters: { id: string }[], diagnostics: { code: string, severity: string }[] }
    const flow = stores.get('flow') as { graph?: { nodes: { id: string, chapterId?: string }[], edges: { id: string, source: string, target: string, label?: string }[] } }
    return {
      path: file.openedFilePath,
      dirty: file.isDirty,
      draft: monaco.fileContent,
      position: monaco.positions[file.openedFilePath],
      chapters: project.chapters.map(chapter => chapter.id),
      diagnostics: project.diagnostics.map(item => ({ code: item.code, severity: item.severity })),
      nodes: flow?.graph?.nodes.map(node => ({ id: node.id, chapterId: node.chapterId })) ?? [],
      edges: flow?.graph?.edges.map(edge => ({ id: edge.id, source: edge.source, target: edge.target, label: edge.label })) ?? [],
    }
  })
}

async function openEditor(page: Page) {
  await page.goto(editorUrl)
  await expect(page).toHaveTitle(/ADV.JS/)
  await expect(page.locator('.advjs-editor-layout')).toBeVisible()
  await expect.poll(async () => (await editorState(page)).chapters).toEqual(['start', 'result'])
  return page.locator('[data-editor-region="main"]')
}

async function openFlow(page: Page) {
  const main = await openEditor(page)
  await main.getByRole('tab', { name: '流程图', exact: true }).click()
  const flow = main.locator('.advjs-flow-editor')
  await expect(flow.locator('[data-flow-node-id]').first()).toBeVisible()
  await flow.getByRole('button', { name: '全部剧情详情', exact: true }).click()
  return { main, flow }
}

async function expectSource(page: Page, path: string, line: number) {
  const main = page.locator('[data-editor-region="main"]')
  await expect(main.getByRole('tab', { name: '文件', exact: true })).toHaveAttribute('data-state', 'active')
  await expect(main.locator('.file-source .monaco-editor')).toBeVisible()
  await expect(main.getByRole('button', { name: '源码', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await editorState(page)).path).toBe(path)
  await expect.poll(async () => (await editorState(page)).position?.lineNumber).toBe(line)
  await expect(main.locator('.file-source').getByRole('textbox', { name: 'Editor content', exact: true })).toBeFocused()
}

async function screenshot(page: Page, info: TestInfo, name: string, flowOnly = false) {
  const directory = process.env.ADVJS_LAYOUT_SCREENSHOTS || join(tmpdir(), 'advjs-project-flow-artifacts')
  await mkdir(directory, { recursive: true })
  const target = flowOnly ? page.locator('.advjs-flow-editor') : page
  await target.screenshot({ path: join(directory, `${name}-${info.project.name}.png`), animations: 'disabled' })
}

async function expectSeparatedNodes(flow: Locator) {
  await expect.poll(() => flow.locator('[data-flow-node-id]').evaluateAll((elements) => {
    const nodes = elements.map(element => ({ id: element.getAttribute('data-flow-node-id'), bounds: element.getBoundingClientRect() }))
    const overlaps: string[] = []
    for (let index = 0; index < nodes.length; index++) {
      const node = nodes[index]!
      for (const other of nodes.slice(index + 1)) {
        const horizontal = Math.min(node.bounds.right, other.bounds.right) - Math.max(node.bounds.left, other.bounds.left)
        const vertical = Math.min(node.bounds.bottom, other.bounds.bottom) - Math.max(node.bounds.top, other.bounds.top)
        if (horizontal > 1 && vertical > 1)
          overlaps.push(`${node.id} / ${other.id}`)
      }
    }
    return overlaps
  })).toEqual([])
}

async function expectFittedNodes(flow: Locator) {
  await expect.poll(() => flow.evaluate((element) => {
    const canvas = element.querySelector('.flow-canvas')!.getBoundingClientRect()
    return Array.from(element.querySelectorAll('[data-flow-node-id]')).every((node) => {
      const bounds = node.getBoundingClientRect()
      return bounds.left >= canvas.left - 1 && bounds.right <= canvas.right + 1
        && bounds.top >= canvas.top - 1 && bounds.bottom <= canvas.bottom + 1
    })
  })).toBe(true)
}

async function expectRenderedNodeIcons(flow: Locator) {
  const nodes = flow.locator('[data-flow-node-id]')
  await expect(flow.locator('[data-flow-icon]')).toHaveCount(await nodes.count())
  expect(await flow.locator('[data-flow-icon]').evaluateAll(elements => elements.map((element) => {
    const style = getComputedStyle(element)
    return style.maskImage !== 'none' && Number.parseFloat(style.width) > 0 && Number.parseFloat(style.height) > 0
  }))).not.toContain(false)
}

test('projects the actual chapters, choices, cross-chapter targets and source lines with keyboard navigation', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error')
      errors.push(message.text())
  })
  const { main, flow } = await openFlow(page)
  await expect(flow.locator('[data-flow-kind="chapter"]')).toHaveCount(2)
  await expect(flow.locator('[data-flow-kind="choice"]')).toHaveCount(2)
  await expect(flow.locator('[data-flow-summary]')).toContainText('静态可达')
  await expect(flow.locator('[data-flow-summary]')).not.toContainText('覆盖率')
  await expect(flow.locator('[data-flow-source="adv/chapters/start.adv.md"]').first()).toBeVisible()
  const state = await editorState(page)
  const nodeIds = state.nodes.map(node => node.id)
  expect(state.edges.length).toBeGreaterThan(0)
  expect(state.edges.every(edge => nodeIds.includes(edge.source) && nodeIds.includes(edge.target))).toBe(true)
  expect(state.edges.some(edge => state.nodes.find(node => node.id === edge.source)?.chapterId === 'start' && state.nodes.find(node => node.id === edge.target)?.chapterId === 'result')).toBe(true)
  expect(state.diagnostics.filter(item => item.severity === 'error')).toEqual([])
  const automatic = flow.getByRole('button', { name: '自动排版', exact: true })
  const horizontal = flow.getByRole('button', { name: '水平布局', exact: true })
  const vertical = flow.getByRole('button', { name: '垂直布局', exact: true })
  await automatic.click()
  await expect(horizontal).toHaveAttribute('aria-pressed', 'true')
  await expect(vertical).toHaveAttribute('aria-pressed', 'false')
  await expectSeparatedNodes(flow)
  await expectFittedNodes(flow)
  await expectRenderedNodeIcons(flow)
  const typeIcons = await flow.locator('[data-flow-node-id]').evaluateAll(elements => Object.fromEntries(elements.map(element => [
    element.getAttribute('data-flow-kind') === 'story' ? element.getAttribute('data-flow-runtime-kind') : element.getAttribute('data-flow-kind'),
    element.querySelector('[data-flow-icon]')?.getAttribute('data-flow-icon'),
  ])))
  expect(new Set(['chapter', 'anchor', 'dialog', 'choices', 'choice', 'end'].map(kind => typeIcons[kind])).size).toBe(6)
  await vertical.click()
  await expect(vertical).toHaveAttribute('aria-pressed', 'true')
  await expect(horizontal).toHaveAttribute('aria-pressed', 'false')
  await expectSeparatedNodes(flow)
  await expectFittedNodes(flow)
  await automatic.click()
  await expect(vertical).toHaveAttribute('aria-pressed', 'true')
  await expectFittedNodes(flow)
  await screenshot(page, info, 'project-flow-desktop-vertical-dark')
  await horizontal.click()
  await expect(horizontal).toHaveAttribute('aria-pressed', 'true')
  await expect(vertical).toHaveAttribute('aria-pressed', 'false')
  await expectSeparatedNodes(flow)
  await expectFittedNodes(flow)
  await screenshot(page, info, 'project-flow-desktop-dark')

  const choice = flow.locator('[data-flow-kind="choice"]').filter({ hasText: '去图书馆' }).getByRole('button', { name: /^定位源码：/ })
  await choice.focus()
  await choice.press('Enter')
  await expectSource(page, startPath, 6)
  await main.getByRole('tab', { name: '流程图', exact: true }).click()
  const arrival = flow.locator('[data-flow-kind="story"]').filter({ hasText: '抵达图书馆' }).getByRole('button', { name: /^定位源码：/ })
  await arrival.click()
  await expectSource(page, resultPath, 1)
  await screenshot(page, info, 'project-flow-source-location')
  await main.getByRole('tab', { name: '流程图', exact: true }).click()
  await flow.getByRole('combobox', { name: '流程图章节', exact: true }).click()
  await page.getByRole('option', { name: '回信', exact: true }).click()
  await expect(flow.locator('[data-flow-kind="section"]').filter({ hasText: '抵达图书馆' })).toHaveCount(1)
  await expect(flow.getByRole('button', { name: '展开：抵达图书馆', exact: true })).toBeVisible()
  await expect(flow.locator(`[data-flow-source="${resultPath}"]`).first()).toBeVisible()
  await flow.getByRole('button', { name: '显示全部节点', exact: true }).click()
  await expectFittedNodes(flow)
  await expectSeparatedNodes(flow)
  await screenshot(page, info, 'project-flow-chapter-auto-layout-dark')
  await flow.locator('.vue-flow__controls-zoomin').click()
  await screenshot(page, info, 'project-flow-chapter-dark')
  await flow.getByRole('combobox', { name: '流程图章节', exact: true }).click()
  await page.getByRole('option', { name: '项目概览', exact: true }).click()
  await expect(flow.locator('[data-flow-kind="chapter"]')).toHaveCount(2)
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('keeps unsaved drafts, refuses another source, and reprojects after an explicit save', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const { main, flow } = await openFlow(page)
  await flow.locator('[data-flow-kind="story"]').filter({ hasText: '岔路' }).getByRole('button', { name: /^定位源码：/ }).click()
  await expectSource(page, startPath, 1)
  const updated = startContent.replace('岔路', '已保存的岔路').replace('原稿：', '保存稿：')
  const input = main.locator('.file-source').getByRole('textbox', { name: 'Editor content', exact: true })
  await input.focus()
  // Monaco chooses shortcuts from the browser UA. Desktop Chrome's emulated
  // Windows UA can differ from the macOS host used by ControlOrMeta.
  const selectAll = await page.evaluate(() => navigator.userAgent.includes('Macintosh') ? 'Meta+a' : 'Control+a')
  await input.press(selectAll)
  await page.keyboard.insertText(updated)
  await expect.poll(async () => (await editorState(page)).draft).toBe(updated)
  await expect.poll(async () => (await editorState(page)).dirty).toBe(true)
  await main.getByRole('tab', { name: '流程图', exact: true }).click()
  await expect(flow.locator('[data-flow-kind="story"]').filter({ hasText: '保存稿：' })).toHaveCount(0)
  await flow.locator('[data-flow-kind="story"]').filter({ hasText: '抵达图书馆' }).getByRole('button', { name: /^定位源码：/ }).click()
  await expect(flow.getByRole('alert')).toContainText('保存')
  expect((await editorState(page)).path).toBe(startPath)
  expect((await editorState(page)).draft).toBe(updated)
  expect(await readFile(join(projectRoot, startPath), 'utf8')).toBe(startContent)

  await main.getByRole('tab', { name: '文件', exact: true }).click()
  await main.locator('.file-source').getByRole('button', { name: '保存', exact: true }).click()
  await expect.poll(() => readFile(join(projectRoot, startPath), 'utf8')).toBe(updated)
  await expect.poll(async () => (await editorState(page)).dirty).toBe(false)
  await main.getByRole('tab', { name: '流程图', exact: true }).click()
  await expect(flow.locator('[data-flow-kind="story"]').filter({ hasText: '已保存的岔路' })).toHaveCount(1)
  await expect(flow.locator('[data-flow-kind="story"]').filter({ hasText: '原稿：' })).toHaveCount(0)
  await flow.locator('[data-flow-kind="story"]').filter({ hasText: '抵达图书馆' }).getByRole('button', { name: /^定位源码：/ }).click()
  await expectSource(page, resultPath, 1)
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('reports a missing target at its source line and recovers the graph after repair', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const { main, flow } = await openFlow(page)
  await writeFile(join(projectRoot, startPath), startContent.replace('result#arrival', 'missing#arrival'))
  await flow.getByRole('button', { name: '刷新', exact: true }).click()
  await flow.locator('summary').filter({ hasText: '项目诊断' }).click()
  const diagnostic = flow.locator('[data-flow-diagnostic="ADV_RUNTIME_UNKNOWN_TARGET"]').first()
  await expect(diagnostic).toBeVisible()
  await expect(diagnostic).toContainText(`${startPath}:6`)
  await expect(flow.locator('[data-flow-kind="chapter"]')).toHaveCount(2)
  // A scaled Vue Flow node can report 0.99999994 even when fully inside the viewport.
  const fullyVisible = { ratio: 0.999999 }
  await expect(flow.locator('.vue-flow__node').first()).toBeInViewport(fullyVisible)
  await expect(flow.locator('.vue-flow__node').last()).toBeInViewport(fullyVisible)
  await screenshot(page, info, 'project-flow-missing-target')
  await diagnostic.click()
  await expectSource(page, startPath, 6)
  expect((await editorState(page)).draft).toContain('missing#arrival')
  await writeFile(join(projectRoot, startPath), startContent)
  await main.getByRole('tab', { name: '流程图', exact: true }).click()
  await flow.getByRole('button', { name: '刷新', exact: true }).click()
  await expect(flow.locator('[data-flow-diagnostic="ADV_RUNTIME_UNKNOWN_TARGET"]')).toHaveCount(0)
  await flow.getByRole('button', { name: '全部剧情详情', exact: true }).click()
  await expect(flow.locator('[data-flow-kind="choice"]')).toHaveCount(2)
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('retains viewport across tabs, fits 320px in both themes and clears old nodes when switching projects', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error')
      errors.push(message.text())
  })
  const { main, flow } = await openFlow(page)
  await flow.evaluate(element => element.setAttribute('data-retention-marker', 'real-project-flow'))
  const viewport = flow.locator('.vue-flow__transformationpane')
  await flow.locator('.vue-flow__controls-zoomin').click()
  const transform = await viewport.evaluate(element => (element as HTMLElement).style.transform)
  await main.getByRole('tab', { name: '文件', exact: true }).click()
  await expect(flow).toBeHidden()
  await main.getByRole('tab', { name: '流程图', exact: true }).click()
  await expect(flow).toHaveAttribute('data-retention-marker', 'real-project-flow')
  expect(await viewport.evaluate(element => (element as HTMLElement).style.transform)).toBe(transform)

  const pane = main.locator('xpath=ancestor::div[contains(@class, "splitpanes__pane")][1]')
  await pane.evaluate(element => Object.assign((element as HTMLElement).style, { width: '320px', flex: '0 0 320px' }))
  await expect.poll(async () => Math.round((await flow.boundingBox())!.width)).toBe(320)
  await expect.poll(() => flow.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await expect(flow.locator('.vue-flow__minimap')).toBeHidden()
  const vertical = flow.getByRole('button', { name: '垂直布局', exact: true })
  await vertical.focus()
  await vertical.press('Enter')
  await expect(vertical).toHaveAttribute('aria-pressed', 'true')
  await expectSeparatedNodes(flow)
  await expectFittedNodes(flow)
  await expectRenderedNodeIcons(flow)
  await expect(flow.locator('.vue-flow__node').first()).toBeInViewport()
  await screenshot(page, info, 'project-flow-320-dark', true)
  await page.evaluate(() => localStorage.setItem('nuxt-color-mode', 'light'))
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/editor-light/)
  await main.getByRole('tab', { name: '流程图', exact: true }).click()
  await pane.evaluate(element => Object.assign((element as HTMLElement).style, { width: '320px', flex: '0 0 320px' }))
  await expect.poll(() => flow.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await expect(flow.locator('.vue-flow__minimap')).toBeHidden()
  await flow.getByRole('button', { name: '水平布局', exact: true }).click()
  await flow.getByRole('button', { name: '垂直布局', exact: true }).click()
  await expect(flow.getByRole('button', { name: '垂直布局', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expectSeparatedNodes(flow)
  await expectFittedNodes(flow)
  await expectRenderedNodeIcons(flow)
  await screenshot(page, info, 'project-flow-320-light', true)

  await flow.getByRole('button', { name: '全部剧情详情', exact: true }).click()
  await flow.locator('[data-flow-kind="story"]').filter({ hasText: '岔路' }).getByRole('button', { name: /^定位源码：/ }).click()
  await expectSource(page, startPath, 1)
  await main.getByRole('tab', { name: '流程图', exact: true }).click()

  await page.evaluate(async () => {
    const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('second-flow-project', { create: true })
    const configuration = await (await directory.getFileHandle('adv.config.json', { create: true })).createWritable()
    await configuration.write('{"format":"adv-md","root":"adv"}')
    await configuration.close()
    const chapters = await (await directory.getDirectoryHandle('adv', { create: true })).getDirectoryHandle('chapters', { create: true })
    const source = await (await chapters.getFileHandle('new.adv.md', { create: true })).createWritable()
    await source.write('## 新项目 {#new}\n\n这里只属于第二个项目。\n')
    await source.close()
    const root = document.getElementById('__nuxt') as HTMLElement & { __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, unknown> } } } } }
    const project = root.__vue_app__.config.globalProperties.$pinia._s.get('@advjs/editor:project') as { openBrowserProject: (directory: FileSystemDirectoryHandle) => Promise<unknown> }
    await project.openBrowserProject(directory)
  })
  await expect.poll(async () => (await editorState(page)).chapters).toEqual(['new'])
  await expect(flow.locator(`[data-flow-source="${startPath}"], [data-flow-source="${resultPath}"]`)).toHaveCount(0)
  await expect(flow.locator('[data-flow-kind="chapter"]').filter({ hasText: 'new' })).toHaveCount(1)
  await flow.getByRole('button', { name: '全部剧情详情', exact: true }).click()
  await expect(flow.locator('[data-flow-kind="story"]').filter({ hasText: '新项目' })).toHaveCount(1)
  expect((await editorState(page)).path).toBe('')
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('reloads the same browser source after an external edit and navigates to the new line', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const { main, flow } = await openFlow(page)
  const path = 'adv/chapters/only.adv.md'
  const original = '## 浏览器原稿 {#entry}\n\n只有浏览器文件句柄。\n'
  const updated = '<!-- refreshed outside the Editor -->\n\n## 浏览器更新稿 {#entry}\n\n只有浏览器文件句柄。\n'
  await page.evaluate(async (content) => {
    const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('browser-source-flow', { create: true })
    const configuration = await (await directory.getFileHandle('adv.config.json', { create: true })).createWritable()
    await configuration.write('{"format":"adv-md","root":"adv"}')
    await configuration.close()
    const chapters = await (await directory.getDirectoryHandle('adv', { create: true })).getDirectoryHandle('chapters', { create: true })
    const source = await (await chapters.getFileHandle('only.adv.md', { create: true })).createWritable()
    await source.write(content)
    await source.close()
    const root = document.getElementById('__nuxt') as HTMLElement & { __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, unknown> } } } } }
    const project = root.__vue_app__.config.globalProperties.$pinia._s.get('@advjs/editor:project') as { openBrowserProject: (directory: FileSystemDirectoryHandle) => Promise<unknown> }
    await project.openBrowserProject(directory)
  }, original)
  await expect.poll(async () => (await editorState(page)).chapters).toEqual(['only'])
  await flow.getByRole('button', { name: '全部剧情详情', exact: true }).click()
  await flow.locator('[data-flow-kind="story"]').filter({ hasText: '浏览器原稿' }).getByRole('button', { name: /^定位源码：/ }).click()
  await expectSource(page, path, 1)
  const canvas = page.locator('#advjs-pixi-canvas')
  await expect(canvas).toBeAttached()
  const previousCanvas = await canvas.elementHandle()
  await page.evaluate(async (content) => {
    const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('browser-source-flow')
    const chapters = await (await directory.getDirectoryHandle('adv')).getDirectoryHandle('chapters')
    const source = await (await chapters.getFileHandle('only.adv.md')).createWritable()
    await source.write(content)
    await source.close()
    const root = document.getElementById('__nuxt') as HTMLElement & { __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, unknown> } } } } }
    const project = root.__vue_app__.config.globalProperties.$pinia._s.get('@advjs/editor:project') as { refreshProject: () => Promise<unknown> }
    await project.refreshProject()
  }, updated)
  // A lost WebGL context cannot be reused on the next preview. Verify the
  // replacement even if the browser silently accepts the old canvas.
  await expect(canvas).toBeAttached()
  expect(await previousCanvas.evaluate(element => element.isConnected)).toBe(false)
  await previousCanvas.dispose()
  // OPFS has no project watcher: the open Monaco draft still holds the saved
  // prior text until source navigation explicitly reloads this same file.
  expect((await editorState(page)).draft).toBe(original)
  await main.getByRole('tab', { name: '流程图', exact: true }).click()
  await flow.locator('[data-flow-kind="story"]').filter({ hasText: '浏览器更新稿' }).getByRole('button', { name: /^定位源码：/ }).click()
  await expectSource(page, path, 3)
  expect((await editorState(page)).draft).toBe(updated)
  expect((await editorState(page)).dirty).toBe(false)
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
  expect(errors).toEqual([])
})

async function playerRecords(page: Page) {
  return page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.startsWith('advjs:records:'))))
}

async function openStoryTreeProject(page: Page) {
  const content = startContent.replace('## 留下 {#stay}', '## 留下 {#stay}\n\n【房间，雨夜，内景】\n\n> 窗外，雨声渐渐停了。')
  await writeFile(join(projectRoot, startPath), content)
  return openEditor(page)
}

async function resizeStoryTree(page: Page, nav: Locator, width: number) {
  const pane = nav.locator('xpath=ancestor::div[contains(@class, "splitpanes__pane")][1]')
  const splitter = pane.locator('xpath=following-sibling::div[contains(@class, "splitpanes__splitter")]').first()
  const boundary = (await splitter.boundingBox())!
  const current = (await nav.boundingBox())!
  await page.mouse.move(boundary.x + boundary.width / 2, boundary.y + 20)
  await page.mouse.down()
  await page.mouse.move(boundary.x + width - current.width, boundary.y + 20, { steps: 4 })
  await page.mouse.up()
  // Splitpanes defers listener cleanup after mouseup. Starting another drag
  // before it clears this class can detach the new drag's listeners.
  await expect(pane.locator('..')).not.toHaveClass(/\bsplitpanes--dragging\b/)
  await expect.poll(async () => Math.abs((await nav.boundingBox())!.width - width)).toBeLessThan(5)
  expect(await nav.getByRole('tree').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
}

async function expectStoryTreeIcons(tree: Locator) {
  const current = tree.locator('[aria-current="step"]')
  await expect(current).toHaveCSS('box-shadow', 'none')
  await expect(current).toHaveCSS('border-inline-start-width', '0px')
  await expect(current.locator('.i-ri-play-fill')).toBeVisible()
  const icons = await tree.locator('[data-story-icon]').evaluateAll(elements => Object.fromEntries(
    elements.map(icon => [icon.getAttribute('data-story-icon')!, { x: icon.getBoundingClientRect().x, color: getComputedStyle(icon).color }]),
  ))
  expect(icons.anchor.x).toBeGreaterThan(icons.chapter.x)
  expect(icons.anchor.x).toBe(icons.dialog.x)
  expect(icons.chapter.color).toBe(icons.anchor.color)
  expect(icons.choice.color).toBe(icons.choices.color)
  const kinds = ['anchor', 'dialog', 'choices', 'scene', 'end', 'narration']
  expect(new Set(kinds.map(kind => icons[kind].color)).size).toBe(kinds.length)
}

test('story tree opens source separately and playtests a later dialogue across chapters without touching saves', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error')
      errors.push(message.text())
  })
  const target = '第二封信的背面写着一行小字。'
  const longLine = '穿过图书馆长长的走廊，在尽头找到了那本书。Letters from the far side of the library.'
  await writeFile(join(projectRoot, resultPath), resultContent.replace('图书馆里有一封新的信。', `${longLine}\n\n@小雨\n${target}`))
  const main = await openStoryTreeProject(page)
  const game = main.getByRole('tab', { name: '游戏', exact: true })
  const player = main.locator('[data-adv-key-controls]')
  const dialogue = main.locator('.adv-dialog-box:visible')
  const feedback = main.locator('.quick-save-feedback').first()
  await game.click()
  await expect(dialogue).toContainText('原稿')
  await player.press('s')
  await expect(feedback).toHaveText('已快速存档')
  const before = await playerRecords(page)
  expect(JSON.parse(before['advjs:records:quick']!).cursor.chapterId).toBe('start')

  const nav = page.locator('[data-editor-region="navigation"]')
  await nav.getByRole('tab', { name: '故事线' }).click()
  const tree = nav.getByRole('tree')
  const dialogueIcon = tree.locator('[aria-current="step"] [data-story-icon="dialog"]')
  const color = await dialogueIcon.evaluate(icon => getComputedStyle(icon).color)
  await tree.getByText('原稿', { exact: false }).click()
  await expectSource(page, startPath, 3)
  await expect(dialogueIcon).toHaveCSS('color', color)
  await expectStoryTreeIcons(tree)
  await tree.locator('[data-storyline-id="chapter:result"]').click()
  await expect(tree.locator('[data-storyline-kind="choice"] button[aria-label^="从此处试玩"]')).toHaveCount(0)
  await expect(tree.locator('[data-storyline-kind="choice"] button[aria-label^="更多操作"]')).toHaveCount(2)
  const row = tree.locator('[data-storyline-kind="story"]').filter({ hasText: target })
  const action = row.getByRole('button', { name: `从此处试玩：${target}`, exact: true })
  await resizeStoryTree(page, nav, 400)
  await row.press('Tab')
  await expect(action).toBeFocused()
  await expect(action).toBeEnabled()
  await screenshot(page, info, 'story-tree-desktop')
  await resizeStoryTree(page, nav, 220)
  await expect(action).toBeInViewport({ ratio: 1 })
  await expect(tree.getByText(longLine)).toHaveAttribute('title', longLine)
  await screenshot(page, info, 'story-tree-narrow')
  await action.press('Enter')
  await expect(game).toHaveAttribute('data-state', 'active')
  const banner = main.getByTestId('flow-draft-preview-banner')
  await expect(banner).toContainText('节点跳测中')
  await expect(dialogue).toContainText(target)
  await expect(tree.locator('.is-active-dialog')).toHaveText(target)
  expect((await editorState(page)).path).toBe(startPath)
  await resizeStoryTree(page, nav, 320)
  await expect(dialogue.locator('.print-words > span').last()).toHaveCSS('opacity', '1')
  await expect(dialogue.locator('.print-words > span').last()).toBeVisible()
  await screenshot(page, info, 'story-tree-playtest')

  await player.press('F9')
  await expect(feedback).toHaveText('暂无快速存档')
  await player.press('s')
  await expect(feedback).toHaveText('已快速存档')
  await banner.getByRole('button', { name: '返回流程图' }).click()
  await expect(main.getByRole('tab', { name: '流程图' })).toHaveAttribute('data-state', 'active')
  expect(await playerRecords(page)).toEqual(before)

  // Reload the project to discard the preview session, then actually load the original save.
  await page.reload()
  await game.click()
  await expect(dialogue).toContainText('原稿')
  await expect(banner).toHaveCount(0)
  await player.press('F9')
  await expect(feedback).toHaveText('已加载快速存档')
  await expect(dialogue).toContainText('原稿')
  expect((await playerRecords(page))['advjs:records:quick']).toBe(before['advjs:records:quick'])
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
  expect(errors).toEqual([])
})

async function editTreeRow(page: Page, row: Locator) {
  await row.getByRole('button', { name: /^更多操作/ }).click()
  await page.getByRole('menuitem', { name: '快速编辑' }).click()
  const dialog = page.getByRole('dialog', { name: '快速编辑' })
  await expect(dialog).toBeVisible()
  return dialog
}

test('story tree saves dialogue in place, updates Monaco and plays the edited line without touching saves', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const original = '原稿：信中的地址通向两条路。'
  const content = startContent
    .replace('@小雨', '【房间，雨夜，内景】\n\n@小雨')
    .replace(original, `${original} {#line_01937f5a-6b2c-7a80-8b01-123456789abc}`)
  await writeFile(join(projectRoot, startPath), content)
  const main = await openEditor(page)
  await main.getByRole('tab', { name: '游戏', exact: true }).click()
  const dialogue = main.locator('.adv-dialog-box:visible')
  await expect(dialogue).toContainText(original)
  await main.locator('[data-adv-key-controls]').press('s')
  await expect(main.locator('.quick-save-feedback').first()).toHaveText('已快速存档')
  const before = await playerRecords(page)
  expect(JSON.parse(before['advjs:records:quick']!).cursor.chapterId).toBe('start')
  const nav = page.locator('[data-editor-region="navigation"]')
  await nav.getByRole('tab', { name: '故事线' }).click()
  const tree = nav.getByRole('tree')
  const row = tree.getByRole('treeitem').filter({ hasText: original })
  await row.getByText(original).click()
  await expectSource(page, startPath, 5)
  await resizeStoryTree(page, nav, 400)
  await row.press('Tab')
  await page.keyboard.press('Tab')
  const menu = row.getByRole('button', { name: /^更多操作/ })
  await expect(menu).toBeFocused()
  await menu.press('Enter')
  await expect(page.getByRole('menuitem', { name: '快速编辑' })).toBeVisible()
  await screenshot(page, info, 'story-menu-400-dark')
  await page.getByRole('menuitem', { name: '快速编辑' }).press('Enter')
  const dialog = page.getByRole('dialog', { name: '快速编辑' })
  const line = dialog.getByLabel('对白', { exact: true })
  await expect(line).toHaveValue(original)
  await expect(line).toBeFocused()
  await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeDisabled()
  const edited = '信上的墨水还没干。你也要去图书馆吗？'
  await line.fill(edited)
  await screenshot(page, info, 'story-dialogue-400-dark')
  await dialog.getByRole('button', { name: '保存并试玩' }).click()
  await expect(dialog).toBeHidden()
  await expect(tree.getByText(edited)).toBeVisible()
  await expect(main.getByTestId('flow-draft-preview-banner')).toContainText('节点跳测中')
  await expect(dialogue).toContainText(edited)
  const updated = content.replace(original, edited)
  expect(await readFile(join(projectRoot, startPath), 'utf8')).toBe(updated)
  expect(await editorState(page)).toMatchObject({ path: startPath, draft: updated, dirty: false })
  await expect(dialogue.locator('.print-words > span').last()).toBeVisible()
  await expect(dialogue.locator('.print-words > span').last()).toHaveCSS('opacity', '1')
  await main.locator('[data-adv-key-controls]').press('s')
  await expect(main.locator('.quick-save-feedback').first()).toHaveText('已快速存档')
  expect(await playerRecords(page)).toEqual(before)
  await screenshot(page, info, 'story-edited-playtest')
  expect(errors).toEqual([])
})

test('story tree copies the exact choice context and checks a new cross-chapter target in a narrow panel', async ({ page }, info) => {
  await page.addInitScript(() => {
    localStorage.setItem('nuxt-color-mode', 'light')
    let clipboard = ''
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text: string) => { clipboard = text },
      readText: async () => clipboard,
    } })
  })
  const main = await openEditor(page)
  await main.getByRole('tab', { name: '游戏', exact: true }).click()
  const nav = page.locator('[data-editor-region="navigation"]')
  await nav.getByRole('tab', { name: '故事线' }).click()
  const tree = nav.getByRole('tree')
  const row = tree.locator('[data-storyline-kind="choice"]').filter({ hasText: '留在房间' })
  await expect(row).toBeVisible()
  await resizeStoryTree(page, nav, 220)
  const menu = row.getByRole('button', { name: /^更多操作/ })
  await menu.click()
  await screenshot(page, info, 'story-menu-220-light')
  await page.getByRole('menuitem', { name: '复制 AI 上下文' }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('choice-2')
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toContain('留在房间')
  expect(copied).toContain(startPath)
  await expect(main.getByRole('tab', { name: '游戏', exact: true })).toHaveAttribute('data-state', 'active')
  const dialog = await editTreeRow(page, row)
  const label = dialog.getByLabel('选项文案')
  await expect(label).toHaveValue('留在房间')
  await label.fill('跟着地图找回信')
  await dialog.getByRole('button', { name: '输入地址' }).click()
  await dialog.getByLabel('跳转目标').fill('result#missing')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('missing')
  expect(await readFile(join(projectRoot, startPath), 'utf8')).toBe(startContent)
  await expect(label).toHaveValue('跟着地图找回信')
  await dialog.getByRole('button', { name: '选择位置' }).click()
  await dialog.getByRole('combobox', { name: '跳转目标' }).click()
  await page.getByRole('option', { name: /result#arrival/ }).click()
  await expect(dialog.getByRole('combobox')).toContainText('抵达图书馆')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await screenshot(page, info, 'story-choice-220-light')
  await dialog.getByRole('button', { name: '保存并试玩' }).click()
  await expect(dialog).toBeHidden()
  await expect(main.getByTestId('flow-draft-preview-banner')).toContainText('节点跳测中')
  const option = main.getByRole('button', { name: '跟着地图找回信', exact: true })
  await expect(option).toBeVisible()
  await expect(option).toHaveCSS('color', 'rgb(255, 255, 255)')
  await screenshot(page, info, 'story-choice-playtest')
  const stage = main.locator('[data-adv-ui="game"][data-adv-key-controls]')
  const treeColor = await tree.evaluate(element => getComputedStyle(element).color)
  await stage.evaluate(element => element.style.setProperty('--adv-choice-color', '#ffe0a3'))
  await expect(option).toHaveCSS('color', 'rgb(255, 224, 163)')
  await expect(tree).toHaveCSS('color', treeColor)
  await stage.evaluate(element => element.style.removeProperty('--adv-choice-color'))
  await expect(option).toHaveCSS('color', 'rgb(255, 255, 255)')
  await option.click()
  await expect(main.locator('.adv-dialog-box:visible')).toContainText('图书馆里有一封新的信')
  expect(await readFile(join(projectRoot, startPath), 'utf8')).toBe(startContent.replace('[留在房间](#stay)', '[跟着地图找回信](result#arrival)'))
  expect(await readFile(join(projectRoot, resultPath), 'utf8')).toBe(resultContent)
  await tree.getByText('跟着地图找回信').click()
  await expectSource(page, startPath, 7)
})

test('story tree protects a changed chapter on disk and an unsaved Monaco buffer', async ({ page }) => {
  const main = await openEditor(page)
  const nav = page.locator('[data-editor-region="navigation"]')
  await nav.getByRole('tab', { name: '故事线' }).click()
  const tree = nav.getByRole('tree')
  const original = '原稿：信中的地址通向两条路。'
  const row = tree.getByRole('treeitem').filter({ hasText: original })
  const dialog = await editTreeRow(page, row)
  await dialog.getByLabel('对白').fill('我的修改。')
  const external = startContent.replace(original, '另一个编辑器保存的对白。')
  await writeFile(join(projectRoot, startPath), external)
  await expect(dialog.getByRole('alert')).toContainText('源文件已变化')
  await expect(dialog.getByLabel('对白')).toHaveValue('我的修改。')
  await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: '保存并试玩' })).toBeDisabled()
  await dialog.getByRole('button', { name: '取消' }).click()

  const changed = tree.getByRole('treeitem').filter({ hasText: '另一个编辑器保存的对白。' })
  await changed.getByText('另一个编辑器保存的对白。').click()
  await expectSource(page, startPath, 3)
  const input = main.locator('.file-source').getByRole('textbox', { name: 'Editor content', exact: true })
  await input.focus()
  await page.keyboard.insertText('未保存的草稿')
  await expect.poll(async () => (await editorState(page)).dirty).toBe(true)
  const draft = (await editorState(page)).draft
  const blocked = await editTreeRow(page, changed)
  await expect(blocked.getByRole('status')).toContainText('未保存')
  await blocked.getByLabel('对白').fill('不要覆盖草稿。')
  await expect(blocked.getByRole('button', { name: '保存', exact: true })).toBeDisabled()
  await blocked.getByRole('button', { name: '取消' }).click()
  expect(await editorState(page)).toMatchObject({ path: startPath, draft, dirty: true })
  expect(await readFile(join(projectRoot, startPath), 'utf8')).toBe(external)
})

test('story tree explains disabled desktop playtest in a narrow light panel', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => localStorage.setItem('nuxt-color-mode', 'light'))
  const main = await openStoryTreeProject(page)
  await expect(page.locator('html')).toHaveClass(/editor-light/)
  const nav = page.locator('[data-editor-region="navigation"]')
  // Simulate the isolated host only after the browser bridge has opened the project.
  await page.evaluate(() => {
    Object.defineProperty(window, 'advDesktop', { value: {}, configurable: true })
  })
  await nav.getByRole('tab', { name: '故事线' }).click()
  const tree = nav.getByRole('tree')
  await expect(tree.getByRole('status')).toContainText('桌面隔离预览')
  await expectStoryTreeIcons(tree)
  await tree.locator('[data-storyline-id="chapter:result"]').click()
  await resizeStoryTree(page, nav, 320)
  const action = tree.getByRole('button', { name: /从此处试玩：图书馆/ })
  await expect(action).toBeDisabled()
  await expect(action).toHaveAttribute('title', /桌面隔离预览/)
  await expect(action).toBeInViewport({ ratio: 1 })
  await screenshot(page, info, 'story-tree-320-light')
  const dialog = await editTreeRow(page, tree.getByRole('treeitem').filter({ hasText: '图书馆里有一封新的信' }))
  await dialog.getByLabel('对白').fill('仅修改原稿。')
  await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: '保存并试玩' })).toBeDisabled()
  await expect(dialog.getByRole('status')).toContainText('桌面隔离预览')
  await dialog.getByRole('button', { name: '取消' }).click()
  expect(await readFile(join(projectRoot, resultPath), 'utf8')).toBe(resultContent)
  await expect(main.getByTestId('flow-draft-preview-banner')).toHaveCount(0)
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('playtests from a Story Map node with unique live radar badge and locate-playing', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const { main, flow } = await openFlow(page)
  const storyNode = flow.locator('[data-flow-kind="story"]').filter({ hasText: '原稿' }).first()
  await expect(storyNode).toHaveAttribute('data-flow-runtime-kind', 'dialog')
  await storyNode.locator('[data-testid="flow-node-actions"]').click()
  await expect(page.getByRole('menuitem', { name: '快速微调' })).toBeVisible()
  await page.getByRole('menuitem', { name: '从此处试玩' }).click()

  await expect(main.getByRole('tab', { name: '游戏', exact: true })).toHaveAttribute('data-state', 'active')
  const banner = page.getByTestId('flow-draft-preview-banner')
  await expect(banner).toBeVisible()
  await expect(banner).toContainText('节点跳测中')

  await banner.getByRole('button', { name: '返回流程图' }).click()
  const playingBadges = flow.locator('[data-testid="flow-node-playing"]')
  await expect(playingBadges).toHaveCount(1)
  await expect(flow.locator('[data-flow-playing="true"]')).toContainText('原稿')
  const locateBtn = flow.getByTestId('flow-locate-playing')
  await expect(locateBtn).toBeEnabled()
  await locateBtn.click()
  await expect(playingBadges).toHaveCount(1)
  await expect(flow.locator('[data-flow-playing="true"]')).toContainText('原稿')
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('reviews a Markdown proposal, blocks stale revisions, applies valid changes, and reprojects Story Map', async ({ page }) => {
  const errors: string[] = []
  await page.clock.install()
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    const store = { lastText: '' }
    ;(window as unknown as { __copiedText?: string }).__copiedText = ''
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          store.lastText = text
          ;(window as unknown as { __copiedText?: string }).__copiedText = text
        },
        readText: async () => store.lastText,
      },
    })
  })
  const { main, flow } = await openFlow(page)
  const drawer = flow.getByTestId('flow-proposal-drawer')
  await drawer.locator('summary').first().click()

  // 1. Stale revision must block Apply
  const staleProposal = JSON.stringify({
    schemaVersion: 1,
    projectRevision: `sha256:${'0'.repeat(64)}`,
    patches: [{ kind: 'raw-text', path: startPath, content: startContent.replace('原稿：', '过期：') }],
  })
  await drawer.getByTestId('proposal-json-input').fill(staleProposal)
  await drawer.getByTestId('proposal-review-btn').click()
  await expect(drawer.getByTestId('proposal-blocked-reasons')).toContainText('ADV_STORY_PROPOSAL_REVISION_MISMATCH')
  await expect(drawer.getByTestId('proposal-apply-btn')).toBeDisabled()

  // 2. Copy baseline template, edit text, review, and apply
  await drawer.getByTestId('proposal-copy-template').click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __copiedText?: string }).__copiedText || '')).toContain('schemaVersion')
  const updatedText = '提案修订：信封里的地图指向图书馆。'
  const validProposal = await page.evaluate(({ path, content, next, old }) => {
    const raw = (window as unknown as { __copiedText?: string }).__copiedText || ''
    const parsed = JSON.parse(raw) as { patches: Array<{ kind: string, path: string, content: string }> }
    parsed.patches[0] = { kind: 'raw-text', path, content: content.replace(old, next) }
    return JSON.stringify(parsed, null, 2)
  }, { path: startPath, content: startContent, old: '原稿：信中的地址通向两条路。', next: updatedText })

  await drawer.getByTestId('proposal-json-input').fill(validProposal)
  await drawer.getByTestId('proposal-review-btn').click()
  await expect(drawer.getByTestId('proposal-gate')).toHaveAttribute('data-can-apply', 'true')
  await expect(drawer.getByTestId('proposal-node-changes')).toBeVisible()
  await expect(drawer.getByTestId('proposal-apply-btn')).toBeEnabled()

  // 3. Narrow check while proposal drawer is open (real layout overflow check)
  await drawer.locator('.proposal-file-diff').first().locator('summary').first().click()
  await drawer.getByTestId('proposal-full-content').locator('summary').first().click()
  await expect(drawer.getByTestId('proposal-full-content')).toContainText(updatedText)
  await main.evaluate(element => Object.assign((element as HTMLElement).style, { width: '320px', flex: '0 0 320px' }))
  await expect.poll(() => main.evaluate(element => element.clientWidth)).toBeLessThanOrEqual(320)
  await expect.poll(() => flow.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await expect.poll(() => drawer.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await main.evaluate(element => Object.assign((element as HTMLElement).style, { width: '', flex: '' }))

  // 4. External edit between Review and Apply must block writing stale bytes
  const conflictContent = `${startContent}\n<!-- concurrent edit -->\n`
  const chapterInEditor = () => page.evaluate((path) => {
    const root = document.getElementById('__nuxt') as HTMLElement & {
      __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, unknown> } } } }
    }
    const project = root.__vue_app__.config.globalProperties.$pinia._s.get('@advjs/editor:project') as {
      project?: { files: Record<string, string> }
    }
    return project.project?.files[path]
  }, startPath)

  // Hold the debounced file refresh while Apply checks the real file on disk.
  // A refresh would discard both the review and its conflict message.
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000))
  try {
    await writeFile(join(projectRoot, startPath), conflictContent)
    await drawer.getByTestId('proposal-apply-btn').click()
    await expect(drawer.getByTestId('proposal-error')).toContainText(/基线修订已漂移|revision|conflict|changed/i)
    expect(await readFile(join(projectRoot, startPath), 'utf8')).toBe(conflictContent)
  }
  finally {
    await page.clock.resume()
  }
  await expect.poll(chapterInEditor).toBe(conflictContent)
  await expect(drawer.getByTestId('proposal-gate')).toHaveCount(0)
  await expect(drawer.getByTestId('proposal-apply-btn')).toBeDisabled()

  // 5. Wait for the restored revision before starting a fresh review.
  await writeFile(join(projectRoot, startPath), startContent)
  await expect.poll(chapterInEditor).toBe(startContent)
  const clearBtn = drawer.getByTestId('proposal-clear-btn')
  if (await clearBtn.isVisible())
    await clearBtn.click()
  await expect(drawer.getByTestId('proposal-gate')).toHaveCount(0)
  await drawer.getByTestId('proposal-json-input').fill(validProposal)
  await drawer.getByTestId('proposal-review-btn').click()
  await expect(drawer.getByTestId('proposal-gate')).toHaveAttribute('data-can-apply', 'true')
  await drawer.getByTestId('proposal-apply-btn').click()
  await expect.poll(async () => readFile(join(projectRoot, startPath), 'utf8')).toContain(updatedText)
  await flow.getByRole('button', { name: '全部剧情详情', exact: true }).click()
  await expect(flow.locator('[data-flow-kind="story"]').filter({ hasText: '提案修订' })).toHaveCount(1)
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('runs bounded playthrough coverage on demand, highlights real choices and retains static analysis', async ({ page }, info) => {
  const workers: string[] = []
  page.on('worker', worker => workers.push(worker.url()))
  await page.setViewportSize({ width: 1440, height: 900 })
  const { main, flow } = await openFlow(page)
  const panel = flow.locator('.flow-coverage')
  const summary = panel.locator('summary')
  const start = panel.getByRole('button', { name: '探索路线' })
  const marks = flow.locator('[data-flow-kind="choice"] [data-flow-coverage="hit"]')
  await expect(panel).not.toHaveAttribute('open', '')
  expect(workers.filter(url => url.includes('story-coverage'))).toHaveLength(0)
  await summary.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await expect(start).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(panel.getByRole('status')).toContainText('选项 2/2 · 结局 2/2')
  await expect(marks).toHaveCount(2)
  await expect(flow.locator('[data-flow-summary]')).toContainText('静态可达')
  await expectSeparatedNodes(flow)
  await screenshot(page, info, 'project-coverage-desktop')
  const pane = main.locator('xpath=ancestor::div[contains(@class, "splitpanes__pane")][1]')
  await pane.evaluate(element => Object.assign((element as HTMLElement).style, { width: '320px', flex: '0 0 320px' }))
  await expect.poll(async () => Math.round((await flow.boundingBox())!.width)).toBe(320)
  await expect.poll(() => panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expectSeparatedNodes(flow)
  await flow.getByRole('button', { name: '垂直布局', exact: true }).click()
  await expectFittedNodes(flow)
  await screenshot(page, info, 'project-coverage-320', true)
  await summary.click()
  await expect(marks).toHaveCount(0)
  await summary.click()
  await expect(marks).toHaveCount(2)
  expect(await readFile(join(projectRoot, startPath), 'utf8')).toBe(startContent)
  await page.evaluate(() => {
    localStorage.setItem('nuxt-color-mode', 'light')
    localStorage.setItem('advjs:editor:locale', 'en')
  })
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/editor-light/)
  await main.getByRole('tab', { name: 'Story Map', exact: true }).click()
  await pane.evaluate(element => Object.assign((element as HTMLElement).style, { width: '320px', flex: '0 0 320px' }))
  await summary.click()
  await panel.getByRole('button', { name: 'Explore routes' }).click()
  await expect(panel.getByRole('status')).toContainText('Choices 2/2 · Endings 2/2')
  await expect.poll(() => panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await screenshot(page, info, 'project-coverage-320-en-light', true)
})
