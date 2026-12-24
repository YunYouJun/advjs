/**
 * Features that aren't finished, in one place for the whole docs site. Finished features have no
 * entry and get no tag. Render a tag with `<FeatureStatus id="…" />` (registered globally).
 *
 * - `preview`: usable now; behaviour or API may still change. Fine on the home page, product
 *   pages and docs.
 * - `unreleased`: in the repository but not in the published npm packages or app release yet.
 *   Fine anywhere; give `target` when the release it ships in is known.
 * - `planned`: not built. Roadmap pages only: never shown or demoed as a feature on the home page.
 *
 * Statuses are checked against what is actually published (npm `latest`, GitHub releases, live
 * sites), not against the docs alone. Record the evidence in `note` and the date in `checked`.
 * The last full review on 2026-12-14 covered npm 0.1.6 and GitHub release v0.1.6.
 * A targeted audit on 2026-12-24 marked features merged after v0.1.6 as unreleased.
 */
export type FeatureStatusKind = 'preview' | 'unreleased' | 'planned'

export interface Localized {
  zh: string
  en: string
}

export interface FeatureStatusEntry {
  status: FeatureStatusKind
  /** The feature's name. */
  label: Localized
  /** What is and isn't there yet, and how we know. Shown as the tag's tooltip. */
  note?: Localized
  /** Where the detail lives. */
  docs?: string
  /** First version it shipped in (for `preview`). */
  since?: string
  /** The release it is expected in, when known (for `unreleased` / `planned`). */
  target?: string
  /** When this entry was last checked, `YYYY-MM-DD`. */
  checked: string
}

export const statusText: Record<FeatureStatusKind, Localized> = {
  preview: { zh: '预览', en: 'Preview' },
  unreleased: { zh: '未发布', en: 'Unreleased' },
  planned: { zh: '规划中', en: 'Planned' },
}

export const featureStatus: Record<string, FeatureStatusEntry> = {
  // Engine and plugins

  'three': {
    status: 'unreleased',
    label: { zh: 'Three.js 场景与实体绑定', en: 'Three.js scenes and entity binding' },
    note: {
      zh: '`createThreeEntityRegistry` 等接口只在仓库里；npm 上的 @advjs/plugin-three@0.0.1 只有 README，没有代码。',
      en: '`createThreeEntityRegistry` and friends exist only in the repository; @advjs/plugin-three@0.0.1 on npm contains only a README.',
    },
    docs: '/guide/runtime/three',
    checked: '2026-10-22',
  },
  'qwen-tts': {
    status: 'unreleased',
    label: { zh: 'Qwen TTS 插件', en: 'Qwen TTS plugin' },
    note: {
      zh: '@advjs/plugin-qwen-tts 在仓库里（0.1.0），还没有发布到 npm。',
      en: '@advjs/plugin-qwen-tts is in the repository (0.1.0) but not on npm yet.',
    },
    docs: '/guide/authoring-voice',
    checked: '2026-10-22',
  },

  // Products

  'editor-desktop': {
    status: 'unreleased',
    label: { zh: 'Editor 桌面客户端', en: 'Editor desktop client' },
    note: {
      zh: '打包流程在仓库里（apps/desktop 0.1.6）；GitHub Release v0.1.6 还没有附带客户端安装包。',
      en: 'The packaging pipeline is in the repository (apps/desktop 0.1.6); GitHub release v0.1.6 has no client builds attached yet.',
    },
    docs: '/guide/editor/desktop',
    checked: '2026-12-14',
  },
  'studio': {
    status: 'preview',
    label: { zh: 'ADV.JS Studio', en: 'ADV.JS Studio' },
    note: {
      zh: 'studio.advjs.org 已上线；公共 AI 积分计费、跨设备同步和完整的移动端 Agent 流程不在首发范围内。',
      en: 'Live at studio.advjs.org; public AI credit billing, cross-device sync and the full mobile agent flow are outside the first release.',
    },
    docs: '/about/launch-known-limitations',
    checked: '2026-10-22',
  },
  'studio-ai': {
    status: 'preview',
    label: { zh: 'Studio 托管 AI', en: 'Studio managed AI' },
    note: {
      zh: '剧情大纲、章节草稿、情节建议、角色扮演模拟和一致性检查已对登录的云乐坊账号开放；计费倍率尚未正式生效，聊天、日记、图片和云端 TTS 未开放。',
      en: 'Outlines, chapter drafts, plot suggestions, role-play simulation and consistency checks are open to signed-in Yunle accounts; the pricing policy is not final, and chat, diaries, images and cloud TTS are not open.',
    },
    docs: '/guide/studio/ai-service',
    checked: '2026-10-22',
  },
  'studio-ios': {
    status: 'unreleased',
    label: { zh: 'Studio iPhone／iPad 原生 App', en: 'Native Studio app for iPhone and iPad' },
    note: {
      zh: 'apps/studio-ios 的 P0 只在模拟器上验收过，尚未上架 App Store。',
      en: 'The P0 in apps/studio-ios has only been accepted on simulators; it is not in the App Store.',
    },
    docs: '/reports/studio-native-ios-acceptance',
    checked: '2026-10-22',
  },

  // Merged after v0.1.6

  'bgm-download': {
    status: 'unreleased',
    label: { zh: '音乐鉴赏下载', en: 'Music room downloads' },
    note: {
      zh: '5ff6f1b9 支持下载已听过的 BGM，作者可按曲目设置下载权限。',
      en: '5ff6f1b9 lets players download BGM they have heard when the author allows it.',
    },
    docs: '/guide/runtime/extras',
    checked: '2026-12-24',
  },
  'video-export': {
    status: 'unreleased',
    label: { zh: '自动播放路线录制', en: 'Autoplay video export' },
    note: {
      zh: '45baa556 新增 `adv export`，按指定路线自动播放并录制有声视频。',
      en: '45baa556 adds `adv export` to play through a route and record video with audio.',
    },
    docs: '/guide/cli',
    checked: '2026-12-24',
  },
  'timeline-rewind': {
    status: 'unreleased',
    label: { zh: '跨章节回溯', en: 'Cross-chapter rewind' },
    note: {
      zh: 'a1809a52 支持按访问 ID 回到剧情时间线上记录的停留点。',
      en: 'a1809a52 lets players rewind to a recorded visit across chapter boundaries.',
    },
    docs: '/guide/runtime/navigation-and-saves',
    checked: '2026-12-24',
  },
  'save-summaries': {
    status: 'unreleased',
    label: { zh: '存档槽摘要', en: 'Save slot summaries' },
    note: {
      zh: '64dc46fe 将槽位摘要与快照分开存储，浏览列表时只读取摘要。',
      en: '64dc46fe stores slot summaries separately so the save list can load without reading full snapshots.',
    },
    docs: '/guide/runtime/navigation-and-saves',
    checked: '2026-12-24',
  },
  'checkpoint-history': {
    status: 'unreleased',
    label: { zh: '检查点历史前缀共享', en: 'Shared checkpoint history prefixes' },
    note: {
      zh: '3c94c155 让检查点复用已读节点和选择记录的相同前缀，减小存档体积。',
      en: '3c94c155 reduces save size by sharing matching prefixes of read and choice histories across checkpoints.',
    },
    docs: '/guide/runtime/navigation-and-saves',
    checked: '2026-12-24',
  },
  'story-map': {
    status: 'unreleased',
    label: { zh: 'AI 优先的叙事分支图', en: 'AI-first Story Map' },
    note: {
      zh: '36028060 和 bcaf5ce7 为叙事分支图加入试玩雷达和 AI 提案审阅。',
      en: '36028060 and bcaf5ce7 add playtest radar and AI proposal review to the Story Map.',
    },
    docs: '/guide/editor/flow',
    checked: '2026-12-24',
  },
  'speaking-sprites': {
    status: 'unreleased',
    label: { zh: '说话时切换嘴型', en: 'Two-frame speaking sprites' },
    note: {
      zh: '4157d31a 支持角色说话时切换闭嘴与张嘴两帧立绘。',
      en: '4157d31a alternates closed- and open-mouth sprite frames while a character speaks.',
    },
    docs: '/guide/runtime/presentation',
    checked: '2026-12-24',
  },
  'localized-settings': {
    status: 'unreleased',
    label: { zh: '多语言玩家设置', en: 'Localized player settings' },
    note: {
      zh: '79437d6d 让 Web 与原生 iOS 客户端共用多语言游戏设置。',
      en: '79437d6d brings shared, localized game settings to web and native iOS players.',
    },
    docs: '/guide/config/',
    checked: '2026-12-24',
  },

  // Planned: roadmap pages only

  'ruby': {
    status: 'planned',
    label: { zh: '注音与行内文字效果', en: 'Ruby text and inline text effects' },
    checked: '2026-10-22',
  },
  'camera': {
    status: 'planned',
    label: { zh: '镜头震动、缩放与天气粒子', en: 'Camera shake, zoom and weather particles' },
    checked: '2026-10-22',
  },
  'video': {
    status: 'planned',
    label: { zh: '视频播放', en: 'Video playback' },
    checked: '2026-10-22',
  },
  'nvl': {
    status: 'planned',
    label: { zh: 'NVL 全屏文字模式', en: 'NVL full-screen text' },
    checked: '2026-10-22',
  },
  'timed-choices': {
    status: 'planned',
    label: { zh: '限时选项与名字输入', en: 'Timed choices and name entry' },
    note: { zh: '现在可以先用宿主活动实现。', en: 'Build them as host activities for now.' },
    docs: '/guide/runtime/plugins-and-activities',
    checked: '2026-10-22',
  },
  'live2d': {
    status: 'planned',
    label: { zh: 'Live2D / Spine 骨骼动画与音素口型同步', en: 'Live2D / Spine skeletal animation and phoneme lip sync' },
    note: {
      zh: '主分支的说话立绘按帧切换嘴型，尚不支持骨骼动画或按音素同步。',
      en: 'Speaking sprites on main switch frames. Skeletal animation and phoneme-based lip sync are still planned.',
    },
    checked: '2026-12-24',
  },
}
