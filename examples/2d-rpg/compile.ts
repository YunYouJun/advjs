import { compileMarkdownProgram } from '@advjs/core/compiler'

// Build-time entry only. The game downloads a RuntimeProgram, never the parser.
export async function compileHarbor(content: string) {
  const { program, diagnostics } = await compileMarkdownProgram({
    id: 'fog-harbor',
    chapters: [{ id: 'pier', content, sourcePath: 'harbor.adv.md' }],
    requiredPlugins: { harbor: '1.0.0' },
    staticAnalysis: { variables: { signal: '' } },
  })
  if (!program || diagnostics.some(item => item.severity === 'error'))
    throw new Error(diagnostics.map(item => `${item.code} ${item.message}`).join('\n') || 'Missing harbor program')
  return program
}
