# AI 示例项目与故事树快速编辑验证

2026-12-27 · macOS，Node.js 26.13.0，pnpm 12.12，Chromium。已在本地构建的 Web Editor 验证，桌面隔离预览仅模拟能力限制，未运行打包后的 Electron 客户端。

## 用《末班渡船》复验

1. 按 [AI 项目格式](/ai/formats#可试玩示例)保存六个文件。在项目根目录运行 `adv check --json`、`adv build --json`，两者均返回 `ok: true`。再用 `adv editor .` 打开，确认从 `start` 进入。示例未提供背景图，舞台为黑底。
2. 在「故事线」单击阿澄的对白可定位源码。从行末「更多操作 → 快速编辑」改写一句话，点「保存并试玩」。核对游戏显示新对白，文件视图与故事线同步更新。
3. 点「接过船票」前往 `arrival#shore`，会看到回家的地图。再次从选择题试玩，点「留在渡口」进入 `#stay`，会看到热茶。编译后的运行时测试还核对了「回家的路」和「灯下的晚茶」两个结局。
4. 在第二个选项行复制 AI 上下文，核对选项 ID 与源码范围。改文案和目标后选择「保存并试玩」，从整组选项中手动选中修改项。无效目标、未保存的源码草稿和磁盘冲突均应阻止写入。

## 验证结果

| 范围                                       | 结果                                                                                                                                                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 文档示例、节点上下文、提案、工作区与故事树 | Vitest 12 个文件共 83 项通过。`tests/unit/core/documented-ai-project.test.ts` 从实际文档取出文件，检查编译、分支和错误引用                                                                                    |
| 游戏界面、主题与共享控件                   | Vitest 6 个文件共 54 项通过，`pnpm exec tsc -p tests/tsconfig.game-theme.json --noEmit` 通过                                                                                                                  |
| Editor                                     | `pnpm -C editor/core typecheck` 与 Nuxt 构建通过，改动的 TypeScript、Vue 文件通过 ESLint                                                                                                                      |
| 浏览器                                     | `tests/e2e/editor-project-flow.spec.ts` 12 项通过。使用本机 Playwright 缓存的 `chromium_headless_shell-1255` 和独立的 Editor 服务，覆盖键盘、源码定位、单项编辑、跨章跳转、存档隔离、浅色界面与自定义选项颜色 |
| 示例包                                     | 解压 `ferry.adv.zip` 后用构建产物打开，在浅色和深色界面分别改写对白、试玩两条路线。玩家记录未变，页面无未捕获异常                                                                                             |
| 独立游戏                                   | 通过本地 HTTP 服务打开 `adv build` 输出，分别从「开始游戏」走完两条路线。旁白分别包含「回家的地图」「另一杯热茶」，继续后均显示默认主题的 `- END -`                                                           |

## 截图附件

已检查 400 px 深色和 220 px 浅色的故事线面板。附件保留在本次验证目录中，未提交图片。

- `story-menu-400-dark-chromium.png`、`story-dialogue-400-dark-chromium.png` 展示常规面板的操作菜单和对白修改。
- `story-menu-220-light-chromium.png`、`story-choice-220-light-chromium.png` 展示窄面板的菜单和选项跳转目标。
- `story-edited-playtest-chromium.png`、`story-choice-playtest-chromium.png` 展示保存后试玩。
- `ferry-choices.png`、`ferry-arrival.png`、`ferry-stay.png` 展示示例包的两条路线。
