import type { LogLevel } from 'consola'
import type { AdvFeatureFlags, AdvThemeConfig } from '../types'
import type { AdvGameConfig } from './game'
import type { AdvAuthoringMusicConfig } from './music'
import type { AdvPlugin, AdvRuntimePluginReference } from './plugin'
import type { AdvAuthoringVoiceConfig } from './voice'

/**
 * 游戏应用级别的配置
 *
 * - 游戏内容位于 `game.config.ts` 中
 */
export interface AdvConfig<ThemeConfig = AdvThemeConfig> {
  settings?: AdvGameConfig['settings']
  /** Maximum retained rollback steps. Omit for full history, set 0 to disable rollback. */
  maxCheckpoints?: number
  /** Author-only voice and music services; excluded from player configuration and exports. */
  authoring?: { voice?: AdvAuthoringVoiceConfig, music?: AdvAuthoringMusicConfig }

  /** Optional project-level AdvScript parsing defaults. Chapter frontmatter overrides this. */
  advScript?: { syntax?: 1 | 2 }

  /** Stable project identity used by the project compiler and workspace. */
  id?: string

  /**
   * consola 日志级别 (浏览器控制台)
   *
   * use `LogLevels.debug` for debug
   * @default 'LogLevels.info'
   */
  logLevel: LogLevel
  /**
   * adv root
   *
   * @zh adv 根目录
   *
   * - `/<rootDir>/setups`
   * - `/<rootDir>/locales`
   * - `/<rootDir>/components`
   * - `/<rootDir>/layouts`
   * - `/<rootDir>/pages`
   * - `/<rootDir>/styles`
   */
  root?: string

  /**
   * 游戏解析格式
   *
   * - adv-md: 标准 .adv.md 项目格式
   * - fountain(markdown): 以 Markdown 文本编辑为核心体验的解析方式
   * - flow(json): 以节点编辑器为开发工作流的节点解析方式
   *
   * @default 'fountain'
   */
  format: 'adv-md' | 'fountain' | 'flow'

  remote?: boolean

  /**
   * Theme to use for the advjs
   *
   * @zh UI 主题
   * @default 'default'
   *
   * `pnpm add @advjs/theme-default`
   */
  theme: string

  /**
   * @zh 特性开关
   */
  features: AdvFeatureFlags

  /**
   * Development-only debugging tools.
   * Managed player previews can disable these regardless of project config.
   */
  devtools?: {
    /**
     * Enable the in-game Vue DevTools toolbar. Restart the dev server after changing.
     * @default false
     */
    vue?: boolean
  }

  // client
  /**
   * @zh 画面宽高比
   * Aspect ratio for game
   * should be like `16/9` or `1:1`
   *
   * @default '16/9'
   */
  aspectRatio: number
  /**
   * The actual width for canvas.
   * unit in px.
   *
   * @default '1920'
   */
  canvasWidth: number
  /**
   * How the virtual stage fits the browser viewport.
   *
   * - `contain`: keep the fixed canvas size and letterbox when necessary.
   * - `responsive`: use the available DOM viewport so UI, text, and scene
   *   composition can reflow on portrait and narrow screens.
   *
   * `responsive` is recommended for DOM-based visual novels. Canvas and 3D
   * games that depend on fixed coordinates can keep the default `contain`.
   *
   * @default 'contain'
   */
  viewportFit: 'contain' | 'responsive'
  /**
   * Controls whether texts in slides are selectable
   *
   * @default false when debug is true
   */
  selectable: boolean

  /**
   * global game config
   * -------------------------------------------------
   */
  pages: {
    /**
     * Start Page
     */
    start: {
      /**
       * Path or URL
       * @zh 背景
       */
      bg: string
      /**
       * Path or URL
       * @zh 暗色模式背景
       */
      darkBg?: string
    }
  }

  /**
   * 是否显示人物头像
   * @default false
   */
  showCharacterAvatar: boolean

  cdn: {
    enable: boolean
    prefix?: string
  }

  /**
   * 开始游戏时是否预加载当前章节资源
   */
  preload?: boolean | {
    /**
     * 预加载类型
     *
     * - 'all': 预加载所有章节资源
     * - 'chapter': 按需保留当前画面，在预算内预取语音
     *
     * @default 'chapter'
     */
    type: 'all' | 'chapter'
    /** Shared decoded image, texture and voice prefetch budget in bytes (chapter mode, default 64 MiB). */
    budgetBytes?: number
    /**
     * 是否在背后预加载
     *
     * @default true
     */
    background?: boolean
  }

  // -------------------------------------------------
  /**
   * gameConfig
   */
  gameConfig: Partial<AdvGameConfig>
  /**
   * @zh 主题配置 (取决于 theme)
   * @default {}
   */
  themeConfig: ThemeConfig

  /**
   * DO NOT MODIFY THIS
   * @zh 运行时生成
   */
  runtimeConfig: {
    canvasHeight: number
  }

  plugins: Array<AdvPlugin | AdvRuntimePluginReference>
}

/**
 * User Config Type for adv.config.ts
 */
export type UserConfig = Partial<AdvConfig>
