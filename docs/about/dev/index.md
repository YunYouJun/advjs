# 开发

介绍开发过程中的相关内容。如果您想要参与开发，也许这会对你有所帮助。

这里也会是开发过程中的开发笔记，解释一些对应内容为何这么写。

## Written By

<Technology title="VSCode" link="https://code.visualstudio.com/"><template #icon><div i-logos-visual-studio-code /></template></Technology>
<Technology title="Vue" link="https://v3.vuejs.org/"><template #icon><div i-logos-vue /></template></Technology>
<Technology title="Sass" link="https://sass-lang.com/"><template #icon><div i-logos-sass /></template></Technology>
<Technology title="TypeScript" link="https://typescriptlang.org/"><template #icon><div i-logos-typescript-icon /></template></Technology>
<Technology title="Markdown" link="https://daringfireball.net/projects/markdown/"><template #icon><div i-logos-markdown /></template></Technology>
<Technology title="YAML" link="https://yaml.org/"><template #icon><div i-file-icons:yaml-alt4 /></template></Technology>

## Powered By

<Technology title="Vite" link="https://vitejs.dev/"><template #icon><div i-logos-vitejs /></template></Technology>
<Technology title="UnoCSS" link="https://github.com/unocss/unocss"><template #icon><div i-logos-unocss /></template></Technology>
<Technology title="pnpm" link="https://daringfireball.net/projects/markdown/"><template #icon><div i-vscode-icons:file-type-light-pnpm /></template></Technology>
<Technology title="Git" link="https://git-scm.com/"><template #icon><div i-logos-git-icon /></template></Technology>
<Technology title="Node" link="https://nodejs.dev/"><template #icon><div i-logos-nodejs-icon /></template></Technology>
<Technology title="macOS" link="https://www.apple.com/macos/"><template #icon><div i-vscode-icons:folder-type-macos /></template></Technology>

## Deployed By

<Technology title="GitHub" link="https://github.com/"><template #icon><div i-logos-github-icon /></template></Technology>
<Technology title="Cloudflare" link="https://pages.cloudflare.com/"><template #icon><div i-logos-cloudflare /></template></Technology>
<Technology title="Vercel" link="https://vercel.com/"><template #icon><div i-logos-vercel-icon /></template></Technology>

## 技术选型备注

- **工具函数**：使用支持 Tree Shaking 的 [VueUse](https://vueuse.org/) 实现全屏、亮暗切换等通用交互能力。
- **样式与图标**：使用 [UnoCSS](https://github.com/unocss/unocss) 原子化样式，结合 [`@unocss/preset-icons`](https://github.com/unocss/unocss/tree/main/packages/preset-icons#readme)、[Iconify](https://github.com/iconify/iconify) 与 [Icones](https://icones.js.org/) 按需加载图标。
- **状态管理**：基于 Vue 响应式特性维护全局状态。
