import { computed, onBeforeUnmount, onMounted, reactive, readonly } from 'vue'

export const EXHIBIT_MEMORY_KEY = 'advjs:exhibit-memory:v1'

export interface ExhibitMemory {
  umbrellaReturned: boolean
  caseClosed: boolean
}

const state = reactive<ExhibitMemory>({
  umbrellaReturned: false,
  caseClosed: false,
})

function parseMemory(raw: string | null): ExhibitMemory {
  if (!raw)
    return { umbrellaReturned: false, caseClosed: false }
  try {
    const parsed = JSON.parse(raw) as Partial<ExhibitMemory> | null
    return {
      umbrellaReturned: parsed?.umbrellaReturned === true,
      caseClosed: parsed?.caseClosed === true,
    }
  }
  catch {
    return { umbrellaReturned: false, caseClosed: false }
  }
}

export function hydrateExhibitMemory(): ExhibitMemory {
  if (typeof window === 'undefined')
    return { umbrellaReturned: state.umbrellaReturned, caseClosed: state.caseClosed }
  try {
    const next = parseMemory(window.localStorage.getItem(EXHIBIT_MEMORY_KEY))
    state.umbrellaReturned = next.umbrellaReturned
    state.caseClosed = next.caseClosed
  }
  catch {
    // Ignore storage access failures in private browsing or restricted sandboxes.
  }
  return { umbrellaReturned: state.umbrellaReturned, caseClosed: state.caseClosed }
}

function persist() {
  if (typeof window === 'undefined')
    return
  try {
    if (!state.umbrellaReturned && !state.caseClosed) {
      window.localStorage.removeItem(EXHIBIT_MEMORY_KEY)
      return
    }
    window.localStorage.setItem(EXHIBIT_MEMORY_KEY, JSON.stringify({
      umbrellaReturned: state.umbrellaReturned,
      caseClosed: state.caseClosed,
    }))
  }
  catch {
    // Ignore storage quota or access errors.
  }
}

export function markUmbrellaReturned() {
  if (state.umbrellaReturned)
    return
  state.umbrellaReturned = true
  persist()
}

export function markCaseClosed() {
  if (state.caseClosed)
    return
  state.caseClosed = true
  persist()
}

export function clearExhibitMemory() {
  state.umbrellaReturned = false
  state.caseClosed = false
  persist()
}

let mounts = 0
function handleStorage(event: StorageEvent) {
  if (event.key === EXHIBIT_MEMORY_KEY || event.key === null)
    hydrateExhibitMemory()
}

const yunleUnlocked = computed(() => state.umbrellaReturned && state.caseClosed)
const hasAnyMemory = computed(() => state.umbrellaReturned || state.caseClosed)

export function useExhibitMemory() {
  onMounted(() => {
    hydrateExhibitMemory()
    if (mounts === 0)
      window.addEventListener('storage', handleStorage)
    mounts += 1
  })
  onBeforeUnmount(() => {
    mounts = Math.max(0, mounts - 1)
    if (mounts === 0 && typeof window !== 'undefined')
      window.removeEventListener('storage', handleStorage)
  })
  return {
    memory: readonly(state),
    yunleUnlocked,
    hasAnyMemory,
    markUmbrellaReturned,
    markCaseClosed,
    clearExhibitMemory,
    hydrateExhibitMemory,
  }
}
