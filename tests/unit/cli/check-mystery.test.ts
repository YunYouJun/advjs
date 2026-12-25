import { analyzeMysteryClueLoop, compileProject } from '@advjs/core'
import { describe, expect, it } from 'vitest'

async function analyzeFiles(files: Record<string, string>) {
  const compiled = await compileProject({ id: 'mystery-test', files })
  return analyzeMysteryClueLoop({
    program: compiled.project.program,
    characters: compiled.project.characters,
    characterFiles: compiled.sourceMap.characters,
    variables: compiled.project.game.variables as Record<string, any> | undefined,
    sourceMapNodes: compiled.sourceMap.nodes,
  })
}

describe('analyzeMysteryClueLoop', () => {
  it('stays inactive on non-mystery projects', async () => {
    const result = await analyzeFiles({
      'adv.config.json': '{"format":"adv-md","root":"./adv"}',
      'adv/settings/game.json': JSON.stringify({ title: 'Cafe', entryChapterId: 'ch1', variables: { affection: 0 } }),
      'adv/chapters/ch1/01.adv.md': '## Start {#start}\n\n> Morning coffee.\n\n- [End](#done)\n\n## Done {#done}\n\n```yaml\ntype: end\n```\n',
    })
    expect(result.detected).toBe(false)
    expect(result.diagnostics).toEqual([])
  })

  it('flags unobtainable clue checks, duplicate conflicts, public secrets, unused clues, unreferenced clues, and red herring gates', async () => {
    const result = await analyzeFiles({
      'adv.config.json': '{"format":"adv-md","root":"./adv"}',
      'adv/settings/game.json': JSON.stringify({
        title: 'Broken Mystery',
        entryChapterId: 'ch1',
        variables: {
          clues: [],
          clue_missing: false,
          clue_orphan: false,
          clue_herring: false,
        },
      }),
      'adv/characters/suspect.character.md': `---
id: suspect
name: Suspect
attributes:
  template: mystery
  ai:
    visibility: public
  mystery:
    secret: Took the key at 10pm
    motive: Debt
    alibi: Claims to be asleep
    clues:
      - clue_forgotten
      - clue_conflict
    redHerrings:
      - clue_conflict
      - clue_herring
---
`,
      'adv/chapters/ch1/01.adv.md': `## Start {#start}

\`\`\`yaml
type: actions
actions:
  - type: variables/set
    key: clue_orphan
    value: true
  - type: variables/set
    key: clue_herring
    value: true
\`\`\`

- [Accuse with missing clue](#finale)

  \`\`\`yaml
  when: clue_missing == true
  \`\`\`

- [Accuse with red herring](#finale)

  \`\`\`yaml
  when: clue_herring == true
  \`\`\`

- [Wait](#finale)

## Finale {#finale}

\`\`\`yaml
type: end
\`\`\`
`,
    })

    expect(result.detected).toBe(true)
    const codes = result.diagnostics.map(d => d.code)
    expect(codes).toContain('ADV_MYSTERY_CLUE_DUPLICATE_CONFLICT')
    expect(codes).toContain('ADV_MYSTERY_GM_SECRET_EXPOSED')
    expect(codes).toContain('ADV_MYSTERY_UNOBTAINABLE_CLUE')
    expect(codes).toContain('ADV_MYSTERY_UNUSED_DECLARED_CLUE')
    expect(codes).toContain('ADV_MYSTERY_UNREFERENCED_CLUE')
    expect(codes).toContain('ADV_MYSTERY_RED_HERRING_REQUIRED')
  })

  it('passes cleanly when declared, granted, and checked clues form a closed loop', async () => {
    const result = await analyzeFiles({
      'adv.config.json': '{"format":"adv-md","root":"./adv"}',
      'adv/settings/game.json': JSON.stringify({
        title: 'Closed Loop Mystery',
        entryChapterId: 'ch1',
        variables: { clues: [], clue_key: false },
      }),
      'adv/characters/butler.character.md': `---
id: butler
name: Butler
attributes:
  template: mystery
  ai:
    visibility: gm-only
  mystery:
    secret: Hid the key
    alibi: In the kitchen
    clues:
      - clue_key
    redHerrings:
      - clue_note
---
`,
      'adv/chapters/ch1/01.adv.md': `## Start {#start}

\`\`\`yaml
type: actions
actions:
  - type: variables/set
    key: clue_key
    value: true
  - type: variables/push-unique
    key: clues
    value: clue_key
\`\`\`

- [Solve case](#finale)

  \`\`\`yaml
  when: clue_key == true
  \`\`\`

## Finale {#finale}

\`\`\`yaml
type: end
\`\`\`
`,
    })

    expect(result.detected).toBe(true)
    expect(result.diagnostics).toEqual([])
  })

  it('recognizes variables/toggle and positive variables/increment as clue flag grants', async () => {
    const result = await analyzeFiles({
      'adv.config.json': '{"format":"adv-md","root":"./adv"}',
      'adv/settings/game.json': JSON.stringify({
        title: 'Toggle Mystery',
        entryChapterId: 'ch1',
        variables: { clue_key: false, clue_count: 0 },
      }),
      'adv/chapters/ch1/01.adv.md': `## Start {#start}

\`\`\`yaml
type: actions
actions:
  - type: variables/toggle
    key: clue_key
  - type: variables/increment
    key: clue_count
    by: 1
\`\`\`

- [Unlock](#finale)

  \`\`\`yaml
  when: clue_key == true && clue_count > 0
  \`\`\`

## Finale {#finale}

\`\`\`yaml
type: end
\`\`\`
`,
    })
    expect(result.detected).toBe(true)
    expect(result.diagnostics).toEqual([])
  })

  it('distinguishes inventory pushes from independent boolean flag paths and respects negative checks', async () => {
    const result = await analyzeFiles({
      'adv.config.json': '{"format":"adv-md","root":"./adv"}',
      'adv/settings/game.json': JSON.stringify({
        title: 'Inventory vs Flag Mystery',
        entryChapterId: 'ch1',
        variables: { clues: [], clue_key: false, clue_absent: false },
      }),
      'adv/chapters/ch1/01.adv.md': `## Start {#start}

\`\`\`yaml
type: actions
actions:
  - type: variables/push-unique
    key: clues
    value: clue_key
\`\`\`

- [Requires boolean flag](#finale)

  \`\`\`yaml
  when: clue_key == true
  \`\`\`

- [Still investigating](#finale)

  \`\`\`yaml
  when: clue_absent == false
  \`\`\`

## Finale {#finale}

\`\`\`yaml
type: end
\`\`\`
`,
    })
    const errors = result.diagnostics.filter(d => d.code === 'ADV_MYSTERY_UNOBTAINABLE_CLUE')
    expect(errors.map(d => d.clueId)).toEqual(['clue_key'])
  })

  it('allows zero-satisfied comparisons, preserves case-sensitive flag paths, matches nested clues.* with dossiers, and handles malformed metadata', async () => {
    const zeroResult = await analyzeFiles({
      'adv.config.json': '{"format":"adv-md","root":"./adv"}',
      'adv/settings/game.json': JSON.stringify({
        title: 'Zero Comparison Mystery',
        entryChapterId: 'ch1',
        variables: { clue_count: 0, clue_key: true, clue_Key: false, clues: { note: true } },
      }),
      'adv/characters/suspect.character.md': `---
id: suspect
name: Suspect
attributes:
  template: mystery
  mystery:
    clues:
      - note
      - 123
---
`,
      'adv/chapters/ch1/01.adv.md': `## Start {#start}

- [Always open at zero](#finale)

  \`\`\`yaml
  when: clue_count >= 0 && clue_count < 2
  \`\`\`

- [Case-sensitive missing flag](#finale)

  \`\`\`yaml
  when: clue_Key == true
  \`\`\`

- [Use nested clue](#finale)

  \`\`\`yaml
  when: clues.note == true
  \`\`\`

## Finale {#finale}

\`\`\`yaml
type: end
\`\`\`
`,
    })
    const errors = zeroResult.diagnostics.filter(d => d.code === 'ADV_MYSTERY_UNOBTAINABLE_CLUE')
    expect(errors.map(d => d.clueId)).toEqual(['clue_Key'])
    expect(zeroResult.diagnostics.some(d => d.code === 'ADV_MYSTERY_UNUSED_DECLARED_CLUE' && d.clueId === 'note')).toBe(false)
  })
})
