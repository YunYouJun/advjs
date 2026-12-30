import type { AdvGameConfig, RuntimeState } from '@advjs/types'
import type { AdvPresentationResources } from '../../../packages/client/runtime/effects'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { applyRuntimePresentationEffects, syncRuntimePresentation } from '../../../packages/client/runtime/effects'

function resources(): AdvPresentationResources {
  return {
    charactersMap: new Map(),
    tachiesMapRef: ref(new Map()),
    backgroundCueRef: ref(),
    cgCueRef: ref(),
    transitionCueRef: ref(),
    tachieCueRef: ref(),
  }
}

const state: RuntimeState = {
  status: 'playing',
  cursor: { chapterId: 'one', nodeId: 'line' },
  variables: {},
  stage: {
    background: 'night',
    audio: { bgm: { assetId: 'theme' }, ambience: {} },
    cg: 'memory',
    tachies: { hero: { status: 'smile' } },
  },
  choices: [],
  visited: [],
}

describe('runtime presentation history synchronization', () => {
  it('replaces portraits by stable ID and restores the previous expression on rewind', () => {
    const presentation = resources()
    const config = {
      characters: [
        { id: 'hero', name: '林' },
        { id: 'guest', name: '汐', aliases: ['阿汐'] },
      ],
    } as unknown as AdvGameConfig
    const next = { ...state, stage: { ...state.stage, tachies: { 阿汐: { status: 'surprised' } } } }

    syncRuntimePresentation(state, config, presentation)
    syncRuntimePresentation(next, config, presentation)
    applyRuntimePresentationEffects(
      [{ type: 'stage.tachie', payload: { exit: ['林'], enter: '阿汐' } }],
      next,
      presentation,
      config,
    )
    expect([...presentation.tachiesMapRef.value]).toEqual([['guest', { status: 'surprised' }]])
    expect(presentation.tachieCueRef.value?.value).toMatchObject({
      exit: [{ name: 'hero' }],
      enter: [{ name: 'guest' }],
    })

    syncRuntimePresentation(state, config, presentation)
    applyRuntimePresentationEffects([{ type: 'runtime.back' }], state, presentation, config)
    expect([...presentation.tachiesMapRef.value]).toEqual([['hero', { status: 'smile' }]])
    expect(presentation.tachieCueRef.value?.value).toMatchObject({
      enter: [{ name: 'hero' }],
      instant: true,
    })
  })

  it('restores final stage state without replaying authored cues', () => {
    const presentation = resources()
    const gallery = { unlock: vi.fn() }

    applyRuntimePresentationEffects(
      [{ type: 'runtime.back' }],
      state,
      presentation,
      { characters: [] } as unknown as AdvGameConfig,
      gallery as never,
    )

    expect(presentation.backgroundCueRef.value?.value).toEqual({ url: 'night', transition: 'cut' })
    expect(presentation.cgCueRef.value?.value).toEqual({
      id: 'memory',
      action: 'show',
      unlock: false,
      transition: 'cut',
    })
    expect(presentation.transitionCueRef.value?.value).toEqual({ name: 'cut', duration: 0 })
    expect(presentation.tachieCueRef.value?.value).toMatchObject({ instant: true })
    expect(gallery.unlock).not.toHaveBeenCalled()
  })
})
