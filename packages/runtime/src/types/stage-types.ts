export type StageFxPreset
  = | 'none'
    | 'grayscale'
    | 'sepia'
    | 'noir'
    | 'sunset'
    | 'night'
    | 'dreamy'
    | 'cold'
    | 'warm'
    | 'retro'
    | 'blur'

export type TachiePosition = 'left' | 'center' | 'right' | number

export type ReadingMode = 'adv' | 'nvl'
export const READING_SURFACE_PRESETS = ['overlay', 'paper', 'letter', 'journal', 'terminal'] as const
export type ReadingSurfacePreset = typeof READING_SURFACE_PRESETS[number]
export const READING_ALIGNS = ['left', 'center'] as const
export type ReadingAlign = typeof READING_ALIGNS[number]
export const READING_CHOICE_STYLES = ['inline', 'overlay'] as const
export type ReadingChoiceStyle = typeof READING_CHOICE_STYLES[number]
export const READING_TRANSITIONS = ['cut', 'fade'] as const
export type ReadingTransition = typeof READING_TRANSITIONS[number]
export const READING_ACTIONS = ['enter', 'clear', 'page-break', 'divider', 'exit'] as const
export type ReadingAction = typeof READING_ACTIONS[number]

export const MAX_READING_ENTRIES = 64
export const MAX_READING_TITLE_LENGTH = 200

export type RuntimeChapterReadingConfig
  = | { mode: 'adv' }
    | {
      mode: 'nvl'
      surface?: ReadingSurfacePreset
      title?: string
      align?: ReadingAlign
      choiceStyle?: ReadingChoiceStyle
      echoChoice?: boolean
    }

export type RuntimeReadingEntry
  = | { kind: 'node', address: string }
    | { kind: 'choice', address: string, choiceId: string }
    | { kind: 'divider' }

export interface RuntimeReadingState {
  mode: 'nvl'
  surface?: ReadingSurfacePreset
  title?: string
  align?: ReadingAlign
  choiceStyle?: ReadingChoiceStyle
  echoChoice?: boolean
  entries: RuntimeReadingEntry[]
}
