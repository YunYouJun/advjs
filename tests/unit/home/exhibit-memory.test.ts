// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearExhibitMemory,
  EXHIBIT_MEMORY_KEY,
  hydrateExhibitMemory,
  markCaseClosed,
  markUmbrellaReturned,
  useExhibitMemory,
} from '../../../docs/.vitepress/theme/composables/exhibit-memory'

describe('exhibit-memory', () => {
  beforeEach(() => {
    window.localStorage.clear()
    clearExhibitMemory()
  })

  it('starts empty with yunleUnlocked false', () => {
    const { memory, yunleUnlocked, hasAnyMemory } = useExhibitMemory()
    expect(memory.umbrellaReturned).toBe(false)
    expect(memory.caseClosed).toBe(false)
    expect(yunleUnlocked.value).toBe(false)
    expect(hasAnyMemory.value).toBe(false)
  })

  it('persists umbrellaReturned without unlocking yunle', () => {
    const { memory, yunleUnlocked, hasAnyMemory } = useExhibitMemory()
    markUmbrellaReturned()
    expect(memory.umbrellaReturned).toBe(true)
    expect(memory.caseClosed).toBe(false)
    expect(hasAnyMemory.value).toBe(true)
    expect(yunleUnlocked.value).toBe(false)
    expect(JSON.parse(window.localStorage.getItem(EXHIBIT_MEMORY_KEY)!)).toEqual({
      umbrellaReturned: true,
      caseClosed: false,
    })
  })

  it('unlocks yunle only after both umbrellaReturned and caseClosed are true', () => {
    const { memory, yunleUnlocked } = useExhibitMemory()
    markCaseClosed()
    expect(memory.caseClosed).toBe(true)
    expect(yunleUnlocked.value).toBe(false)
    markUmbrellaReturned()
    expect(yunleUnlocked.value).toBe(true)
    expect(JSON.parse(window.localStorage.getItem(EXHIBIT_MEMORY_KEY)!)).toEqual({
      umbrellaReturned: true,
      caseClosed: true,
    })
  })

  it('hydrates valid JSON and ignores malformed payloads', () => {
    window.localStorage.setItem(EXHIBIT_MEMORY_KEY, JSON.stringify({ umbrellaReturned: true, caseClosed: 'yes' }))
    expect(hydrateExhibitMemory()).toEqual({ umbrellaReturned: true, caseClosed: false })

    window.localStorage.setItem(EXHIBIT_MEMORY_KEY, '{broken json')
    expect(hydrateExhibitMemory()).toEqual({ umbrellaReturned: false, caseClosed: false })
  })

  it('clears reactive state and removes the storage key', () => {
    const { memory, yunleUnlocked, hasAnyMemory } = useExhibitMemory()
    markUmbrellaReturned()
    markCaseClosed()
    expect(yunleUnlocked.value).toBe(true)

    clearExhibitMemory()
    expect(memory.umbrellaReturned).toBe(false)
    expect(memory.caseClosed).toBe(false)
    expect(hasAnyMemory.value).toBe(false)
    expect(yunleUnlocked.value).toBe(false)
    expect(window.localStorage.getItem(EXHIBIT_MEMORY_KEY)).toBeNull()
  })
})
