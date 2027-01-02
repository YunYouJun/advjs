---
description: ADV.JS AI 时代 AVG 创作资源导航，涵盖剧本 Agent、立绘与背景、配音 TTS、音乐音效、VRM 3D、Web 动效及素材合规管理。
---

<script setup>
import AiResourcePipeline from '../.vitepress/theme/components/AiResourcePipeline.vue'
import ResourceSection from '../.vitepress/theme/components/ResourceSection.vue'
</script>

# 相关资源

按 AVG 制作管线整理 ADV.JS 官方入口与常用外部工具。想先了解完整工作流与成品效果，可查看 [AI 创作总览](/ai/)和[案例展示](/resources/showcases)。

<AiResourcePipeline />

## 剧本创作与 Agent 协作 {#script-and-agents}

以可审阅的 `.adv.md` 剧本和角色卡为事实源；AI 辅助起草与校验，编译为 `RuntimeProgram` 后运行时不强制依赖模型。

<ResourceSection section="script" />

## 视觉素材（立绘、背景与 CG） {#visual-assets}

兼顾 AI 生图工作流与传统图库，建议在剧本中统一使用逻辑 ID 引用素材。

<ResourceSection section="visual" />

## 角色配音与语音 {#voice-and-tts}

先建立版本化音色档案，再按稳定台词生成候选并试听选用，避免未经审核的结果直接进入发布构建。

<ResourceSection section="voice" />

::: warning 声音克隆合规提示
使用参考音频克隆或微调音色前，必须取得配音员或版权方明确授权，并在项目内留存来源与授权记录。
:::

## 音乐与音效 {#music-and-sfx}

试听确认后绑定到章节或剧情节点；AI 生成音频建议重点检查循环接缝与对白混音比例。

<ResourceSection section="music" />

## 3D、VRM 与演出动效 {#3d-and-motion}

按需叠加 VRM 角色模型与 Web 动画库，普通 2D 作品无需引入额外运行时体积。

<ResourceSection section="motion" />

## 素材管理与合规建议 {#assets-and-licensing}

把不同工具产出的文件纳入统一清单，减少协作断链与发布遗漏。

<ResourceSection section="compliance" />

::: tip 授权检查与资源投稿
公开发布或商业发行前请核对所用 AI 平台与素材库的商用、再分发及署名条款。欢迎到 [ADV.JS GitHub 仓库](https://github.com/YunYouJun/advjs)提交 Issue 或 PR 补充优质资源。
:::
