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
 * The last full review on 2026-12-26 covered npm 0.2.0 and GitHub release v0.2.0.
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
      zh: '打包流程在仓库里（apps/desktop 0.2.0）；GitHub Release v0.2.0 还没有附带客户端安装包。',
      en: 'The packaging pipeline is in the repository (apps/desktop 0.2.0); GitHub release v0.2.0 has no client builds attached yet.',
    },
    docs: '/guide/editor/desktop',
    checked: '2026-12-26',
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
      zh: 'apps/studio-ios 的 P1–P4、P6、P7、合规与 iOS CI 及 #159 的 M1–M6 已在代码与模拟器／CI 验证通过；真实云乐坊 SSO 登录、云端实传与 TestFlight／App Store 上架待完成。',
      en: 'P1–P4, P6, P7, compliance, iOS CI, and #159 M1–M6 in apps/studio-ios are verified on simulators and CI; live Yunle SSO sign-in, live cloud uploads, and TestFlight/App Store release are still pending.',
    },
    docs: '/reports/studio-native-ios-acceptance',
    checked: '2026-12-26',
  },

  // Docs-site features (not part of the npm publish set)

  'home-ai-modes': {
    status: 'preview',
    label: { zh: '首页 AI 模式（无尽列车／人生模拟器）', en: 'Home AI modes (Endless Tram / Life Simulator)' },
    note: {
      zh: '0a8a1148 在文档站首页提供无尽列车、人生模拟器、自由输入及导出／分叉／续玩，随文档站部署更新。',
      en: '0a8a1148 brings Endless Tram, Life Simulator, free input, and export/fork/continuation to the docs homepage AI mode.',
    },
    docs: '/specs/2026-10-22-home-ai-mode-design',
    checked: '2026-12-26',
  },

  // Planned: roadmap pages only

  'ruby': {
    status: 'planned',
    label: { zh: '注音与行内文字效果', en: 'Ruby text and inline text effects' },
    checked: '2026-10-22',
  },
  'camera': {
    status: 'planned',
    label: { zh: '天气粒子与高级镜头系统', en: 'Weather particles and advanced camera effects' },
    note: {
      zh: '基础 2D `camera` 缩放／平移／震屏／闪光与 `fx` 滤镜已随 0.2.0 发布；天气粒子等高级效果仍为规划中。',
      en: 'Core 2D `camera` zoom/pan/shake/flash and `fx` filters shipped in 0.2.0; weather particles remain planned.',
    },
    docs: '/guide/runtime/presentation#舞台后处理滤镜与镜头演出',
    checked: '2026-12-26',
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
      zh: '0.2.0 的说话立绘按帧切换嘴型，尚不支持骨骼动画或按音素同步。',
      en: 'Speaking sprites in 0.2.0 switch frames. Skeletal animation and phoneme-based lip sync are still planned.',
    },
    checked: '2026-12-26',
  },
}
