export type PlayerSettingValue = string | boolean | number
export type PlayerPreferences = Record<string, PlayerSettingValue>

export const gameSettingIcons = ['hint', 'difficulty', 'shake', 'controller', 'music', 'audio', 'text', 'motion'] as const
export type GameSettingIcon = typeof gameSettingIcons[number]

export type PlayerSettingField = { key: string, label: string, component?: string, icon?: GameSettingIcon } & (
  | { type: 'select', options: { value: string, label: string }[] }
  | { type: 'slider', min: number, max: number, step: number }
  | { type: 'toggle' }
)

export interface PlayerSettingsSection {
  id: string
  title: string
  items: PlayerSettingField[]
}

export interface PlayerSettingsSnapshot {
  sections: PlayerSettingsSection[]
  values: PlayerPreferences
}

/** Author-facing declarations. Labels are resolved before crossing the host bridge. */
export type GameSettingText = string | Partial<Record<'zh-CN' | 'zh' | 'en' | 'ja', string>>

export type GameSettingDeclaration = {
  key: string
  label: GameSettingText
  icon?: GameSettingIcon
  /** Registered Web renderer. The underlying type remains the portable fallback. */
  component?: string
  visibleWhen?: { key: string, equals: PlayerSettingValue }
  /** Allow sharing this key across games when the player saves global preferences. */
  global?: boolean
} & (
  | { type: 'toggle', default: boolean }
  | { type: 'select', default: string, options: { value: string, label: GameSettingText }[] }
  | { type: 'slider', default: number, min: number, max: number, step: number }
)

export interface GameSettingsConfig {
  renderer?: 'auto' | 'web' | 'custom'
  sections?: { id?: string, title: GameSettingText, items: GameSettingDeclaration[] }[]
}
