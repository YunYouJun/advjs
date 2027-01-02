import { defineAdvConfig } from 'advjs'
import gameSettings from './adv/settings/game.json'
import { examWorldPlugin } from './runtime-plugins/exam-world'

const characters = [
  {
    id: 'xiaoyun',
    name: '小云',
    aliases: ['转学生', '云同学'],
    avatar: '/img/characters/xiaoyun-happy.webp',
    tachies: {
      default: { src: '/img/characters/xiaoyun.webp', class: 'exam-cast--xiaoyun' },
      happy: { src: '/img/characters/xiaoyun-happy.webp', class: 'exam-cast--xiaoyun-chibi' },
    },
  },
  {
    id: 'zuotiwang',
    name: '做题王',
    aliases: ['卷王同桌', '衡水二号'],
    avatar: '/img/characters/zuotiwang.svg',
    tachies: {
      default: { src: '/img/characters/zuotiwang.svg', class: 'exam-cast--sketch' },
      shocked: { src: '/img/characters/zuotiwang-shocked.svg', class: 'exam-cast--sketch' },
      glare: { src: '/img/characters/zuotiwang-glare.svg', class: 'exam-cast--sketch' },
    },
  },
  {
    id: 'examiner',
    name: '考官',
    aliases: ['奶茶店员', '老板', '监考系统'],
    avatar: '/img/characters/examiner.svg',
    tachies: {
      default: { src: '/img/characters/examiner.svg', class: 'exam-cast--sketch' },
      angry: { src: '/img/characters/examiner-angry.svg', class: 'exam-cast--sketch' },
    },
  },
]

const scenes = [
  { id: 'phonebooth', type: 'image' as const, src: '/img/scenes/phonebooth.svg' },
  { id: 'milktea', type: 'image' as const, src: '/img/scenes/milktea.svg' },
  { id: 'classroom', type: 'image' as const, src: '/img/scenes/classroom.svg' },
  { id: 'sunset-wall', type: 'image' as const, src: '/img/scenes/sunset-wall.svg' },
  { id: 'sunset-wall-aux', type: 'image' as const, src: '/img/scenes/sunset-wall-aux.svg' },
  { id: 'exam-hall', type: 'image' as const, src: '/img/scenes/exam-hall.svg' },
]

export default defineAdvConfig({
  theme: 'default',
  viewportFit: 'responsive',
  showCharacterAvatar: true,
  features: {
    babylon: false,
    pixi: false,
  },
  plugins: [
    examWorldPlugin(),
  ],
  themeConfig: {
    ui: {
      colorScheme: 'light',
      tokens: {
        '--adv-c-primary': '#b91c1c',
        '--adv-c-primary-light': '#dc2626',
        '--adv-c-bg': '#faf6ec',
        '--adv-c-bg-alt': '#f1e9d8',
        '--adv-c-text': '#1e2430',
        '--adv-c-text-1': '#1e2430',
        '--adv-c-text-2': '#475569',
        '--adv-c-text-3': '#64748b',
        '--adv-c-focus': '#1d4ed8',
        '--adv-font-serif': '"Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", SimSun, serif',
        '--adv-dialog-bg': 'linear-gradient(180deg, rgb(250 246 236 / 94%), rgb(245 239 224 / 98%))',
        '--adv-dialog-color': '#1e2430',
        '--adv-dialog-name-color': '#b91c1c',
        '--adv-dialog-text-shadow': 'none',
        '--adv-text-accent-color': '#1d4ed8',
        '--adv-text-muted-color': '#475569',
        '--adv-text-danger-color': '#b91c1c',
        '--adv-nvl-bg': '#fdfbf4',
        '--adv-nvl-color': '#1e2430',
        '--adv-nvl-history-color': '#475569',
        '--adv-nvl-name-color': '#b91c1c',
        '--adv-nvl-border': '#cbd5e1',
        '--adv-choice-bg': '#fffdf7',
        '--adv-choice-hover-bg': '#fee2e2',
        '--adv-choice-color': '#1e2430',
        '--adv-choice-border': '#1e2430',
        '--adv-choice-radius': '4px',
        '--adv-control-color': '#1e2430',
        '--adv-control-hover-bg': 'rgb(30 36 48 / 10%)',
        '--adv-control-active-bg': '#b91c1c',
        '--adv-control-active-color': '#ffffff',
        '--adv-control-radius': '4px',
        '--adv-theme-paper': '#faf6ec',
        '--adv-theme-paper-grid': '#e5dcc5',
        '--adv-theme-ink': '#1e2430',
        '--adv-theme-red': '#b91c1c',
        '--adv-theme-blue': '#1d4ed8',
      },
    },
  },
  pages: {
    start: {
      bg: '/img/scenes/phonebooth.svg',
    },
  },
  gameConfig: {
    ...gameSettings,
    chapters: gameSettings.chapters.map(chapter => ({
      ...chapter,
      nodes: chapter.nodes.map(node => ({ ...node, type: 'fountain' as const })),
    })),
    characters,
    scenes,
  },
})
