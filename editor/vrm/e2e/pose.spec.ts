import { Buffer } from 'node:buffer'
import { basename } from 'node:path'
import process from 'node:process'
import { expect, test } from '@playwright/test'

test('pose a model, recover from a rejected file and switch bones', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/')
  const pad = page.getByRole('group', { name: '自由旋转' })
  const picker = page.locator('input[type=file]')
  const angles = page.getByRole('spinbutton', { name: /^旋转/ })
  const read = () => angles.evaluateAll(inputs => inputs.map(input => (input as HTMLInputElement).valueAsNumber))
  await expect(pad).toBeVisible()
  await expect(page.getByRole('status')).toContainText('Orbit')

  // A real model is optional and stays outside Git. Loading it twice exercises
  // the VRM loader's cleanup as well as replacement of the practice scene.
  const model = process.env.ADVJS_TEST_VRM
  if (model) {
    for (let i = 0; i < 2; i++) {
      const previous = await pad.elementHandle()
      await picker.setInputFiles(model)
      await expect(page.getByRole('status')).toHaveText(basename(model))
      await expect.poll(() => previous?.evaluate(node => node.isConnected)).toBe(false)
    }
  }

  const initial = await read()
  const box = (await pad.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 20, y - 16, { steps: 4 })
  await page.mouse.up()
  expect((await read()).filter((v, i) => v !== initial[i]).length).toBeGreaterThan(1)

  await angles.first().fill('-19.4')
  await angles.first().blur()
  const edited = await read()
  expect(edited[0]).toBe(-19.4)
  await picker.setInputFiles({ name: 'broken.vrm', mimeType: 'application/octet-stream', buffer: Buffer.from('invalid') })
  await expect(page.getByRole('alert')).toContainText('无法读取模型')
  await page.locator('canvas').click({ trial: true })
  expect(await read()).toEqual(edited)

  for (const name of ['臀部', '头部']) {
    await page.getByRole('combobox').click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  expect((await read())[0]).toBeCloseTo(-19.4, 1)
  await page.getByRole('button', { name: '重置当前骨骼' }).click()
  expect(await read()).toEqual(initial)

  await page.setViewportSize({ width: 390, height: 844 })
  await pad.press('Shift+ArrowLeft')
  expect(await read()).not.toEqual(initial)
  await expect(pad).toBeInViewport()
  expect(errors).toEqual([])
})
