import type { SkinId } from './skin-ids'

/**
 * What a visual novel engine is expected to do and ADV.JS already does, for the home page's
 * capability index:
 * - `shown`: plays in this page's own demos, on the real runtime;
 * - `station`: explored through a specific story.
 * Unbuilt features don't belong on the home page: they live as `planned` in
 * `../../../data/feature-status.ts`, for roadmap pages. A partly finished feature names its
 * entry there in `feature`, which tags it (preview / unreleased).
 * Names live in `copy.ts` under `capabilities.items`, keyed by id. Links go to the guide (Chinese
 * only for now) or, where the guide has no page yet, to the source on GitHub.
 */
export type CapabilityStatus = 'shown' | 'station'

export interface Capability {
  id: string
  status: CapabilityStatus
  skin?: SkinId
  href: string
  exampleHref?: string
  /** Id in `feature-status.ts` when the feature isn't finished. */
  feature?: string
}

export const SOURCE = 'https://github.com/YunYouJun/advjs/blob/main/'

export const capabilities: Capability[] = [
  // Shown on this page
  { id: 'syntax', status: 'shown', href: '/guide/advscript/syntax' },
  { id: 'jumps', status: 'shown', href: '/guide/runtime/navigation-and-saves#稳定节点与精确跳转' },
  { id: 'chapters', status: 'shown', href: '/guide/project-structure#adv-chapters' },
  { id: 'conditions', status: 'shown', href: '/guide/runtime/conditions-and-actions#条件' },
  { id: 'choiceActions', status: 'shown', href: '/guide/runtime/conditions-and-actions#条件选择与选择动作' },
  { id: 'snapshots', status: 'shown', href: '/guide/runtime/navigation-and-saves#snapshot-与-checkpoint' },
  { id: 'backlog', status: 'shown', href: '/guide/runtime/controls' },
  { id: 'transitions', status: 'shown', href: '/guide/runtime/presentation#场景转场' },
  { id: 'hostUi', status: 'shown', href: '/guide/runtime/embedding#对接游戏规则与对白-ui' },
  { id: 'program', status: 'shown', href: '/guide/runtime/embedding#编译与运行分开' },
  { id: 'saveSlots', status: 'shown', href: '/guide/runtime/navigation-and-saves#浏览器存档槽位' },
  { id: 'progression', status: 'shown', href: '/guide/runtime/meta-progression' },
  { id: 'skip', status: 'shown', href: '/guide/runtime/controls#快进与已读文本' },
  { id: 'settings', status: 'shown', href: '/guide/runtime/presentation#自定义设置界面' },
  { id: 'controls', status: 'shown', href: '/guide/runtime/controls' },
  { id: 'devtools', status: 'shown', href: '/guide/runtime/devtools' },
  { id: 'embedding', status: 'shown', href: '/guide/runtime/embedding' },

  // Story interactions
  { id: 'tachie', status: 'station', skin: 'tram', href: '/guide/runtime/presentation#立绘调度与逐帧动画' },
  { id: 'cg', status: 'station', skin: 'book', href: '/guide/runtime/presentation#cg-与跨周目画廊' },
  { id: 'audio', status: 'station', skin: 'tram', href: '/guide/audio#mixer' },
  { id: 'voice', status: 'station', skin: 'tram', href: '/guide/audio#对白配音绑定', exampleHref: '/guide/authoring-voice#xiaoyun-opening-voice' },
  { id: 'glossary', status: 'station', skin: 'romance', href: '/guide/advscript/glossary' },
  { id: 'richText', status: 'station', skin: 'romance', href: '/guide/features#富文本' },
  { id: 'extras', status: 'station', skin: 'life', href: '/guide/runtime/extras' },
  { id: 'themes', status: 'station', skin: 'life', href: '/guide/customization/start-screen' },
  { id: 'activities', status: 'station', skin: 'scifi', href: '/guide/runtime/plugins-and-activities' },
  { id: 'three', status: 'station', skin: 'scifi', href: '/guide/runtime/three', feature: 'three' },
  { id: 'check', status: 'station', skin: 'fantasy', href: '/guide/runtime/static-diagnostics' },

]
