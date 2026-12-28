import type { AdvCharacter, RuntimeNode, RuntimeProgram, RuntimeState } from '@advjs/types'
import type { TachieState } from '../utils'
import { getCharacter } from '@advjs/core'

/** Use the same canonical speaker for the name, avatar, spotlight and mouth animation. */
export function dialogueSpeaker(characters: AdvCharacter[], node?: RuntimeNode) {
  if (node?.kind !== 'dialog')
    return
  const id = typeof node.data?.speakerId === 'string' ? node.data.speakerId : ''
  const name = typeof node.data?.character === 'string' ? node.data.character : ''
  if (id === 'narrator')
    return
  const key = id || name
  return characters.find(character => character.id === key)
    ?? getCharacter(characters, key)
    ?? (name && name !== key ? getCharacter(characters, name) : undefined)
}

function authoredStage(state: Readonly<RuntimeState>, program: RuntimeProgram) {
  const chapter = program.chapters[state.cursor.chapterId]
  if (!chapter)
    return false
  // An explicit exit leaves an empty stage. Only commands actually reached
  // on this route take ownership, including after rewind and save restoration.
  const prefix = `${chapter.id}#`
  return state.visited.some((address) => {
    if (!address.startsWith(prefix))
      return false
    const node = chapter.nodes[address.slice(prefix.length)]
    const operations = node?.data?.operations
    return node?.kind === 'effects' && Array.isArray(operations) && operations.some(value =>
      value && typeof value === 'object' && !Array.isArray(value) && value.type === 'tachie')
  })
}

/** The presentation map is ephemeral. Never write an inferred sprite into the runtime or save. */
export function projectDialogueTachies(
  state: Readonly<RuntimeState>,
  characters: AdvCharacter[],
  node?: RuntimeNode,
  program?: RuntimeProgram,
): Map<string, TachieState> {
  const speaker = dialogueSpeaker(characters, node)
  const expression = typeof node?.data?.status === 'string' ? node.data.status.trim() : ''
  const tachies = new Map<string, TachieState>()
  for (const [name, tachie] of Object.entries(state.stage.tachies)) {
    const character = getCharacter(characters, name)
    const value = structuredClone(tachie)
    if (!value.status && character && speaker?.id === character.id && character.tachies?.[expression]?.src)
      value.status = expression
    tachies.set(character?.id ?? name, value)
  }
  if (tachies.size || !speaker?.tachies || state.stage.cg || state.status !== 'playing' || !program)
    return tachies
  const status = expression && speaker.tachies[expression]?.src ? expression : 'default'
  const src = speaker.tachies[status]?.src
  if (src && !/\.(?:json|vrm)(?:[?#]|$)/iu.test(src) && !authoredStage(state, program))
    tachies.set(speaker.id, { status, position: 'center', automatic: true })
  return tachies
}
