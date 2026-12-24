import type { RuntimeAddress, RuntimeChoice, RuntimeState } from '@advjs/types'
import type { Story } from '../components/home/data/skins'
import { computed, onMounted, ref, shallowRef } from 'vue'
import { createAdvRuntime, runtimeAddressKey, runtimeConditionMatches } from '../../../../packages/core/src/runtime/headless'

export type Exhibit = Omit<Story, 'id'>
export interface ExhibitView {
  script: Exhibit
  state: RuntimeState
  lineKey: string
  trail: string[]
}

export interface UseExhibitOptions {
  sharedVariables?: () => Record<string, boolean | number | string | null>
}

/** Each stop in these short scripts presents its line and the following choices together. */
export function useExhibit(script: Exhibit, options?: UseExhibitOptions) {
  const { program, variables } = script
  const createRuntime = () => createAdvRuntime({
    program,
    initialVariables: { ...variables, ...options?.sharedVariables?.() },
    maxCheckpoints: 0,
    maxTraceEntries: 0,
  })
  let runtime = createRuntime()
  const state = shallowRef(runtime.state)
  const trail = ref<string[]>([])
  const line = ref('')
  const lineKey = ref('')
  const busy = ref(false)
  const nodeAt = ({ chapterId, nodeId }: RuntimeAddress) => program.chapters[chapterId].nodes[nodeId]
  const location = shallowRef(nodeAt(program.entry))

  const choices = computed(() => {
    const { cursor, variables, status } = state.value
    if (status !== 'waiting-choice')
      return []
    // runtime.current omits locked choices. The desk also needs their positions.
    const options = nodeAt(cursor).data!.options as unknown as RuntimeChoice[]
    return options.map(({ id, label, target, when }) => ({
      id,
      label,
      target: typeof target === 'string' ? { chapterId: cursor.chapterId, nodeId: target } : target!,
      locked: !runtimeConditionMatches(when, variables),
    }))
  })

  async function play(choice?: typeof choices.value[number]) {
    if (busy.value || choice?.locked)
      return
    busy.value = true
    try {
      if (!choice && state.value.status !== 'idle')
        runtime = createRuntime()
      const destination = choice?.target ?? program.entry
      const update = choice ? await runtime.choose(choice.id) : await runtime.start()
      const current = nodeAt(update.state.cursor)
      line.value = String(current.data?.text ?? '')
      lineKey.value = runtimeAddressKey(update.state.cursor)
      location.value = nodeAt(destination)
      trail.value = [...(choice ? trail.value : []), destination.nodeId].slice(-50)
      state.value = current.kind === 'narration' || current.kind === 'dialog'
        ? (await runtime.next()).state
        : update.state
    }
    finally {
      busy.value = false
    }
  }

  function reset() {
    return play()
  }

  onMounted(reset)
  return { state, trail, lineKey, location, line, choices, busy, choose: play, reset }
}
