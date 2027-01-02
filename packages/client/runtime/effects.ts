import type {
  AdvCharacter,
  AdvGameConfig,
  CameraAction,
  CameraFlashColor,
  CameraShakeIntensity,
  JsonObject,
  RuntimeEffect,
  RuntimeNode,
  RuntimeProgram,
  RuntimeState,
  SceneTransition,
  StageFxPreset,
  TachieMotion,
} from '@advjs/types'
import type { ref } from 'vue'
import type {
  BackgroundPresentation,
  CameraFlashPresentation,
  CameraPresentation,
  CameraShakePresentation,
  CgPresentation,
  PresentationCue,
  ReadingPresentation,
  StageFxPresentation,
  TachiePresentation,
  TachieState,
  TransitionPresentation,
} from '../utils'
import type { RuntimeGalleryController } from './gallery'
import { getCharacter } from '@advjs/core'
import { projectDialogueTachies } from './dialogue-speaker'

export interface AdvPresentationResources {
  charactersMap: Map<string, AdvCharacter>
  tachiesMapRef: ReturnType<typeof ref<Map<string, TachieState>>>
  backgroundCueRef: ReturnType<typeof ref<PresentationCue<BackgroundPresentation> | undefined>>
  cgCueRef: ReturnType<typeof ref<PresentationCue<CgPresentation> | undefined>>
  transitionCueRef: ReturnType<typeof ref<PresentationCue<TransitionPresentation> | undefined>>
  tachieCueRef: ReturnType<typeof ref<PresentationCue<TachiePresentation> | undefined>>
  stageFxCueRef?: ReturnType<typeof ref<PresentationCue<StageFxPresentation> | undefined>>
  cameraCueRef?: ReturnType<typeof ref<PresentationCue<CameraPresentation> | undefined>>
  cameraShakeCueRef?: ReturnType<typeof ref<PresentationCue<CameraShakePresentation> | undefined>>
  cameraFlashCueRef?: ReturnType<typeof ref<PresentationCue<CameraFlashPresentation> | undefined>>
  readingCueRef?: ReturnType<typeof ref<PresentationCue<ReadingPresentation> | undefined>>
}

function record(value: unknown): JsonObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonObject
    : undefined
}

function nextCue<T>(current: PresentationCue<T> | undefined, value: T): PresentationCue<T> {
  return { sequence: (current?.sequence ?? 0) + 1, value }
}

function sceneTransition(value: unknown): SceneTransition | undefined {
  if (typeof value === 'string')
    return value as SceneTransition
  const data = record(value)
  if (!data || typeof data.name !== 'string')
    return undefined
  return {
    name: data.name as never,
    ...(typeof data.duration === 'number' ? { duration: data.duration } : {}),
    ...(typeof data.easing === 'string' ? { easing: data.easing } : {}),
  }
}

function characterId(gameConfig: Readonly<AdvGameConfig>, name: string): string {
  return getCharacter(gameConfig.characters, name)?.id ?? name
}

export function syncRuntimePresentation(
  state: Readonly<RuntimeState>,
  gameConfig: Readonly<AdvGameConfig>,
  resources: AdvPresentationResources,
  current?: RuntimeNode,
  program?: RuntimeProgram,
): void {
  resources.tachiesMapRef.value = projectDialogueTachies(state, gameConfig.characters, current, program)
}

export function applyRuntimePresentationEffects(
  effects: readonly RuntimeEffect[],
  state: Readonly<RuntimeState>,
  resources: AdvPresentationResources,
  gameConfig: Readonly<AdvGameConfig>,
  gallery?: RuntimeGalleryController,
): void {
  const historyNavigation = effects.some(effect => (
    effect.type === 'runtime.back'
    || effect.type === 'runtime.forward'
    || effect.type === 'runtime.restore'
  ))
  if (historyNavigation) {
    resources.backgroundCueRef.value = nextCue(resources.backgroundCueRef.value, {
      url: state.stage.background,
      transition: 'cut',
    })
    resources.cgCueRef.value = nextCue(resources.cgCueRef.value, {
      id: state.stage.cg,
      action: state.stage.cg ? 'show' : 'hide',
      unlock: false,
      transition: 'cut',
    })
    resources.transitionCueRef.value = nextCue(resources.transitionCueRef.value, {
      name: 'cut',
      duration: 0,
    })
    resources.tachieCueRef.value = nextCue(resources.tachieCueRef.value, {
      enter: Object.keys(state.stage.tachies).map(name => ({ name: characterId(gameConfig, name) })),
      exit: [],
      instant: true,
    })
    if (resources.stageFxCueRef) {
      resources.stageFxCueRef.value = nextCue(resources.stageFxCueRef.value, {
        preset: state.stage.fx?.preset ?? 'none',
        ...(state.stage.fx?.intensity !== undefined ? { intensity: state.stage.fx.intensity } : {}),
        ...(state.stage.fx?.vignette !== undefined ? { vignette: state.stage.fx.vignette } : {}),
        duration: 0,
        instant: true,
      })
    }
    if (resources.cameraCueRef) {
      resources.cameraCueRef.value = nextCue(resources.cameraCueRef.value, {
        action: state.stage.camera ? 'set' : 'reset',
        ...(state.stage.camera ? state.stage.camera : {}),
        duration: 0,
        instant: true,
      })
    }
    if (resources.cameraShakeCueRef) {
      resources.cameraShakeCueRef.value = nextCue(resources.cameraShakeCueRef.value, {
        instant: true,
      })
    }
    if (resources.cameraFlashCueRef) {
      resources.cameraFlashCueRef.value = nextCue(resources.cameraFlashCueRef.value, {
        instant: true,
      })
    }
    if (resources.readingCueRef) {
      resources.readingCueRef.value = nextCue(resources.readingCueRef.value, {
        action: state.stage.reading?.mode === 'nvl' ? 'enter' : 'exit',
        transition: 'cut',
        instant: true,
      })
    }
    return
  }

  // A restore is an instant cut for that update only.
  if (resources.tachieCueRef.value?.value.instant)
    resources.tachieCueRef.value = undefined
  for (const effect of effects) {
    const payload = record(effect.payload)
    if (!payload)
      continue

    if (effect.type === 'stage.background') {
      const url = typeof payload.url === 'string' ? payload.url : ''
      resources.backgroundCueRef.value = nextCue(resources.backgroundCueRef.value, {
        url,
        ...(sceneTransition(payload.transition) ? { transition: sceneTransition(payload.transition) } : {}),
      })
    }
    else if (effect.type === 'stage.cg') {
      const id = typeof payload.id === 'string' ? payload.id : ''
      const action = payload.action === 'hide' ? 'hide' : 'show'
      const cue: CgPresentation = {
        id,
        action,
        unlock: payload.unlock !== false,
        ...(sceneTransition(payload.transition) ? { transition: sceneTransition(payload.transition) } : {}),
      }
      resources.cgCueRef.value = nextCue(resources.cgCueRef.value, cue)
      if (action === 'show' && cue.unlock && id)
        gallery?.unlock(id)
    }
    else if (effect.type === 'stage.transition') {
      const cue: TransitionPresentation = {
        name: typeof payload.name === 'string' ? payload.name : 'crossfade',
        ...(typeof payload.duration === 'number' ? { duration: payload.duration } : {}),
        ...(typeof payload.easing === 'string' ? { easing: payload.easing } : {}),
      }
      resources.transitionCueRef.value = nextCue(resources.transitionCueRef.value, cue)
    }
    else if (effect.type === 'stage.tachie') {
      const enterValues = Array.isArray(payload.enter) ? payload.enter : [payload.enter]
      const exitValues = Array.isArray(payload.exit) ? payload.exit : []
      const cue: TachiePresentation = {
        enter: enterValues.flatMap((item) => {
          if (typeof item === 'string')
            return [{ name: characterId(gameConfig, item) }]
          const data = record(item)
          if (!data || typeof data.name !== 'string')
            return []
          return [{
            name: characterId(gameConfig, data.name),
            ...(typeof data.motion === 'string' ? { motion: data.motion as TachieMotion } : {}),
          }]
        }),
        exit: exitValues.flatMap((item) => {
          if (typeof item === 'string')
            return [{ name: characterId(gameConfig, item) }]
          const data = record(item)
          if (!data || typeof data.name !== 'string')
            return []
          return [{
            name: characterId(gameConfig, data.name),
            ...(typeof data.motion === 'string' ? { motion: data.motion as TachieMotion } : {}),
          }]
        }),
      }
      resources.tachieCueRef.value = nextCue(resources.tachieCueRef.value, cue)
    }
    else if (effect.type === 'stage.fx' && resources.stageFxCueRef) {
      const clear = payload.action === 'clear' || payload.preset === 'none'
      const cue: StageFxPresentation = {
        preset: clear
          ? 'none'
          : (typeof payload.preset === 'string' ? payload.preset as StageFxPreset : 'none'),
        ...(typeof payload.intensity === 'number' ? { intensity: payload.intensity } : {}),
        ...(typeof payload.vignette === 'number' ? { vignette: payload.vignette } : {}),
        ...(typeof payload.duration === 'number' ? { duration: payload.duration } : {}),
      }
      resources.stageFxCueRef.value = nextCue(resources.stageFxCueRef.value, cue)
    }
    else if (effect.type === 'stage.reading' && resources.readingCueRef) {
      resources.readingCueRef.value = nextCue(resources.readingCueRef.value, {
        action: typeof payload.action === 'string' ? payload.action : 'enter',
        ...(payload.transition === 'cut' || payload.transition === 'fade' ? { transition: payload.transition } : {}),
      })
    }
    else if (effect.type === 'stage.camera') {
      const action = typeof payload.action === 'string' ? payload.action as CameraAction : 'set'
      if (action === 'shake' && resources.cameraShakeCueRef) {
        resources.cameraShakeCueRef.value = nextCue(resources.cameraShakeCueRef.value, {
          ...(typeof payload.intensity === 'string' ? { intensity: payload.intensity as CameraShakeIntensity } : {}),
          ...(typeof payload.duration === 'number' ? { duration: payload.duration } : {}),
        })
      }
      else if (action === 'flash' && resources.cameraFlashCueRef) {
        resources.cameraFlashCueRef.value = nextCue(resources.cameraFlashCueRef.value, {
          ...(typeof payload.color === 'string' ? { color: payload.color as CameraFlashColor } : {}),
          ...(typeof payload.duration === 'number' ? { duration: payload.duration } : {}),
        })
      }
      else if (resources.cameraCueRef) {
        const cue: CameraPresentation = {
          action,
          ...(typeof payload.zoom === 'number' ? { zoom: payload.zoom } : {}),
          ...(typeof payload.panX === 'number' ? { panX: payload.panX } : {}),
          ...(typeof payload.panY === 'number' ? { panY: payload.panY } : {}),
          ...(typeof payload.duration === 'number' ? { duration: payload.duration } : {}),
          ...(typeof payload.easing === 'string' ? { easing: payload.easing } : {}),
          ...(typeof payload.intensity === 'string' ? { intensity: payload.intensity as CameraShakeIntensity } : {}),
          ...(typeof payload.color === 'string' ? { color: payload.color as CameraFlashColor } : {}),
        }
        resources.cameraCueRef.value = nextCue(resources.cameraCueRef.value, cue)
      }
    }
  }
}
