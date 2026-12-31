import type { SkinId } from './skin-ids'

export * from '../../../../../../demo/shared-stories'
export * from './skin-ids'

/** Carry a motif from the ending into the next short story. */
export function nextStory(skin: SkinId, ending?: string): SkinId {
  switch (skin) {
    case 'tram':
      if (ending === 'observatory')
        return 'scifi'
      return ending === 'sea' ? 'fantasy' : 'romance'
    case 'romance': return 'book'
    case 'book': return ending === 'knock' ? 'scifi' : 'life'
    case 'life': return 'fantasy'
    case 'fantasy': return 'scifi'
    case 'scifi': return 'tram'
  }
}
