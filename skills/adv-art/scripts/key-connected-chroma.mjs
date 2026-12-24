#!/usr/bin/env node

import { Buffer } from 'node:buffer'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'

const repoRoot = resolve(import.meta.dirname, '../../..')
const sourceRoot = resolve(repoRoot, 'temp/hamster-art/characters')
const qaRoot = resolve(repoRoot, 'temp/hamster-art/qa-alpha')
const backgrounds = {
  checker: { r: 184, g: 190, b: 203 },
  black: { r: 5, g: 8, b: 15 },
  white: { r: 248, g: 248, b: 246 },
  warm: { r: 83, g: 54, b: 43 },
  cool: { r: 22, g: 55, b: 78 },
}

async function collectSources(directory) {
  const files = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory())
      files.push(...await collectSources(path))
    else if (entry.isFile() && entry.name.endsWith('-source.png'))
      files.push(path)
  }
  return files.sort()
}

function isConnectedMagenta(r, g, b) {
  const magentaDominance = (r + b) / 2 - g
  return r >= 172 && b >= 118 && g <= 126 && magentaDominance >= 82
}

function isConnectedGreen(r, g, b) {
  return g >= 145 && g - Math.max(r, b) >= 62
}

function isPureMagentaCore(r, g, b) {
  const magentaDominance = (r + b) / 2 - g
  return r >= 195 && b >= 165 && g <= 95 && magentaDominance >= 120
}

function isPureGreenCore(r, g, b) {
  return g >= 180 && r <= 110 && b <= 110 && (g - Math.max(r, b)) >= 95
}

export function keyedPixels(input, width, height) {
  const pixels = Buffer.from(input)
  const removed = new Uint8Array(width * height)
  const queue = new Uint32Array(width * height)
  let head = 0
  let tail = 0
  let outerMagenta = 0
  let outerGreen = 0

  function enqueue(index, predicate) {
    if (removed[index])
      return false
    const offset = index * 4
    const r = pixels[offset]
    const g = pixels[offset + 1]
    const b = pixels[offset + 2]
    if (!predicate(r, g, b))
      return false
    removed[index] = 1
    queue[tail++] = index
    return true
  }

  function drainQueue(predicate) {
    while (head < tail) {
      const index = queue[head++]
      const x = index % width
      const y = Math.floor(index / width)
      if (x > 0)
        enqueue(index - 1, predicate)
      if (x + 1 < width)
        enqueue(index + 1, predicate)
      if (y > 0)
        enqueue(index - width, predicate)
      if (y + 1 < height)
        enqueue(index + width, predicate)
    }
  }

  // Phase 1: classify backdrop hue(s) strictly from canvas border pixels,
  // then flood-fill inward ONLY using the detected border backdrop hue(s).
  for (let x = 0; x < width; x++) {
    for (const index of [x, (height - 1) * width + x]) {
      const offset = index * 4
      if (isConnectedMagenta(pixels[offset], pixels[offset + 1], pixels[offset + 2]))
        outerMagenta++
      else if (isConnectedGreen(pixels[offset], pixels[offset + 1], pixels[offset + 2]))
        outerGreen++
    }
  }
  for (let y = 1; y < height - 1; y++) {
    for (const index of [y * width, y * width + width - 1]) {
      const offset = index * 4
      if (isConnectedMagenta(pixels[offset], pixels[offset + 1], pixels[offset + 2]))
        outerMagenta++
      else if (isConnectedGreen(pixels[offset], pixels[offset + 1], pixels[offset + 2]))
        outerGreen++
    }
  }

  // Gate backdrop detection strictly on canvas edge pixels (avoid cross-hue spread from subject pixels).
  const minEdgeKeyPixels = Math.max(8, Math.round((width + height) * 0.25))
  const hasMagentaBackdrop = outerMagenta >= minEdgeKeyPixels
  const hasGreenBackdrop = outerGreen >= minEdgeKeyPixels
  const matchesBackdrop = (r, g, b) => (
    (hasMagentaBackdrop && isConnectedMagenta(r, g, b))
    || (hasGreenBackdrop && isConnectedGreen(r, g, b))
  )

  if (hasMagentaBackdrop || hasGreenBackdrop) {
    for (let x = 0; x < width; x++) {
      enqueue(x, matchesBackdrop)
      enqueue((height - 1) * width + x, matchesBackdrop)
    }
    for (let y = 0; y < height; y++) {
      enqueue(y * width, matchesBackdrop)
      enqueue(y * width + width - 1, matchesBackdrop)
    }
    drainQueue(matchesBackdrop)
  }
  const outerTransparent = tail

  // Phase 2: remove enclosed pure backdrop pockets only for detected backdrop hue(s).
  if (hasMagentaBackdrop || hasGreenBackdrop) {
    const matchesInteriorCore = (r, g, b) => (
      (hasMagentaBackdrop && isPureMagentaCore(r, g, b))
      || (hasGreenBackdrop && isPureGreenCore(r, g, b))
    )
    for (let index = 0; index < removed.length; index++) {
      if (removed[index])
        continue
      const offset = index * 4
      if (!matchesInteriorCore(pixels[offset], pixels[offset + 1], pixels[offset + 2]))
        continue
      removed[index] = 1
      queue[tail++] = index
      drainQueue(matchesBackdrop)
    }
  }
  const interiorTransparent = tail - outerTransparent

  // Phase 3: apply removed alpha, then feather and despill only detected backdrop hue(s).
  for (let index = 0; index < removed.length; index++) {
    const offset = index * 4
    if (removed[index]) {
      pixels[offset + 3] = 0
      continue
    }

    if (!hasMagentaBackdrop && !hasGreenBackdrop)
      continue

    const x = index % width
    const y = Math.floor(index / width)
    let touchesMatte = false
    for (let dy = -2; dy <= 2 && !touchesMatte; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx
        const ny = y + dy
        if (nx >= 0 && nx < width && ny >= 0 && ny < height && removed[ny * width + nx]) {
          touchesMatte = true
          break
        }
      }
    }
    if (!touchesMatte)
      continue

    const r = pixels[offset]
    const g = pixels[offset + 1]
    const b = pixels[offset + 2]
    const magentaSpill = hasMagentaBackdrop ? ((r + b) / 2 - g - 42) / 105 : 0
    const greenSpill = hasGreenBackdrop ? (g - Math.max(r, b) - 30) / 110 : 0
    const spill = Math.max(0, Math.min(1, Math.max(magentaSpill, greenSpill)))
    if (spill <= 0)
      continue

    const alpha = spill >= 0.72 ? 0 : Math.max(0, Math.round(255 * (1 - spill * 1.15)))
    pixels[offset + 3] = Math.min(pixels[offset + 3], alpha)
    if (greenSpill > magentaSpill) {
      const neutral = (r + b) / 2
      pixels[offset + 1] = Math.round(g * (1 - spill * 0.65) + neutral * spill * 0.65)
    }
    else {
      pixels[offset] = Math.round(r * (1 - spill * 0.78) + g * spill * 0.78)
      pixels[offset + 2] = Math.round(b * (1 - spill * 0.68) + g * spill * 0.68)
    }
  }

  // Phase 4: compute stats and subject bounds strictly from final pixel alpha.
  let transparent = 0
  let semiTransparent = 0
  let opaque = 0
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let index = 0; index < removed.length; index++) {
    const alpha = pixels[index * 4 + 3]
    if (alpha === 0) {
      transparent++
      continue
    }
    if (alpha < 255)
      semiTransparent++
    else
      opaque++
    const x = index % width
    const y = Math.floor(index / width)
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }

  return {
    pixels,
    report: {
      width,
      height,
      transparentPixels: transparent,
      interiorTransparentPixels: interiorTransparent,
      semiTransparentPixels: semiTransparent,
      opaquePixels: opaque,
      subjectBounds: maxX >= 0 ? { minX, minY, maxX, maxY } : { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    },
  }
}

function checkerSvg(width, height) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><pattern id="c" width="32" height="32" patternUnits="userSpaceOnUse"><rect width="32" height="32" fill="#f2f2ee"/><path d="M0 0h16v16H0zM16 16h16v16H16z" fill="#aeb6c5"/></pattern></defs><rect width="100%" height="100%" fill="url(#c)"/></svg>`)
}

async function makeQaContactSheet(files, key, background) {
  const thumbWidth = 220
  const thumbHeight = 330
  const columns = 7
  const rows = Math.ceil(files.length / columns)
  const composites = []

  for (let index = 0; index < files.length; index++) {
    const image = await sharp(files[index])
      .resize(thumbWidth, thumbHeight, { fit: 'contain' })
      .png()
      .toBuffer()
    composites.push({
      input: image,
      left: (index % columns) * thumbWidth,
      top: Math.floor(index / columns) * thumbHeight,
    })
  }

  const canvas = key === 'checker'
    ? sharp(checkerSvg(columns * thumbWidth, rows * thumbHeight))
    : sharp({
        create: {
          width: columns * thumbWidth,
          height: rows * thumbHeight,
          channels: 3,
          background,
        },
      })

  await canvas.composite(composites).webp({ quality: 86 }).toFile(join(qaRoot, `characters-${key}.webp`))
}

async function main() {
  const sources = await collectSources(sourceRoot)
  const outputs = []
  const report = {}
  await mkdir(qaRoot, { recursive: true })

  for (const source of sources) {
    const { data, info } = await sharp(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const keyed = keyedPixels(data, info.width, info.height)
    const output = source.replace(/-source\.png$/u, '.webp')
    await mkdir(dirname(output), { recursive: true })
    await sharp(keyed.pixels, {
      raw: { width: info.width, height: info.height, channels: 4 },
    }).webp({ quality: 92, alphaQuality: 100 }).toFile(output)
    outputs.push(output)
    report[relative(sourceRoot, output)] = keyed.report
  }

  await Promise.all(Object.entries(backgrounds).map(([key, background]) => (
    makeQaContactSheet(outputs, key, background)
  )))
  await writeFile(join(qaRoot, 'alpha-report.json'), `${JSON.stringify(report, null, 2)}\n`)

  const curious = await readFile(join(sourceRoot, 'observer/standing/curious.webp'))
  const curiousStats = await sharp(curious).stats()
  if (!curiousStats.isOpaque && report['observer/standing/curious.webp'].opaquePixels > 300_000) {
    process.stdout.write(`Re-keyed ${outputs.length} character assets; observer/curious subject retained.\n`)
    return
  }
  throw new Error('observer/curious alpha validation failed')
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await main()
