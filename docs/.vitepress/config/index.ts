import type { DefaultTheme } from 'vitepress'
import { fileURLToPath } from 'node:url'
import { getVitepressConfig } from '@yunyoujun/docs'

import { defineConfig } from 'vitepress'
import { withMermaid } from 'vitepress-plugin-mermaid'
import { links } from '../../../config/links'
// todo: // wait released https://github.com/vitejs/vite/pull/10254
// import { customElements } from '../../packages/advjs/node/constants'
import typedocSidebar from '../../api/typedoc-sidebar.json'

import { metaData } from './constants'

import head from './head'
import { advLanguage, highlightAdvScripts } from './highlight'
import { skipUntrackedDates } from './last-updated'

const vpConfig = getVitepressConfig({})
const customElements = new Set(['font'])
const editLinkPattern = 'https://github.com/YunYouJun/advjs/edit/main/docs/:path'

const nav: DefaultTheme.Config['nav'] = [
  { text: '指南', link: '/guide/' },
  {
    text: '案例',
    items: [
      { text: '案例展示', link: '/resources/showcases' },
      {
        text: '互动微作品',
        items: [
          { text: '失物招领处 · 双视图', link: '/resources/showcases#lost-and-found' },
          { text: '卷宗 · 涂黑解密', link: '/resources/showcases#dossier' },
          { text: '同一个房间 · 平面线稿', link: '/resources/showcases#same-room' },
        ],
      },
      {
        text: '完整示例',
        items: [
          { text: '仓鼠 · 16 章旗舰作品', link: '/resources/showcases#hamster' },
          { text: 'Demo 与 Examples 指南', link: '/guide/demos' },
        ],
      },
    ],
  },
  { text: 'AI', link: '/ai/' },
  { text: 'API', link: '/api/' },
  {
    text: 'AGUI',
    link: '/agui/',
  },
  {
    text: '关于',
    items: [
      {
        text: 'ADV.JS',
        link: '/about/index',
      },
      {
        text: '设计',
        link: '/about/design/',
      },
      {
        text: '开发',
        link: '/about/dev/',
      },
      {
        text: '设想',
        link: '/about/future/',
      },

      {
        text: '发展路线',
        items: [
          {
            text: 'Studio 开发路线',
            link: '/guide/studio/roadmap',
          },
        ],
      },

      {
        text: '工程记录',
        items: [
          {
            text: '技术规格 Specs',
            link: '/specs/',
          },
          {
            text: '实施计划 Plans',
            link: '/plans/',
          },
          {
            text: '验收报告 Reports',
            link: '/reports/',
          },
          {
            text: '历史资料 Archive',
            link: '/archive/',
          },
        ],
      },

      {
        text: '贡献',
        items: [
          {
            text: '参与贡献',
            link: '/contributing/',
          },
          {
            text: '文档写作指南',
            link: '/contributing/writing-guide',
          },
        ],
      },
    ],
  },
  {
    text: '资源',
    activeMatch: '^/resources/(?!showcases)',
    items: [
      {
        text: '素材',
        link: '/resources/',
      },
      {
        text: '学习资源',
        link: '/resources/learning',
      },
    ],
  },
  {
    text: '生态',
    items: [
      {
        text: '总览',
        link: '/ecosystem/',
      },
      {
        text: '工具',
        items: [
          {
            text: '剧本解析器',
            link: 'https://parser.advjs.org',
          },
          {
            text: 'VRM 模型编辑器',
            link: 'https://vrm.advjs.org',
          },
        ],
      },
      {
        text: '帮助',
        items: [
          {
            text: 'GitHub Issues',
            link: 'https://github.com/YunYouJun/advjs/issues',
          },
          {
            text: 'GitHub Discussions',
            link: 'https://github.com/YunYouJun/advjs/discussions',
          },
        ],
      },
    ],
  },
]

// Only the guide has an English entry so far; the other links point at the
// Chinese pages until they are translated.
function zhNav(label: string) {
  return `${label}<span class="adv-nav-lang" aria-label=" (Chinese)">ZH</span>`
}

const enNav: DefaultTheme.Config['nav'] = [
  { text: 'Guide', link: '/en/guide/' },
  {
    text: zhNav('Showcases'),
    items: [
      { text: 'Showcases', link: '/resources/showcases' },
      {
        text: 'Interactive stories',
        items: [
          { text: 'Lost and Found · Two views', link: '/resources/showcases#lost-and-found' },
          { text: 'Dossier · Redactions', link: '/resources/showcases#dossier' },
          { text: 'The Same Room · Floor plan', link: '/resources/showcases#same-room' },
        ],
      },
      {
        text: 'Full games',
        items: [
          { text: 'Hamster · 16 chapters', link: '/resources/showcases#hamster' },
          { text: 'Demos and examples', link: '/guide/demos' },
        ],
      },
    ],
  },
  { text: zhNav('AI'), link: '/ai/' },
  { text: zhNav('API'), link: '/api/' },
  {
    text: zhNav('AGUI'),
    link: '/agui/',
  },
  {
    text: 'About',
    items: [
      {
        text: zhNav('ADV.JS'),
        link: '/about/index',
      },
      {
        text: zhNav('Design'),
        link: '/about/design/',
      },
      {
        text: zhNav('Development'),
        link: '/about/dev/',
      },
      {
        text: zhNav('Vision'),
        link: '/about/future/',
      },

      {
        text: 'Roadmap',
        items: [
          {
            text: zhNav('Studio Roadmap'),
            link: '/guide/studio/roadmap',
          },
        ],
      },

      {
        text: 'Engineering',
        items: [
          {
            text: zhNav('Specs'),
            link: '/specs/',
          },
          {
            text: zhNav('Plans'),
            link: '/plans/',
          },
          {
            text: zhNav('Reports'),
            link: '/reports/',
          },
          {
            text: zhNav('Archive'),
            link: '/archive/',
          },
        ],
      },

      {
        text: 'Contributing',
        items: [
          {
            text: zhNav('Contributing'),
            link: '/contributing/',
          },
          {
            text: zhNav('Writing Guide'),
            link: '/contributing/writing-guide',
          },
        ],
      },
    ],
  },
  {
    text: 'Resources',
    activeMatch: '^/resources/(?!showcases)',
    items: [
      {
        text: zhNav('Assets'),
        link: '/resources/',
      },
      {
        text: zhNav('Learning'),
        link: '/resources/learning',
      },
    ],
  },
  {
    text: 'Ecosystem',
    items: [
      {
        text: zhNav('Overview'),
        link: '/ecosystem/',
      },
      {
        text: 'Tools',
        items: [
          {
            text: 'Script Parser',
            link: 'https://parser.advjs.org',
          },
          {
            text: 'VRM Model Editor',
            link: 'https://vrm.advjs.org',
          },
        ],
      },
      {
        text: 'Help',
        items: [
          {
            text: 'GitHub Issues',
            link: 'https://github.com/YunYouJun/advjs/issues',
          },
          {
            text: 'GitHub Discussions',
            link: 'https://github.com/YunYouJun/advjs/discussions',
          },
        ],
      },
    ],
  },
]

function sidebarAI(): DefaultTheme.SidebarItem[] {
  return [
    {
      text: 'AI',
      collapsed: false,
      items: [
        { text: '介绍', link: '/ai/' },
        { text: 'AI 优先战略', link: '/ai/ai-first-strategy' },
        { text: 'AI 项目格式与创作文件', link: '/ai/formats' },
        { text: 'Web 游戏 AI 接入', link: '/ai/web-game-integration' },
        { text: 'MCP', link: '/ai/mcp' },
        { text: '参考', link: '/ai/ref' },
        { text: 'FAQ', link: '/ai/faq' },
      ],
    },
    {
      text: 'Skills',
      collapsed: false,
      items: [
        { text: '介绍', link: '/ai/skills/' },
        { text: 'adv-story', link: '/ai/skills/adv-story' },
        { text: 'adv-create', link: '/ai/skills/adv-create' },
        { text: 'adv-debug', link: '/ai/skills/adv-debug' },
        { text: 'adv-review', link: '/ai/skills/adv-review' },
        { text: 'adv-theme', link: '/ai/skills/adv-theme' },
        { text: 'OpenClaw 集成', link: '/ai/skills/openclaw' },
        { text: '路线图', link: '/ai/skills/roadmap' },
      ],
    },
  ]
}

function sidebarAGUI(): DefaultTheme.SidebarItem[] {
  const components = [
    {
      key: 'layout',
      name: 'Layout 布局',
    },
    {
      key: 'assets-explorer',
      name: 'Assets Explorer 资源管理器',
    },
    {
      key: 'button',
      name: 'Button 按钮',
    },
    {
      key: 'checkbox',
      name: 'Checkbox 复选框',
    },
    {
      key: 'input',
      name: 'Input 输入框',
    },
    {
      key: 'input-number',
      name: 'InputNumber 计数器',
    },
    {
      key: 'number-slider',
      name: 'NumberSlider 数字滑块',
    },
    {
      key: 'radio',
      name: 'Radio 单选框',
    },
    {
      key: 'select',
      name: 'Select 选择器',
    },
    {
      key: 'sidebar',
      name: 'Sidebar 侧边栏',
    },
    {
      key: 'slider',
      name: 'Slider 滑块',
    },
    {
      key: 'tabs',
      name: 'Tabs 标签页',
    },
    {
      key: 'tree',
      name: 'Tree 树形控件',
    },
  ]

  return [
    {
      text: 'AGUI 指南',
      collapsed: false,
      items: [
        {
          text: '介绍',
          link: '/agui/',
        },
        {
          text: '设计风格',
          link: '/agui/design',
        },
        {
          text: '快速开始',
          link: '/agui/quick-start',
        },
      ],
    },
    {
      text: 'AGUI 组件',
      collapsed: false,
      items:
        components.map(component => ({
          text: component.name,
          link: `/agui/components/${component.key}`,
        })),
    },
  ]
}

function sidebarGuide(): DefaultTheme.SidebarItem[] {
  return [
    {
      text: '开始',
      collapsed: false,
      items: [
        { text: '介绍', link: '/guide/' },
        { text: '快速开始', link: '/guide/quick-start' },
        { text: 'Demo 与 Examples', link: '/guide/demos' },
        { text: '项目结构', link: '/guide/project-structure' },
        { text: '运行与编译', link: '/guide/mode' },
        { text: 'CLI', link: '/guide/cli' },
        { text: '功能', link: '/guide/features' },
      ],
    },
    {
      text: 'AdvScript 剧本',
      collapsed: true,
      items: [
        { text: '什么是 AdvScript?', link: '/guide/advscript/' },
        { text: '基础语法', link: '/guide/advscript/syntax' },
        { text: '对话术语', link: '/guide/advscript/glossary' },
        { text: '扩展语法', link: '/guide/advscript/code' },
        { text: '常见问题', link: '/guide/advscript/faq' },
        { text: '与 TypeScript 使用', link: '/guide/typescript/how' },
        { text: '序列化 Flow 项目', link: '/guide/flow-projects' },
      ],
    },
    {
      text: '统一运行时',
      collapsed: false,
      items: [
        { text: '轻量运行时与 Web 游戏嵌入', link: '/guide/runtime/embedding' },
        { text: '导航与存档', link: '/guide/runtime/navigation-and-saves' },
        { text: '玩家操作与已读', link: '/guide/runtime/controls' },
        { text: '场景演出与素材', link: '/guide/runtime/presentation' },
        { text: '条件与动作', link: '/guide/runtime/conditions-and-actions' },
        { text: '跨周目进度', link: '/guide/runtime/meta-progression' },
        { text: '附录：结局、成就与回想', link: '/guide/runtime/extras' },
        { text: '插件与活动', link: '/guide/runtime/plugins-and-activities' },
        { text: 'Three.js 与游戏地图', link: '/guide/runtime/three' },
        { text: '静态检查', link: '/guide/runtime/static-diagnostics' },
        { text: '调试与迁移', link: '/guide/runtime/debugging-and-migration' },
        { text: 'DevTools', link: '/guide/runtime/devtools' },
      ],
    },
    {
      text: '素材与音频',
      collapsed: true,
      items: [
        { text: '资源目录协议', link: '/guide/assets/catalog' },
        { text: 'COS 素材发布规范', link: '/guide/assets/cos' },
        { text: '用 YunBox 管理源素材', link: '/guide/assets/yunbox' },
        { text: '音频创作与 AI 配音', link: '/guide/audio' },
        { text: '作者语音与 TTS 插件', link: '/guide/authoring-voice' },
        { text: '背景音乐与主题曲创作', link: '/guide/authoring-music' },
      ],
    },
    {
      text: '配置与界面',
      collapsed: true,
      items: [
        { text: '基础配置', link: '/guide/config/' },
        { text: '动画', link: '/guide/config/animation' },
        { text: '自定义开始界面', link: '/guide/customization/start-screen' },
      ],
    },
    {
      text: '编辑器',
      collapsed: true,
      items: [
        {
          text: '核心编辑器',
          link: '/guide/editor/',
          items: [
            { text: '基础操作', link: '/guide/editor/basic' },
            { text: '剧本编辑器', link: '/guide/editor/script' },
            { text: '角色管理', link: '/guide/editor/character' },
            { text: '叙事分支图', link: '/guide/editor/flow' },
            { text: 'UI 插件', link: '/guide/editor/ui-plugins' },
            { text: '官方插件目录', link: '/guide/editor/plugins' },
            { text: 'Electron 桌面客户端', link: '/guide/editor/desktop' },
          ],
        },
        { text: 'VRM 模型编辑器', link: '/guide/editor/vrm' },
      ],
    },
    {
      text: 'Studio',
      collapsed: true,
      items: [
        { text: '介绍', link: '/guide/studio/' },
        { text: '个人角色库与场景图片', link: '/guide/studio/personal-library' },
        { text: '技术架构', link: '/guide/studio/architecture' },
        { text: '开发路线', link: '/guide/studio/roadmap' },
        { text: 'Studio 托管 AI', link: '/guide/studio/ai-service' },
        { text: 'Studio 配音服务部署', link: '/guide/studio/audio-service' },
      ],
    },
    {
      text: '发布与录制',
      collapsed: true,
      items: [
        { text: 'Cloudflare 外部源站代理', link: '/guide/deployment/cloudflare-origin-proxy' },
        { text: '录制视频', link: '/guide/record' },
      ],
    },
  ]
}

const ContributingSidebar: DefaultTheme.SidebarItem[] = [
  {
    text: '贡献',
    items: [
      {
        text: '参与贡献',
        link: '/contributing/',
      },
      {
        text: '贡献者调试',
        link: '/contributing/debugging',
      },
      {
        text: '文档写作指南',
        link: '/contributing/writing-guide',
      },
      {
        text: 'AI 双语 Release Notes',
        link: '/contributing/release-notes',
      },
    ],
  },
]
function sidebarAbout(): DefaultTheme.SidebarItem[] {
  return [
    {
      text: '关于',
      collapsed: false,
      items: [
        { text: '关于 ADV.JS', link: '/about/index' },
        { text: '环境配置', link: '/about/env' },
      ],
    },
    {
      text: '设计',
      collapsed: false,
      items: [
        {
          text: '设计理念',
          link: '/about/design/index',
        },
        {
          text: '设计系统',
          link: '/about/design/design-system',
        },
        {
          text: '游戏 UI 规范',
          link: '/about/design/game-ui',
        },
        {
          text: '编辑器 UI 规范',
          link: '/agui/design',
        },
        {
          text: 'Studio 设计规范',
          link: '/about/design/studio-design',
        },
        {
          text: 'Studio 组件规范',
          link: '/about/design/studio-components',
        },
        {
          text: 'Studio 原生设计规范',
          link: '/about/design/studio-native',
        },
        {
          text: '资源系统',
          link: '/about/design/assets',
        },
        {
          text: '音频与 AI 配音',
          link: '/about/design/audio',
        },
        {
          text: '存储系统',
          link: '/about/design/storage',
        },
        {
          text: '角色管理系统',
          link: '/about/design/character',
        },
        {
          text: '国际化',
          link: '/about/design/i18n',
        },
      ],
    },
    {
      text: '开发',
      collapsed: false,
      items: [
        {
          text: '这是什么？',
          link: '/about/dev/',
        },
        {
          text: '开发规范',
          link: '/about/dev/standard',
        },
        {
          text: '图标 Icons',
          link: '/about/dev/icons',
        },
        {
          text: '解析器 Parser',
          link: '/about/dev/parser',
        },
        {
          text: '状态管理 Stores',
          link: '/about/dev/stores',
        },
        {
          text: '依赖',
          link: '/about/dev/dependencies',
        },
        {
          text: 'Pominis',
          link: '/about/dev/pominis',
        },
        {
          text: 'FAQ',
          link: '/about/dev/faq',
        },
        {
          text: '参考',
          link: '/about/dev/ref',
        },
      ],
    },
    {
      text: '未来',
      collapsed: false,
      items: [
        {
          text: '设想',
          link: '/about/future/index',
        },
      ],
    },

    {
      text: '工程记录',
      collapsed: false,
      items: [
        { text: '技术规格 Specs', link: '/specs/' },
        { text: '实施计划 Plans', link: '/plans/' },
        { text: '验收报告 Reports', link: '/reports/' },
        { text: '历史资料 Archive', link: '/archive/' },
      ],
    },

    ...ContributingSidebar,
  ]
}

const sidebar: DefaultTheme.Config['sidebar'] = {
  '/en/guide/': [
    {
      text: 'Guide',
      items: [
        { text: 'Introduction', link: '/en/guide/' },
        { text: zhNav('Full guide'), link: '/guide/' },
        { text: zhNav('Quick start'), link: '/guide/quick-start' },
      ],
    },
  ],
  '/ai/': sidebarAI(),
  '/api/': typedocSidebar,
  '/guide/': sidebarGuide(),

  '/contributing/': sidebarAbout(),
  '/about/': sidebarAbout(),
  '/specs/': sidebarAbout(),
  '/plans/': sidebarAbout(),
  '/reports/': sidebarAbout(),
  '/archive/': sidebarAbout(),

  '/agui/': sidebarAGUI(),
  '/resources/': [
    {
      text: '资源',
      collapsed: false,
      items: [
        { text: '相关资源', link: '/resources/' },
        { text: '案例展示', link: '/resources/showcases' },
        { text: '学习资源', link: '/resources/learning' },
      ],
    },
    {
      text: '互动个展',
      collapsed: false,
      items: [
        { text: '失物招领处', link: '/resources/showcases#lost-and-found' },
        { text: '卷宗', link: '/resources/showcases#dossier' },
        { text: '同一个房间', link: '/resources/showcases#same-room' },
        { text: '仓鼠旗舰', link: '/resources/showcases#hamster' },
      ],
    },
  ],
}

const userConfig = defineConfig({
  ...vpConfig,
  ...metaData,

  head,

  markdown: {
    ...vpConfig.markdown,
    config(md) {
      vpConfig.markdown?.config?.(md)
      skipUntrackedDates(md, fileURLToPath(new URL('../../', import.meta.url)))
    },
    // AdvScript embeds Markdown and YAML, which must load in the same batch.
    languages: [...(vpConfig.markdown?.languages ?? []), 'markdown', 'yaml', advLanguage],
    async shikiSetup(highlighter) {
      await vpConfig.markdown?.shikiSetup?.(highlighter)
      await highlightAdvScripts(highlighter)
    },
  },

  // Pretty URLs for legal/static pages — `advjs.org/privacy` is referenced
  // from the iOS app and from `apps/studio/src/views/settings/SettingsPrivacyPage.vue`,
  // so the canonical link must resolve without `/about/` in the path.
  rewrites: {
    'about/privacy.md': 'privacy.md',
  },

  lastUpdated: true,
  transformPageData({ relativePath, frontmatter }) {
    if (relativePath.startsWith('api/')) {
      frontmatter.pageClass ??= 'adv-api-page'
      frontmatter.editLink ??= false
    }
    else if (relativePath.startsWith('agui/components/')) {
      frontmatter.pageClass ??= 'adv-agui-page'
    }
  },

  themeConfig: {
    ...vpConfig.themeConfig,
    logo: '/favicon.svg',
    i18nRouting: true,

    socialLinks: [
      {
        icon: 'github',
        link: links.github,
      },
      {
        icon: 'twitter',
        link: links.twitter,
      },
      {
        icon: 'discord',
        link: links.discord,
      },
    ],

    footer: {
      copyright: 'Copyright © 2021-PRESENT YunYouJun',
    },

    nav,
    sidebar,
  },

  locales: {
    root: {
      label: '简体中文',
      lang: 'zh-CN',
      themeConfig: {
        outline: { level: 'deep', label: '本页目录' },
        docFooter: { prev: '上一页', next: '下一页' },
        lastUpdated: {
          text: '最后更新于',
          formatOptions: { dateStyle: 'medium', timeStyle: 'short', forceLocale: true },
        },
        darkModeSwitchLabel: '外观',
        lightModeSwitchTitle: '切换到浅色模式',
        darkModeSwitchTitle: '切换到深色模式',
        sidebarMenuLabel: '菜单',
        returnToTopLabel: '回到顶部',
        langMenuLabel: '切换语言',
        editLink: { pattern: editLinkPattern, text: '在 GitHub 上编辑此页' },
        search: {
          provider: 'local',
          options: {
            translations: {
              button: { buttonText: '搜索', buttonAriaLabel: '搜索文档' },
              modal: {
                displayDetails: '显示详细列表',
                resetButtonTitle: '清空搜索',
                backButtonTitle: '关闭搜索',
                noResultsText: '未找到相关结果',
                footer: {
                  selectText: '选择',
                  selectKeyAriaLabel: '回车键',
                  navigateText: '切换',
                  navigateUpKeyAriaLabel: '向上键',
                  navigateDownKeyAriaLabel: '向下键',
                  closeText: '关闭',
                  closeKeyAriaLabel: '退出键',
                },
              },
            },
          },
        },
      },
    },
    en: {
      label: 'English',
      lang: 'en-US',
      description: 'The Markdown visual novel engine for the AI era.',
      themeConfig: {
        nav: enNav,
        outline: {
          level: 'deep',
          label: 'On this page',
        },
        editLink: {
          pattern: editLinkPattern,
          text: 'Edit this page on GitHub',
        },
        docFooter: {
          prev: 'Previous page',
          next: 'Next page',
        },
        lastUpdated: {
          text: 'Last updated',
          // Format the date in the page language instead of the browser's.
          formatOptions: {
            dateStyle: 'medium',
            timeStyle: 'short',
            forceLocale: true,
          },
        },
      },
    },
  },

  srcExclude: ['README.md', 'examples/**/*.adv.md'],

  vue: {
    template: {
      compilerOptions: {
        isCustomElement(tag) {
          return customElements.has(tag)
        },
      },
    },
  },
})

// Keep the plugin's Markdown fences, aliases and virtual settings. Register its Vue
// component lazily in the theme instead of injecting a static import into every page.
const config = withMermaid(userConfig)
for (const plugin of config.vite?.plugins ?? []) {
  if (plugin && 'name' in plugin && plugin.name === 'vite-plugin-mermaid')
    delete plugin.transform
}
export default config
