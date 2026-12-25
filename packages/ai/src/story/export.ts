import type { SegmentRecord, StoryLocale } from './types'

const CRC_TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let k = 0; k < 8; k++)
    c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
  CRC_TABLE[i] = c >>> 0
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xFFFFFFFF
  for (let i = 0; i < bytes.length; i++)
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8)
  return (crc ^ 0xFFFFFFFF) >>> 0
}

function writeU16(view: DataView, offset: number, value: number) {
  view.setUint16(offset, value, true)
}

function writeU32(view: DataView, offset: number, value: number) {
  view.setUint32(offset, value, true)
}

/**
 * Builds a standards-compliant ZIP archive (Store method 0, UTF-8 names, CRC-32) with zero
 * external dependencies. Works identically in browsers and Node.
 */
export function buildStoryZip(files: Readonly<Record<string, string>>, rootDir?: string): Uint8Array {
  const encoder = new TextEncoder()
  const prefix = rootDir ? `${rootDir.replace(/\/+$/g, '')}/` : ''
  const entries = Object.keys(files)
    .sort()
    .map((path) => {
      const normalized = `${prefix}${path.replace(/^\/+/, '')}`
      const nameBytes = encoder.encode(normalized)
      const dataBytes = encoder.encode(files[path])
      return { nameBytes, dataBytes, crc: crc32(dataBytes) }
    })

  let localTotal = 0
  let centralTotal = 0
  for (const entry of entries) {
    localTotal += 30 + entry.nameBytes.length + entry.dataBytes.length
    centralTotal += 46 + entry.nameBytes.length
  }

  const out = new Uint8Array(localTotal + centralTotal + 22)
  const view = new DataView(out.buffer)
  let localOffset = 0
  let centralOffset = localTotal

  for (const entry of entries) {
    const entryOffset = localOffset

    // Local file header
    writeU32(view, localOffset, 0x04034B50)
    writeU16(view, localOffset + 4, 20) // version needed
    writeU16(view, localOffset + 6, 0x0800) // UTF-8 filename flag
    writeU16(view, localOffset + 8, 0) // store (no compression)
    writeU16(view, localOffset + 10, 0) // mod time
    writeU16(view, localOffset + 12, 0x5421) // mod date (2022-01-01)
    writeU32(view, localOffset + 14, entry.crc)
    writeU32(view, localOffset + 18, entry.dataBytes.length)
    writeU32(view, localOffset + 22, entry.dataBytes.length)
    writeU16(view, localOffset + 26, entry.nameBytes.length)
    writeU16(view, localOffset + 28, 0) // extra length
    localOffset += 30
    out.set(entry.nameBytes, localOffset)
    localOffset += entry.nameBytes.length
    out.set(entry.dataBytes, localOffset)
    localOffset += entry.dataBytes.length

    // Central directory header
    writeU32(view, centralOffset, 0x02014B50)
    writeU16(view, centralOffset + 4, 20) // version made by
    writeU16(view, centralOffset + 6, 20) // version needed
    writeU16(view, centralOffset + 8, 0x0800) // UTF-8 filename flag
    writeU16(view, centralOffset + 10, 0) // store
    writeU16(view, centralOffset + 12, 0) // mod time
    writeU16(view, centralOffset + 14, 0x5421) // mod date
    writeU32(view, centralOffset + 16, entry.crc)
    writeU32(view, centralOffset + 20, entry.dataBytes.length)
    writeU32(view, centralOffset + 24, entry.dataBytes.length)
    writeU16(view, centralOffset + 28, entry.nameBytes.length)
    writeU16(view, centralOffset + 30, 0) // extra length
    writeU16(view, centralOffset + 32, 0) // comment length
    writeU16(view, centralOffset + 34, 0) // disk start
    writeU16(view, centralOffset + 36, 0) // internal attrs
    writeU32(view, centralOffset + 38, 0) // external attrs
    writeU32(view, centralOffset + 42, entryOffset)
    centralOffset += 46
    out.set(entry.nameBytes, centralOffset)
    centralOffset += entry.nameBytes.length
  }

  // End of central directory record
  writeU32(view, centralOffset, 0x06054B50)
  writeU16(view, centralOffset + 4, 0)
  writeU16(view, centralOffset + 6, 0)
  writeU16(view, centralOffset + 8, entries.length)
  writeU16(view, centralOffset + 10, entries.length)
  writeU32(view, centralOffset + 12, centralTotal)
  writeU32(view, centralOffset + 16, localTotal)
  writeU16(view, centralOffset + 20, 0)

  return out
}

const SECRET_FILE_PATTERN = /(?:^|\/)\.env(?:\.|$)|api[-_]?key|secret|credentials/i

function materializeHostVariablesBlock(source: string, hostValues: Readonly<Record<string, unknown>>): string {
  const entries = Object.entries(hostValues)
  if (!entries.length)
    return source
  const lines = source.split('\n')
  const headingIdx = lines.findIndex(line => /^##\s+\S/.test(line))
  if (headingIdx === -1)
    return source
  const existingKeys = new Set(
    [...source.matchAll(/key:\s*["']?([^"'\s]+)["']?/g)].map(match => match[1]),
  )
  const missingEntries = entries.filter(([key]) => !existingKeys.has(key))
  if (!missingEntries.length)
    return source
  const insertAt = headingIdx + 1
  const missingBlock = [
    '',
    '```yaml',
    'type: actions',
    'actions:',
    ...missingEntries.flatMap(([key, value]) => [
      '  - type: variables/set',
      `    key: ${JSON.stringify(key)}`,
      `    value: ${JSON.stringify(value)}`,
    ]),
    '```',
  ]
  lines.splice(insertAt, 0, ...missingBlock)
  return lines.join('\n')
}

/**
 * Prepares a clean, credential-free ADV.JS project map ready to compile with `adv check`
 * or pack via `buildStoryZip`.
 */
export function prepareExportableProject(
  files: Readonly<Record<string, string>>,
  options: {
    title?: string
    locale?: StoryLocale
    segments?: readonly Pick<SegmentRecord, 'path' | 'variables'>[]
    hostVariableKeys?: readonly string[]
  } = {},
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [path, content] of Object.entries(files)) {
    const clean = path.replace(/^\/+/, '')
    if (!clean || clean.includes('..') || SECRET_FILE_PATTERN.test(clean))
      continue
    out[clean] = content
  }

  if (options.segments?.length && options.hostVariableKeys?.length) {
    for (const seg of options.segments) {
      const cleanPath = seg.path.replace(/^\/+/, '')
      if (!out[cleanPath])
        continue
      const hostValues: Record<string, unknown> = {}
      for (const key of options.hostVariableKeys) {
        if (Object.hasOwn(seg.variables, key))
          hostValues[key] = seg.variables[key]
      }
      out[cleanPath] = materializeHostVariablesBlock(out[cleanPath], hostValues)
    }
  }

  if (!out['adv.config.json']) {
    out['adv.config.json'] = `${JSON.stringify({ format: 'adv-md', root: './adv' }, null, 2)}\n`
  }

  if (!out['README.md']) {
    const title = options.title || 'ADV.JS Story'
    out['README.md'] = options.locale === 'en'
      ? `# ${title}\n\nExported from ADV.JS.\n\n## Quick Start\n\n\`\`\`bash\nnpx adv check\nnpx adv dev\n\`\`\`\n`
      : `# ${title}\n\n由 ADV.JS 导出。\n\n## 快速开始\n\n\`\`\`bash\nnpx adv check\nnpx adv dev\n\`\`\`\n`
  }

  return out
}
