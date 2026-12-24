import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { it } from 'vitest'
import { keyedPixels } from '../scripts/key-connected-chroma.mjs'

function setPixel(buffer, width, x, y, r, g, b, a = 255) {
  const offset = (y * width + x) * 4
  buffer[offset] = r
  buffer[offset + 1] = g
  buffer[offset + 2] = b
  buffer[offset + 3] = a
}

function getPixel(buffer, width, x, y) {
  const offset = (y * width + x) * 4
  return {
    r: buffer[offset],
    g: buffer[offset + 1],
    b: buffer[offset + 2],
    a: buffer[offset + 3],
  }
}

it('removes outer magenta border and enclosed pure magenta pockets while keeping skin and green accents intact', () => {
  const width = 12
  const height = 12
  const input = Buffer.alloc(width * height * 4)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++)
      setPixel(input, width, x, y, 255, 0, 255, 255)
  }

  for (let y = 2; y <= 9; y++) {
    for (let x = 2; x <= 9; x++)
      setPixel(input, width, x, y, 30, 35, 52, 255)
  }

  // Enclosed pure magenta pocket inside the arm/hair silhouette.
  for (let y = 4; y <= 5; y++) {
    for (let x = 4; x <= 5; x++)
      setPixel(input, width, x, y, 250, 10, 245, 255)
  }

  // Warm rosy skin highlight and bright green subject accessory inside silhouette.
  setPixel(input, width, 7, 7, 232, 165, 168, 255)
  setPixel(input, width, 8, 7, 215, 140, 152, 255)
  setPixel(input, width, 6, 8, 20, 240, 20, 255)

  // Soft magenta-tinted fringe pixels on the boundary.
  setPixel(input, width, 2, 6, 178, 60, 165, 255)
  setPixel(input, width, 3, 4, 210, 50, 200, 255)

  const { pixels, report } = keyedPixels(input, width, height)

  assert.equal(getPixel(pixels, width, 0, 0).a, 0)
  assert.equal(getPixel(pixels, width, 4, 4).a, 0)
  assert.equal(getPixel(pixels, width, 5, 5).a, 0)
  assert.ok(report.interiorTransparentPixels >= 4)

  // Skin highlights and green subject accent stay opaque.
  assert.deepEqual(getPixel(pixels, width, 7, 7), { r: 232, g: 165, b: 168, a: 255 })
  assert.ok(getPixel(pixels, width, 8, 7).a >= 250)
  assert.deepEqual(getPixel(pixels, width, 6, 8), { r: 20, g: 240, b: 20, a: 255 })

  // Feathered-to-zero fringe pixel is counted as transparent, not semi-transparent.
  assert.equal(getPixel(pixels, width, 2, 6).a, 0)
  assert.equal(report.transparentPixels + report.semiTransparentPixels + report.opaquePixels, width * height)

  // Pocket-adjacent pixel is keyed or strongly despilled.
  const pocketEdge = getPixel(pixels, width, 3, 4)
  assert.ok(pocketEdge.a === 0 || ((pocketEdge.r + pocketEdge.b) / 2 - pocketEdge.g < 80))

  // Verify final alpha stats match actual buffer pixels.
  let actualTransparent = 0
  let actualSemi = 0
  let actualOpaque = 0
  for (let i = 0; i < width * height; i++) {
    const a = pixels[i * 4 + 3]
    if (a === 0)
      actualTransparent++
    else if (a < 255)
      actualSemi++
    else
      actualOpaque++
  }
  assert.equal(report.transparentPixels, actualTransparent)
  assert.equal(report.semiTransparentPixels, actualSemi)
  assert.equal(report.opaquePixels, actualOpaque)
})

it('removes enclosed pure green pockets on a green-screen image while keeping magenta details', () => {
  const width = 12
  const height = 12
  const input = Buffer.alloc(width * height * 4)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++)
      setPixel(input, width, x, y, 0, 255, 0, 255)
  }

  for (let y = 2; y <= 9; y++) {
    for (let x = 2; x <= 9; x++)
      setPixel(input, width, x, y, 42, 48, 60, 255)
  }

  setPixel(input, width, 5, 5, 10, 240, 10, 255)
  setPixel(input, width, 7, 7, 250, 10, 245, 255)

  const { pixels, report } = keyedPixels(input, width, height)
  assert.equal(getPixel(pixels, width, 0, 0).a, 0)
  assert.equal(getPixel(pixels, width, 5, 5).a, 0)
  assert.equal(report.interiorTransparentPixels, 1)
  assert.deepEqual(getPixel(pixels, width, 7, 7), { r: 250, g: 10, b: 245, a: 255 })
})

it('leaves non-chroma images untouched even when they contain bright green or magenta pixels', () => {
  const width = 10
  const height = 10
  const input = Buffer.alloc(width * height * 4)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++)
      setPixel(input, width, x, y, 22, 34, 58, 255)
  }

  // Bright green and pure magenta elements inside a normal scene.
  setPixel(input, width, 4, 4, 0, 255, 0, 255)
  setPixel(input, width, 5, 5, 255, 0, 255, 255)

  const { pixels, report } = keyedPixels(input, width, height)
  assert.equal(report.transparentPixels, 0)
  assert.equal(report.interiorTransparentPixels, 0)
  assert.equal(report.semiTransparentPixels, 0)
  assert.deepEqual(getPixel(pixels, width, 4, 4), { r: 0, g: 255, b: 0, a: 255 })
  assert.deepEqual(getPixel(pixels, width, 5, 5), { r: 255, g: 0, b: 255, a: 255 })
})

it('does not cross-contaminate backdrop detection when green pixels inside a magenta screen touch the outer flood fill', () => {
  const width = 16
  const height = 16
  const input = Buffer.alloc(width * height * 4)

  // Magenta border + interior dark subject.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++)
      setPixel(input, width, x, y, 255, 0, 255, 255)
  }
  for (let y = 2; y <= 13; y++) {
    for (let x = 2; x <= 13; x++)
      setPixel(input, width, x, y, 30, 35, 52, 255)
  }
  // A cluster of green pixels touching the outer magenta border region (x: 2..3, y: 3..6).
  for (let y = 3; y <= 6; y++) {
    for (let x = 2; x <= 3; x++)
      setPixel(input, width, x, y, 0, 255, 0, 255)
  }
  // An independent green decoration deeper inside the silhouette (must NOT be removed).
  setPixel(input, width, 10, 10, 0, 255, 0, 255)

  const { pixels } = keyedPixels(input, width, height)
  assert.equal(getPixel(pixels, width, 0, 0).a, 0)
  assert.deepEqual(getPixel(pixels, width, 2, 3), { r: 0, g: 255, b: 0, a: 255 })
  assert.deepEqual(getPixel(pixels, width, 10, 10), { r: 0, g: 255, b: 0, a: 255 })
})
