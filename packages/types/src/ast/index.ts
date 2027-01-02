import type {
  ReadingAction,
  ReadingAlign,
  ReadingChoiceStyle,
  ReadingMode,
  ReadingSurfacePreset,
  ReadingTransition,
  RuntimeChapterReadingConfig,
  StageFxPreset,
  TachiePosition,
} from '@advjs/runtime'
import type * as MdAst from 'mdast'

export type {
  ReadingAction,
  ReadingAlign,
  ReadingChoiceStyle,
  ReadingMode,
  ReadingSurfacePreset,
  ReadingTransition,
  RuntimeChapterReadingConfig,
  StageFxPreset,
  TachiePosition,
}

type SourcePosition = NonNullable<MdAst.Root['position']>

export interface Node {
  type: string
  /** Stable author-defined node identifier. */
  id?: string
  /** Original Markdown source location. */
  position?: SourcePosition
}

export interface Unknown extends Node {
  type: 'unknown'
}

/**
 * 普通文本
 */
export interface Text extends Node {
  type: 'text'
  value: string
}

/** The inert Markdown subset allowed in player glossary explanations. */
export type GlossaryInline = { type: 'text' | 'inlineCode', value: string }
  | { type: 'emphasis' | 'strong', children: GlossaryInline[] }
export type GlossaryBlock = { type: 'paragraph', children: GlossaryInline[] }
  | { type: 'list', ordered: boolean, start?: number, children: Array<{ type: 'listItem', children: GlossaryBlock[] }> }
export type GlossaryContent = GlossaryBlock[]
export interface GlossaryDefinition {
  text: string
  content?: GlossaryContent
}

/** A player-visible footnote reference with a legacy plain-text fallback. */
export interface GlossaryReference extends Node {
  type: 'glossaryReference'
  identifier: string
  value: string
  /** Original label when Markdown escapes or entities affect the lookup key. */
  sourceLabel?: string
  definition?: string
  definitionContent?: GlossaryContent
}

export interface Background extends Node {
  type: 'background'
  /**
   * load from assets by name
   */
  name?: string
  /**
   * load by url
   */
  url?: string
  /** Optional transition used while replacing the previous background. */
  transition?: SceneTransition
}

export type SceneTransitionPreset
  = | 'cut'
    | 'crossfade'
    | 'fade'
    | 'dissolve'
    | 'wipe-left'
    | 'wipe-right'
    | 'rise'
    | 'flash-white'

export interface SceneTransitionOptions {
  name: SceneTransitionPreset
  duration?: number
  easing?: string
}

export type SceneTransition = SceneTransitionPreset | SceneTransitionOptions

export interface Transition extends Node, SceneTransitionOptions {
  type: 'transition'
}

export interface StageFx extends Node {
  type: 'fx'
  preset?: StageFxPreset
  action?: 'set' | 'clear'
  /** Effect strength from 0 to 1. Defaults to 1. */
  intensity?: number
  /** Optional edge vignette strength from 0 to 1. */
  vignette?: number
  /** Transition duration in milliseconds (0 to 60000). */
  duration?: number
}

export interface Bgm extends Node {
  type: 'bgm'
  action: 'set' | 'clear'
  /** Stable native Asset Catalog ID. Required for set. */
  asset?: string
  gain?: number
  /** Loop the selected track. Defaults to true. */
  loop?: boolean
  /** Cross-fade timing in milliseconds. */
  fade?: {
    in?: number
    out?: number
  }
}

export interface Ambience extends Omit<Bgm, 'type'> {
  type: 'ambience'
  slot: 'bed' | 'weather' | 'crowd' | 'detail'
}

export interface Sfx extends Node {
  type: 'sfx'
  action: 'play'
  asset: string
  gain?: number
  group?: string
  priority?: number
}

export interface Cg extends Node {
  type: 'cg'
  id?: string
  action?: 'show' | 'hide'
  unlock?: boolean
  transition?: SceneTransition
}

export interface Go extends Node {
  type: 'go'
  target: string
}

export interface Choice extends Node {
  type: 'choice'
  text: string
  /**
   * onClick
   * @default $adv.$nav.next()
   */
  do?: Code
  target?: string
}

export interface Choices extends Node {
  type: 'choices'
  /**
   * checked item
   */
  default?: string
  choices: Choice[]
}

/**
 * 人物信息
 */
export interface Character extends Node {
  type: 'character'
  name: string
  /**
   * status of character to adjust tachie
   * @default '' as 'default'
   */
  status?: string
}

/**
 * 人物对话（单次发言话语）
 */
export interface Words extends Node {
  type: 'words'
  text: string
}

/**
 * 文本可能被解析为会话
 */
export interface Dialog extends Node {
  type: 'dialog'
  /** Stable, author-owned dialogue identity, independent of node position. */
  lineId?: string
  /** Originating AdvScript syntax version when parsed under syntax: 2. */
  syntaxVersion?: 1 | 2
  character: Character
  children: PhrasingContent[]
}

export interface Paragraph extends Node {
  type: 'paragraph'
  children: (PhrasingContent | Dialog)[]
}

export interface Heading extends Node {
  type: 'heading'
  depth: number
  value: string
}

export interface SceneInfo extends Node {
  type: 'scene'
  /**
   * 地点
   */
  place: string
  /**
   * 时间
   */
  time: string
  /**
   * 内/外景
   */
  inOrOut: string
  /**
   * Resolved location id from adv/locations/{id}.md (optional, set by post-processing)
   */
  locationId?: string
}

export type InlineToneRole = 'accent' | 'muted' | 'whisper' | 'shout' | 'danger'
export type InlineSpeedRate = 'slow' | 'normal' | 'fast' | 'instant'

export type RuntimeInlineMark
  = | { type: 'strong' | 'em' | 'del' | 'code', start: number, end: number }
    | { type: 'ruby', start: number, end: number, annotation: string }
    | { type: 'tone', role: InlineToneRole, start: number, end: number }

export type RuntimeInlineCue
  = | { type: 'wait', at: number, durationMs: number }
    | { type: 'speed', at: number, rate: InlineSpeedRate }

/**
 * 旁白
 */
export interface Narration extends Node {
  type: 'narration'
  lineId?: string
  /** Originating AdvScript syntax version when parsed under syntax: 2. */
  syntaxVersion?: 1 | 2
  children: string[]
  /** Optional structured inline AST when syntax: 2 formatting or directives are present. */
  inline?: PhrasingContent[]
}

export interface Code extends Omit<MdAst.Code, 'value' | 'position'>, Node {
  type: 'code'
  value: CodeOperation[] | string | null
}

export interface CodeFunction extends Code {
  type: 'code'
  value: string
}

export type CameraAction = 'set' | 'reset' | 'clear' | 'shake' | 'flash'
export type CameraShakeIntensity = 'soft' | 'medium' | 'hard'
export type CameraFlashColor = 'white' | 'black' | 'red'

export interface Camera extends Node {
  type: 'camera'
  target?: {
    x: number
    y: number
    z: number
  }
  alpha?: number
  beta?: number
  radius?: number
  action?: CameraAction
  /** 2D stage zoom factor (0.5 to 3). */
  zoom?: number
  /** Horizontal stage pan percentage (-50 to 50). */
  panX?: number
  /** Vertical stage pan percentage (-50 to 50). */
  panY?: number
  /** Animation duration in milliseconds (0 to 60000). */
  duration?: number
  easing?: string
  /** One-shot shake intensity. */
  intensity?: CameraShakeIntensity
  /** One-shot flash color. */
  color?: CameraFlashColor
}

export interface Tachie extends Node {
  type: 'tachie'
  /**
   * enter character
   */
  enter: (TachieEnter | string)[] | TachieEnter | string
  /**
   * exit character
   */
  exit: (TachieExit | string)[]
}

export type TachieMotion = 'fade' | 'slide-left' | 'slide-right' | 'emphasis' | 'shake' | 'hop'

export interface TachieEnter {
  name: string
  status?: string
  position?: TachiePosition
  scale?: number
  mirror?: boolean
  motion?: TachieMotion
}

export interface TachieExit {
  name: string
  motion?: TachieMotion
}

// content

export interface Emphasis extends Node {
  type: 'emphasis'
  children: PhrasingContent[]
}

export interface Strong extends Node {
  type: 'strong'
  children: PhrasingContent[]
}

export interface Delete extends Node {
  type: 'delete'
  children: PhrasingContent[]
}

export interface InlineCode extends Node {
  type: 'inlineCode'
  value: string
}

export interface Ruby extends Node {
  type: 'ruby'
  value: string
  annotation: string
}

export interface InlineTone extends Node {
  type: 'tone'
  role: InlineToneRole
  children: PhrasingContent[]
}

export interface InlineWaitCue extends Node {
  type: 'waitCue'
  durationMs: number
}

export interface InlineSpeedCue extends Node {
  type: 'speedCue'
  rate: InlineSpeedRate
}

/** A physical Markdown line ending within a single spoken or written passage. */
export interface Break extends Node {
  type: 'break'
  value: '\n'
}

export interface Resource {
  url: string
  title?: string | null | undefined
}

export interface Link extends Node, Resource {
  type: 'link'
  children: PhrasingContent[]
}

export interface Image extends Node, Resource {
  type: 'image'
  alt?: string | null | undefined
}

export interface HTML extends Node {
  type: 'link'
  value: string
}

export interface PhrasingContentMap {
  text: Text
  break: Break
  glossaryReference: GlossaryReference
  emphasis: Emphasis
  strong: Strong
  delete: Delete
  inlineCode: InlineCode
  ruby: Ruby
  tone: InlineTone
  waitCue: InlineWaitCue
  speedCue: InlineSpeedCue
  html: HTML
  // image: Image
}

export type PhrasingContent = PhrasingContentMap[keyof PhrasingContentMap]

export interface Reading extends Node {
  type: 'reading'
  action?: ReadingAction
  mode?: ReadingMode
  surface?: ReadingSurfacePreset
  title?: string
  align?: ReadingAlign
  choiceStyle?: ReadingChoiceStyle
  echoChoice?: boolean
  keep?: boolean
  transition?: ReadingTransition
}

export type CodeOperation = Camera | StageFx | Tachie | Background | Bgm | Ambience | Sfx | Cg | Transition | Go | Reading
export type Item = Unknown | Paragraph | Narration | Character | Words | Text | SceneInfo | Dialog | Choices | Code | Heading

export type Child = Item
export type ChildWithMd = Item | MdAst.Content

export interface Root {
  type: 'adv-root'
  syntaxVersion?: 1 | 2
  reading?: RuntimeChapterReadingConfig
  glossaryDiagnostics?: Array<{ code: string, message: string, position?: SourcePosition, source?: 'glossary' }>
  inlineDiagnostics?: Array<{ code: string, message: string, position?: SourcePosition }>
  children: Child[]
  scene: Record<string, number>
  /**
   * global scripts functions
   */
  functions: Record<string, string>
}
