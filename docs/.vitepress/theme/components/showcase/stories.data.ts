import type { SourceLines } from '../home/data/source-roles'
import { fileURLToPath } from 'node:url'
import { loadStorySources } from '../home/data/story-sources'

declare const data: Record<string, Record<string, SourceLines>>
export { data }

export default {
  watch: ['./stories/*/**/*.adv.md', '../home/data/stories/lost-and-found/**/*.adv.md', '../../../../../packages/parser/syntaxes/*.json'],
  load() {
    return loadStorySources({
      'lost-and-found': fileURLToPath(new URL('../home/data/stories/lost-and-found/', import.meta.url)),
      'dossier': fileURLToPath(new URL('./stories/dossier/', import.meta.url)),
      'same-room': fileURLToPath(new URL('./stories/same-room/', import.meta.url)),
    }, true)
  },
}
