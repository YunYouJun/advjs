import type {
  CameraShakeIntensity,
  RuntimeStageCameraState,
  RuntimeStageFxState,
} from '@advjs/types'
import type { MotionPreference } from '../stores/settings/types'

export interface StageFxMotionOptions {
  durationMs?: number
  motion?: MotionPreference
}

export interface StageCameraMotionOptions extends StageFxMotionOptions {
  easing?: string
}

export interface ResolvedStageFxStyle {
  filter?: string
  tint?: string
  vignetteOpacity: number
  transitionDurationMs: number
}

export interface ResolvedStageCameraStyle {
  transform: string
  transition: string
  transitionDurationMs: number
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value))
    return min
  return Math.min(max, Math.max(min, value))
}

function round(value: number, digits = 3): string {
  return Number(value.toFixed(digits)).toString()
}

export function resolveTransitionDurationMs(
  durationMs: number | undefined,
  fallbackMs: number,
  motion: MotionPreference = 'full',
): number {
  if (motion === 'none')
    return 0
  const base = durationMs !== undefined ? clamp(durationMs, 0, 60_000) : fallbackMs
  return motion === 'reduced' ? Math.min(base, 140) : base
}

export function resolveStageFxStyle(
  fx: RuntimeStageFxState | undefined,
  options: StageFxMotionOptions = {},
): ResolvedStageFxStyle {
  const transitionDurationMs = resolveTransitionDurationMs(options.durationMs, 420, options.motion)
  if (!fx || fx.preset === 'none') {
    return { vignetteOpacity: 0, transitionDurationMs }
  }

  const intensity = clamp(fx.intensity ?? 1, 0, 1)
  let filter: string | undefined
  let tint: string | undefined
  let defaultVignette = 0

  switch (fx.preset) {
    case 'grayscale':
      filter = `grayscale(${round(intensity)})`
      break
    case 'sepia':
      filter = `sepia(${round(0.85 * intensity)}) contrast(${round(1 + 0.06 * intensity)})`
      break
    case 'noir':
      filter = `grayscale(${round(intensity)}) contrast(${round(1 + 0.32 * intensity)}) brightness(${round(1 - 0.1 * intensity)})`
      defaultVignette = 0.45 * intensity
      break
    case 'sunset':
      filter = `sepia(${round(0.28 * intensity)}) saturate(${round(1 + 0.35 * intensity)}) brightness(${round(1 - 0.04 * intensity)})`
      tint = `rgb(255 128 64 / ${round(0.18 * intensity)})`
      break
    case 'night':
      filter = `brightness(${round(1 - 0.28 * intensity)}) contrast(${round(1 + 0.1 * intensity)}) saturate(${round(1 - 0.2 * intensity)})`
      tint = `rgb(24 44 96 / ${round(0.28 * intensity)})`
      defaultVignette = 0.35 * intensity
      break
    case 'dreamy':
      filter = `brightness(${round(1 + 0.08 * intensity)}) saturate(${round(1 + 0.12 * intensity)}) contrast(${round(1 - 0.08 * intensity)}) blur(${round(1.2 * intensity, 2)}px)`
      tint = `rgb(255 224 245 / ${round(0.12 * intensity)})`
      break
    case 'cold':
      filter = `saturate(${round(1 - 0.18 * intensity)}) brightness(${round(1 - 0.04 * intensity)}) hue-rotate(${round(-10 * intensity, 1)}deg)`
      tint = `rgb(96 168 255 / ${round(0.14 * intensity)})`
      break
    case 'warm':
      filter = `sepia(${round(0.16 * intensity)}) saturate(${round(1 + 0.18 * intensity)})`
      tint = `rgb(255 196 128 / ${round(0.12 * intensity)})`
      break
    case 'retro':
      filter = `sepia(${round(0.35 * intensity)}) contrast(${round(1 + 0.08 * intensity)}) saturate(${round(1 - 0.15 * intensity)})`
      tint = `rgb(180 140 90 / ${round(0.08 * intensity)})`
      defaultVignette = 0.28 * intensity
      break
    case 'blur':
      filter = `blur(${round(4 * intensity, 2)}px)`
      break
  }

  const vignetteOpacity = fx.vignette !== undefined
    ? clamp(fx.vignette, 0, 1)
    : defaultVignette

  return {
    ...(filter ? { filter } : {}),
    ...(tint ? { tint } : {}),
    vignetteOpacity,
    transitionDurationMs,
  }
}

export function resolveStageCameraStyle(
  camera: RuntimeStageCameraState | undefined,
  options: StageCameraMotionOptions = {},
): ResolvedStageCameraStyle {
  const transitionDurationMs = resolveTransitionDurationMs(options.durationMs, 500, options.motion)
  const easing = options.easing?.trim() || 'cubic-bezier(0.22, 1, 0.36, 1)'
  const zoom = clamp(camera?.zoom ?? 1, 0.5, 3)
  const panX = clamp(camera?.panX ?? 0, -50, 50)
  const panY = clamp(camera?.panY ?? 0, -50, 50)
  const isNeutral = zoom === 1 && panX === 0 && panY === 0
  return {
    transform: isNeutral ? 'none' : `translate3d(${round(panX, 2)}%, ${round(panY, 2)}%, 0) scale(${round(zoom)})`,
    transition: transitionDurationMs > 0 ? `transform ${transitionDurationMs}ms ${easing}` : 'none',
    transitionDurationMs,
  }
}

export function resolveCameraShakeAmplitude(intensity: CameraShakeIntensity | undefined): number {
  switch (intensity) {
    case 'soft':
      return 4
    case 'hard':
      return 16
    case 'medium':
    default:
      return 9
  }
}
