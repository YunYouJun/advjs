import type { MarkdownProgramSource } from '@advjs/core/compiler'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { compileMarkdownProgram } from '@advjs/core/compiler'
import { letterVariables } from './src/letter.ts'

// Build-time entry only. The game downloads a RuntimeProgram, never the parser.
async function compile(source: MarkdownProgramSource) {
  const { program, diagnostics } = await compileMarkdownProgram(source)
  if (!program || diagnostics.some(item => item.severity === 'error'))
    throw new Error(diagnostics.map(item => `${item.code} ${item.message}`).join('\n') || 'Missing story program')
  return program
}

export function harborSource(content: string): MarkdownProgramSource {
  return {
    id: 'fog-harbor',
    chapters: [{ id: 'pier', content, sourcePath: 'harbor.adv.md' }],
    requiredPlugins: { harbor: '1.0.0' },
    staticAnalysis: { variables: { signal: '' } },
  }
}

export function compileHarbor(content: string) {
  return compile(harborSource(content))
}

// Use the same two chapters as Starter, without its engine, introductory
// tutorial or a runtime request to a second site.
export async function deliverySource(content: string, watch?: (file: string) => void): Promise<MarkdownProgramSource> {
  const chapters = await Promise.all(['letter', 'ending'].map(async (id) => {
    const sourcePath = `${id}.adv.md`
    const file = fileURLToPath(new URL(`../../demo/starter/public/md/chapters/${sourcePath}`, import.meta.url))
    watch?.(file)
    return { id, sourcePath, content: await readFile(file, 'utf8') }
  }))
  return {
    id: 'fog-harbor-delivery',
    chapters: [{ id: 'delivery', content, sourcePath: 'delivery.adv.md' }, ...chapters],
    staticAnalysis: { variables: letterVariables },
  }
}

export async function compileDelivery(content: string, watch?: (file: string) => void) {
  return compile(await deliverySource(content, watch))
}
