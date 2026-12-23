export interface StoryNodeMeta {
  labels: [string, string]
  icon: string
}

export const STORY_NODE_META: Record<string, StoryNodeMeta> = {
  chapter: { labels: ['章节', 'Chapter'], icon: 'i-ri-book-open-line' },
  section: { labels: ['段落', 'Section'], icon: 'i-ri-paragraph' },
  destinations: { labels: ['目标汇总', 'Destinations'], icon: 'i-ri-git-branch-line' },
  connections: { labels: ['连接汇总', 'Connections'], icon: 'i-ri-git-branch-line' },
  choice: { labels: ['选项', 'Choice'], icon: 'i-ri-checkbox-circle-line' },
  choices: { labels: ['选择', 'Selection'], icon: 'i-ri-git-branch-line' },
  dialog: { labels: ['对白', 'Dialogue'], icon: 'i-ri-chat-1-line' },
  dialogues: { labels: ['对白', 'Dialogue'], icon: 'i-ri-chat-1-line' },
  dialogue: { labels: ['对白', 'Dialogue'], icon: 'i-ri-message-2-line' },
  narration: { labels: ['旁白', 'Narration'], icon: 'i-ri-file-text-line' },
  jump: { labels: ['跳转', 'Jump'], icon: 'i-ri-corner-up-right-line' },
  end: { labels: ['结局', 'End'], icon: 'i-ri-flag-line' },
  scene: { labels: ['场景', 'Scene'], icon: 'i-ri-landscape-line' },
  background: { labels: ['场景', 'Scene'], icon: 'i-ri-landscape-line' },
  tachie: { labels: ['立绘', 'Character'], icon: 'i-ri-user-line' },
  anchor: { labels: ['锚点', 'Anchor'], icon: 'i-ri-anchor-line' },
  effects: { labels: ['演出', 'Effects'], icon: 'i-ri-sparkling-line' },
  actions: { labels: ['动作', 'Actions'], icon: 'i-ri-play-circle-line' },
}

export function storyNodeIcon(kind: string, runtimeKind?: string): string {
  if (runtimeKind && Object.hasOwn(STORY_NODE_META, runtimeKind))
    return STORY_NODE_META[runtimeKind]!.icon
  if (Object.hasOwn(STORY_NODE_META, kind))
    return STORY_NODE_META[kind]!.icon
  return runtimeKind ? 'i-ri-puzzle-line' : 'i-ri-file-text-line'
}
