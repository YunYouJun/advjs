import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const art = fileURLToPath(new URL('../../../temp/hamster-art/', import.meta.url))
const adaptation = JSON.parse(await readFile(new URL('../adv/adaptation.json', import.meta.url), 'utf8'))
const transparent = { r: 0, g: 0, b: 0, alpha: 0 }
const encoding = { quality: 93, alphaQuality: 100, effort: 5 }

// Bound the visible silhouette. Never key out a particular hair or fabric colour.
// Six pixels of clear space protect the antialiasing on fine strands and whiskers.
async function silhouette(cell, name) {
  const { data, info: { width, height } } = await cell.clone().extractChannel('alpha').raw().toBuffer({ resolveWithObject: true })
  let left = width
  let right = -1
  let top = height
  let bottom = -1
  for (let i = 0; i < data.length; i++) {
    if (data[i] <= 32)
      continue
    const x = i % width
    const y = Math.floor(i / width)
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  if (right < left || Math.min(left, top, width - right - 1, height - bottom - 1) < 6)
    throw new Error(`Empty or clipped character cell: ${name}`)
  return { left: left - 6, top: top - 6, width: right - left + 13, height: bottom - top + 13 }
}

// The two three-column strips and the animal grids have different gutters.
// Use the measured clear columns and rows, then align the cast to their feet.
async function prepareCast({ id, requiredExpressions }) {
  const human = id === 'observer' || id === 'reader'
  const pet = id === 'pet-hamster'
  const columns = human ? 3 : 2
  const directory = join(art, 'characters', id, 'standing')
  await mkdir(directory, { recursive: true })
  for (const [index, expression] of requiredExpressions.entries()) {
    const row = Math.floor(index / columns)
    const column = index % columns
    const source = sharp(join(art, 'sources', human ? `${id}-hi${row}.png` : `${id}.png`))
    const { width, height, hasAlpha } = await source.metadata()
    if (!hasAlpha)
      throw new Error(`Missing transparency for ${id}`)
    const xs = id === 'observer' ? [0, 520, 992, width] : id === 'reader' ? [0, 480, 944, width] : [0, Math.floor(width / 2), width]
    const ys = [0, pet ? 620 : 618, height]
    const cell = source.extract({
      left: xs[column],
      top: human ? 0 : ys[row],
      width: xs[column + 1] - xs[column],
      height: human ? height : ys[row + 1] - ys[row],
    })
    const bounds = await silhouette(cell, `${id}/${expression}`)
    const output = join(directory, `${expression}.webp`)
    // The pet curls up or stretches into a run. Preserve its relative pose size.
    const canvas = human ? [720, 1080] : pet ? [640, 640] : [420, 630]
    const image = sharp(await cell.png().toBuffer()).extract(bounds)
    if (!pet)
      image.resize({ height: human ? 1036 : 598 })
    const { data, info } = await image.png().toBuffer({ resolveWithObject: true })
    const left = Math.round((canvas[0] - info.width) / 2)
    const top = canvas[1] - info.height - (pet ? 130 : human ? 22 : 16)
    if (top < 0 || left < 0)
      throw new Error(`Character exceeds frame: ${id}/${expression}`)
    await sharp({ create: { width: canvas[0], height: canvas[1], channels: 4, background: transparent } })
      .composite([{ input: data, top, left }])
      .webp(encoding)
      .toFile(output)
  }
}

await mkdir(join(art, 'illustrations'), { recursive: true })
for (const { id } of adaptation.illustrations) {
  const input = join(art, 'sources', `${id.replace(/^summer-/, '')}.png`)
  await sharp(input).webp(encoding).toFile(join(art, 'illustrations', `${id}.webp`))
}
for (const character of adaptation.characters.filter(item => item.needsTachie))
  await prepareCast(character)
