export type PipelineStageId = 'script' | 'visual' | 'voice' | 'music' | 'motion'

export type ResourceSectionId = PipelineStageId | 'compliance'

export interface StageLogo {
  name: string
  icon: string
  color?: string
}

export interface PipelineStage {
  id: PipelineStageId
  step: string
  title: string
  subtitle: string
  icon: string
  summary: string
  visualCaption: string
  artifacts: string[]
  logos: StageLogo[]
  officialLabel: string
  officialLink: string
  anchor: string
}

export interface ResourceEntry {
  name: string
  desc: string
  href?: string
  icon: string
  accent?: string
  tag?: string
  isCode?: boolean
}

export interface ResourceSubgroup {
  title?: string
  items: ResourceEntry[]
}

export interface ResourceSectionData {
  id: ResourceSectionId
  official?: ResourceEntry[]
  groups: ResourceSubgroup[]
}

export const pipelineStages: PipelineStage[] = [
  {
    id: 'script',
    step: '01',
    title: '剧本与设定',
    subtitle: '世界观 · 角色 · 分支',
    icon: 'i-ri-quill-pen-ai-line',
    summary: '用 Markdown 维护世界观、角色卡与 .adv.md 剧本，借助 MCP 与 Agent 辅助起草并自动校验语法与分支。',
    visualCaption: 'Markdown → 校验 → Program',
    artifacts: ['.adv.md', '*.character.md', 'world.md'],
    logos: [
      { name: 'MCP', icon: 'i-simple-icons-modelcontextprotocol' },
      { name: 'Claude', icon: 'i-simple-icons-claude', color: '#d97757' },
      { name: 'OpenAI', icon: 'i-simple-icons-openai' },
      { name: 'Gemini', icon: 'i-simple-icons-googlegemini', color: '#4285f4' },
      { name: 'Cursor', icon: 'i-simple-icons-cursor' },
      { name: 'DeepSeek', icon: 'i-simple-icons-deepseek', color: '#4d6bfe' },
    ],
    officialLabel: 'MCP 与 AI 工作流',
    officialLink: '/ai/mcp',
    anchor: '#script-and-agents',
  },
  {
    id: 'visual',
    step: '02',
    title: '立绘与场景',
    subtitle: '差分 · 背景 · CG',
    icon: 'i-ri-image-ai-line',
    summary: '结合 AI 生图或传统素材库产出立绘、表情差分与背景，通过逻辑 ID 统一登记到资源目录。',
    visualCaption: '生图 / 图库 → 差分 → ID',
    artifacts: ['adv/assets.json', '立绘 / 差分', '背景 / CG'],
    logos: [
      { name: 'Runware', icon: 'i-ri-image-ai-line' },
      { name: 'ComfyUI', icon: 'i-ri-flow-chart' },
      { name: 'NovelAI', icon: 'i-ri-palette-line' },
      { name: 'itch.io', icon: 'i-simple-icons-itchdotio', color: '#fa5c5c' },
    ],
    officialLabel: '资源目录协议',
    officialLink: '/guide/assets/catalog',
    anchor: '#visual-assets',
  },
  {
    id: 'voice',
    step: '03',
    title: '角色配音',
    subtitle: '音色设计 · 对白绑定',
    icon: 'i-ri-mic-ai-line',
    summary: '为角色建立版本化音色档案，生成对白候选并试听选用，可选生成逐字高亮时间轴。',
    visualCaption: '音色 → 试听 → 逐字对齐',
    artifacts: ['voiceProfile', 'selectedTake', '逐字对齐'],
    logos: [
      { name: 'Qwen', icon: 'i-simple-icons-qwen', color: '#615ced' },
      { name: 'Hugging Face', icon: 'i-simple-icons-huggingface', color: '#ff9d00' },
      { name: 'Fish Audio', icon: 'i-simple-icons-fishaudio' },
      { name: 'ElevenLabs', icon: 'i-simple-icons-elevenlabs' },
      { name: 'OpenAI', icon: 'i-simple-icons-openai' },
    ],
    officialLabel: '作者语音模块',
    officialLink: '/guide/authoring-voice',
    anchor: '#voice-and-tts',
  },
  {
    id: 'music',
    step: '04',
    title: '音乐与音效',
    subtitle: 'BGM · 主题曲 · SFX',
    icon: 'i-ri-music-ai-line',
    summary: '用官方音乐适配器或外部 AI / 版权音库准备背景音乐与音效，试听采用后绑定到剧情节点。',
    visualCaption: 'BGM · SFX · 自动 Ducking',
    artifacts: ['bgm / sfx', '循环与淡入淡出', '来源与许可'],
    logos: [
      { name: 'Suno', icon: 'i-simple-icons-suno' },
      { name: 'Google Lyria', icon: 'i-simple-icons-deepmind', color: '#4285f4' },
      { name: 'ElevenLabs SFX', icon: 'i-simple-icons-elevenlabs' },
      { name: '音库合集', icon: 'i-ri-headphone-line' },
    ],
    officialLabel: '音乐与主题曲',
    officialLink: '/guide/authoring-music',
    anchor: '#music-and-sfx',
  },
  {
    id: 'motion',
    step: '05',
    title: '3D 与动效',
    subtitle: 'VRM · 演出 · 发布',
    icon: 'i-ri-body-scan-line',
    summary: '按需叠加 VRM 角色、Web 动效和主题定制，确认素材来源与授权后构建发布静态站点。',
    visualCaption: 'VRM / 动效 → 静态发布',
    artifacts: ['VRM 模型', '主题与动效', 'ASSETS.md'],
    logos: [
      { name: 'Three.js', icon: 'i-simple-icons-threedotjs' },
      { name: 'Babylon.js', icon: 'i-simple-icons-babylondotjs', color: '#bb464b' },
      { name: 'Vue', icon: 'i-simple-icons-vuedotjs', color: '#42b883' },
      { name: 'GSAP', icon: 'i-simple-icons-gsap', color: '#0ae448' },
      { name: 'Iconify', icon: 'i-simple-icons-iconify', color: '#1769aa' },
    ],
    officialLabel: 'VRM 模型编辑器',
    officialLink: '/guide/editor/vrm',
    anchor: '#3d-and-motion',
  },
]

export const resourceSections: Record<ResourceSectionId, ResourceSectionData> = {
  script: {
    id: 'script',
    official: [
      {
        name: 'AI 创作总览',
        href: '/ai/',
        icon: 'i-ri-sparkling-2-line',
        desc: 'Agent 辅助创作、校验工具与运行时边界',
      },
      {
        name: 'MCP Server',
        href: '/ai/mcp',
        icon: 'i-simple-icons-modelcontextprotocol',
        desc: '让 AI 客户端读写设定、章节并调用校验',
      },
      {
        name: 'Agent Skills',
        href: '/ai/skills/',
        icon: 'i-ri-tools-line',
        desc: '复用剧本、主题、调试与审查官方工作流',
      },
      {
        name: 'AI 项目格式',
        href: '/ai/formats',
        icon: 'i-simple-icons-markdown',
        desc: 'world.md / 角色卡 / .adv.md 与 adv check',
      },
    ],
    groups: [
      {
        title: '对话模型与编程 Agent',
        items: [
          {
            name: 'Claude / Claude Code',
            href: 'https://claude.ai/',
            icon: 'i-simple-icons-claude',
            accent: '#d97757',
            tag: 'MCP',
            desc: '长文本设定梳理、口吻润色与终端批量维护',
          },
          {
            name: 'ChatGPT / Codex',
            href: 'https://chatgpt.com/',
            icon: 'i-simple-icons-openai',
            tag: 'CLI',
            desc: '分支头脑风暴、对白起草与 Codex 工程改动',
          },
          {
            name: 'Gemini',
            href: 'https://gemini.google.com/',
            icon: 'i-simple-icons-googlegemini',
            accent: '#4285f4',
            desc: '长上下文设定阅读、多语审校与图文参考',
          },
          {
            name: 'Cursor',
            href: 'https://cursor.com/',
            icon: 'i-simple-icons-cursor',
            tag: 'IDE',
            desc: '代码与剧本同仓协作，直连 MCP 与 Skills',
          },
          {
            name: 'DeepSeek',
            href: 'https://chat.deepseek.com/',
            icon: 'i-simple-icons-deepseek',
            accent: '#4d6bfe',
            desc: '中文对白润色与古风/日常文风快速迭代',
          },
        ],
      },
    ],
  },
  visual: {
    id: 'visual',
    official: [
      {
        name: '@advjs/plugin-runware',
        href: 'https://runware.ai/docs/en/libraries/javascript',
        icon: 'i-ri-image-ai-line',
        isCode: true,
        tag: '插件',
        desc: 'Node 宿主接入 Runware 多模型文生图',
      },
      {
        name: '资源目录协议',
        href: '/guide/assets/catalog',
        icon: 'i-ri-folder-3-line',
        desc: '用 adv/assets.json 管理逻辑 ID、哈希与元信息',
      },
    ],
    groups: [
      {
        title: 'AI 生图与角色一致性',
        items: [
          {
            name: 'ComfyUI',
            href: 'https://www.comfy.org/',
            icon: 'i-ri-flow-chart',
            tag: '本地开源',
            desc: '节点式工作流，锁定画风批量出表情与服装差分',
          },
          {
            name: 'NovelAI',
            href: 'https://novelai.net/image',
            icon: 'i-ri-palette-line',
            tag: '收费',
            desc: '二次元立绘与插画向，适合快速探索人物设定',
          },
          {
            name: 'Scenario',
            href: 'https://www.scenario.com/',
            icon: 'i-ri-apps-2-ai-line',
            tag: '团队',
            desc: '风格一致的游戏资产生成与美术规范维护',
          },
          {
            name: '原生多模态生图',
            icon: 'i-ri-magic-line',
            tag: 'ChatGPT / Gemini / FLUX',
            desc: '自然语言迭代构图、光影与局部表情微调',
          },
        ],
      },
      {
        title: '背景、矢量与经典图库',
        items: [
          {
            name: 'Haikei',
            href: 'https://app.haikei.app/',
            icon: 'i-ri-shapes-line',
            tag: 'SVG',
            desc: '生成几何、波浪与渐变 SVG，适合 UI 与转场底图',
          },
          {
            name: 'fffuel',
            href: 'https://fffuel.co/',
            icon: 'i-ri-contrast-2-line',
            tag: '免费 SVG',
            desc: 'SVG 纹理与装饰生成器合集（含 bbburst 等）',
          },
          {
            name: 'itch.io · VN Assets',
            href: 'https://itch.io/game-assets/tag-visual-novel',
            icon: 'i-simple-icons-itchdotio',
            accent: '#fa5c5c',
            tag: '图库',
            desc: '独立创作者分享的视觉小说立绘、背景与 UI 套件',
          },
          {
            name: '爱给网 · 文字游戏',
            href: 'https://www.aigei.com/avg',
            icon: 'i-ri-gallery-line',
            tag: '中文素材',
            desc: '中文场景常用的 AVG 背景、立绘和界面素材站',
          },
          {
            name: 'Galgame 素材站汇总',
            href: 'https://zhuanlan.zhihu.com/p/394051701',
            icon: 'i-simple-icons-zhihu',
            accent: '#0066ff',
            tag: '索引',
            desc: '知乎整理的经典视觉小说传统图库目录',
          },
        ],
      },
    ],
  },
  voice: {
    id: 'voice',
    official: [
      {
        name: '作者语音模块',
        href: '/guide/authoring-voice',
        icon: 'i-ri-mic-ai-line',
        desc: '音色设计、试听选用、逐字对齐与对白绑定',
      },
      {
        name: '@advjs/plugin-qwen-tts',
        icon: 'i-simple-icons-qwen',
        accent: '#615ced',
        isCode: true,
        tag: '本地 MLX',
        desc: '本地 MLX 环境接入 Qwen 语音合成',
      },
      {
        name: '@advjs/plugin-breeze-tts',
        icon: 'i-ri-voice-ai-line',
        isCode: true,
        tag: 'Xinference',
        desc: '本地接入 Breeze-TTS-2，支持描述设计与参考音色',
      },
      {
        name: '@advjs/plugin-openai',
        icon: 'i-simple-icons-openai',
        isCode: true,
        tag: './voice',
        desc: '可信作者宿主接入云端 OpenAI TTS',
      },
    ],
    groups: [
      {
        title: '开源本地与云端语音工具',
        items: [
          {
            name: 'Qwen3-TTS',
            href: 'https://github.com/QwenLM/Qwen3-TTS',
            icon: 'i-simple-icons-qwen',
            accent: '#615ced',
            tag: '开源',
            desc: '多语言语音合成与音色设计模型',
          },
          {
            name: 'Breeze-TTS-2',
            href: 'https://huggingface.co/BreezeBlue/Breeze-TTS-2',
            icon: 'i-simple-icons-huggingface',
            accent: '#ff9d00',
            tag: '开源',
            desc: '偏重中文表现力与情绪控制的开源语音模型',
          },
          {
            name: 'CosyVoice',
            href: 'https://github.com/FunAudioLLM/CosyVoice',
            icon: 'i-simple-icons-github',
            tag: '开源',
            desc: '适合中文对话场景的语音生成与控制方案',
          },
          {
            name: 'GPT-SoVITS',
            href: 'https://github.com/RVC-Boss/GPT-SoVITS',
            icon: 'i-simple-icons-github',
            tag: '开源',
            desc: '社区常用的少样本语音微调与合成工具',
          },
          {
            name: 'Fish Audio',
            href: 'https://fish.audio/',
            icon: 'i-simple-icons-fishaudio',
            tag: '开源 / 托管',
            desc: '开源推理与云端托管并存，支持多语言自然配音',
          },
          {
            name: 'ElevenLabs',
            href: 'https://elevenlabs.io/',
            icon: 'i-simple-icons-elevenlabs',
            tag: '云端',
            desc: '成熟云端配音平台，适合多语种角色原型试听',
          },
        ],
      },
    ],
  },
  music: {
    id: 'music',
    official: [
      {
        name: '背景音乐与主题曲',
        href: '/guide/authoring-music',
        icon: 'i-ri-music-ai-line',
        desc: '方案管理、导入试听、节点绑定与 Suno 回流',
      },
      {
        name: '@advjs/plugin-google-lyria',
        icon: 'i-simple-icons-deepmind',
        accent: '#4285f4',
        isCode: true,
        tag: '插件',
        desc: '官方 Google Lyria 适配器，生成待审核 BGM 母版',
      },
      {
        name: '音频运行时指南',
        href: '/guide/audio',
        icon: 'i-ri-equalizer-2-line',
        desc: 'bgm / sfx / 环境音与对白自动 ducking 规则',
      },
    ],
    groups: [
      {
        title: 'AI 作曲与音效生成',
        items: [
          {
            name: 'Suno',
            href: 'https://suno.com/',
            icon: 'i-simple-icons-suno',
            tag: 'AI 作曲',
            desc: '自定义歌词与风格生成配乐/主题曲，下载后回流素材库',
          },
          {
            name: 'Google Lyria',
            href: 'https://deepmind.google/models/lyria/',
            icon: 'i-simple-icons-deepmind',
            accent: '#4285f4',
            tag: '官方适配',
            desc: '高质量 AI 音乐生成模型，支持本地作者宿主调用',
          },
          {
            name: 'Udio',
            href: 'https://www.udio.com/',
            icon: 'i-ri-disc-line',
            tag: 'AI 编曲',
            desc: '按风格和段落细化编曲，适合情绪层次丰富的插曲',
          },
          {
            name: 'ElevenLabs SFX',
            href: 'https://elevenlabs.io/sound-effects',
            icon: 'i-simple-icons-elevenlabs',
            tag: 'AI 音效',
            desc: '文本描述生成环境音、脚步声与交互音效',
          },
        ],
      },
      {
        title: '免版税与经典音库',
        items: [
          {
            name: 'WOW Sound',
            href: 'https://wowsound.com/royalty-free-music-for-visual-novel.aspx',
            icon: 'i-ri-headphone-line',
            tag: '免版税',
            desc: '面向视觉小说制作的免版税音乐与音效合集',
          },
          {
            name: 'DOVA-SYNDROME',
            href: 'https://dova-s.jp/',
            icon: 'i-ri-rhythm-line',
            tag: '日系免费',
            desc: '日系 AVG 常用免费 BGM/音效站（注意单曲署名要求）',
          },
          {
            name: 'Freesound',
            href: 'https://freesound.org/',
            icon: 'i-ri-sound-module-line',
            tag: 'CC 许可',
            desc: '社区环境音、拟音与采样库，补足场景氛围细节',
          },
          {
            name: 'Kenney Audio',
            href: 'https://kenney.nl/assets/category:Audio',
            icon: 'i-ri-gamepad-line',
            tag: 'CC0',
            desc: 'CC0 开源 UI 点击、提示与常用游戏音效包',
          },
        ],
      },
    ],
  },
  motion: {
    id: 'motion',
    official: [
      {
        name: 'VRM 模型编辑器',
        href: '/guide/editor/vrm',
        icon: 'i-ri-body-scan-line',
        desc: '预览与调整 3D 角色表情、动作与镜头视角',
      },
      {
        name: '@advjs/plugin-three',
        icon: 'i-simple-icons-threedotjs',
        isCode: true,
        tag: '3D 插件',
        desc: '按需接入 Three.js 3D 舞台渲染能力',
      },
      {
        name: '@advjs/plugin-babylon',
        icon: 'i-simple-icons-babylondotjs',
        accent: '#bb464b',
        isCode: true,
        tag: '3D 插件',
        desc: '按需接入 Babylon.js 3D 场景与模型能力',
      },
    ],
    groups: [
      {
        title: 'VRM 角色与动作数据',
        items: [
          {
            name: 'VRoid Studio',
            href: 'https://vroid.com/studio',
            icon: 'i-ri-user-smile-line',
            tag: '免费桌面',
            desc: '零基础定制二次元 VRM 角色模型',
          },
          {
            name: 'VRoid Hub',
            href: 'https://hub.vroid.com/',
            icon: 'i-ri-store-2-line',
            tag: '模型库',
            desc: '查找可测试或按许可使用的社区 VRM 模型',
          },
          {
            name: 'Alicia VRM',
            href: 'https://3d.nicovideo.jp/alicia/',
            icon: 'i-ri-box-3-line',
            tag: '测试模型',
            desc: '经典免费测试用 VRM 角色模型',
          },
          {
            name: 'Mixamo',
            href: 'https://www.mixamo.com/',
            icon: 'i-simple-icons-adobe',
            accent: '#ff0000',
            tag: '免费动作',
            desc: 'Adobe 出品，3D 角色自动绑定与动作数据下载',
          },
        ],
      },
      {
        title: 'Web 动效与前端组件',
        items: [
          {
            name: 'Vue Bits',
            href: 'https://vue-bits.dev/',
            icon: 'i-simple-icons-vuedotjs',
            accent: '#42b883',
            tag: 'Vue 动效',
            desc: 'Vue 交互与动效组件参考，适合自定义演出段落',
          },
          {
            name: 'GSAP',
            href: 'https://gsap.com/',
            icon: 'i-simple-icons-gsap',
            accent: '#0ae448',
            tag: '时间轴',
            desc: '成熟 Web 动画库，编排复杂转场与镜头推进',
          },
          {
            name: 'Iconify',
            href: 'https://iconify.design/',
            icon: 'i-simple-icons-iconify',
            accent: '#1769aa',
            tag: '图标集',
            desc: '统一开源图标索引，配合 UnoCSS 用于界面标识',
          },
        ],
      },
    ],
  },
  compliance: {
    id: 'compliance',
    groups: [
      {
        items: [
          {
            name: 'adv/assets.json 资源目录',
            href: '/guide/assets/catalog',
            icon: 'i-ri-database-2-line',
            tag: '强约束',
            desc: '登记逻辑 ID、SHA-256 与生成版本，剧本与文件解耦',
          },
          {
            name: 'ASSETS.md 来源清单',
            icon: 'i-ri-file-list-3-line',
            tag: '项目根目录',
            desc: '记录素材来源、作者署名、AI 工具与使用许可',
          },
          {
            name: 'YunBox 托管源素材',
            href: '/guide/assets/yunbox',
            icon: 'i-ri-cloud-line',
            tag: '大文件',
            desc: 'PSD、工程文件与无损母版托管至自有对象存储',
          },
          {
            name: 'COS 静态发布规范',
            href: '/guide/assets/cos',
            icon: 'i-ri-shield-check-line',
            tag: '版本化',
            desc: '按版本化清单对外发布静态资源',
          },
        ],
      },
    ],
  },
}

/**
 * Explicit safelist for UnoCSS presetIcons.
 * Docs' Vite config does not scan plain `.ts` data modules by default.
 */
export const resourceIconSafelist: string[] = [
  ...new Set([
    ...pipelineStages.flatMap(stage => [
      stage.icon,
      ...stage.logos.map(logo => logo.icon),
    ]),
    ...Object.values(resourceSections).flatMap(section => [
      ...(section.official ?? []).map(item => item.icon),
      ...section.groups.flatMap(group => group.items.map(item => item.icon)),
    ]),
  ]),
]
