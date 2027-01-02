# 如果全世界都是做题王

2027 年全国统一生活能力摸底测试（甲卷）——基于 **ADV.JS** 制作的 2D 试卷手绘反差风恶搞文字冒险 Demo（局部彩蛋按需懒加载 Three.js 3D 印章）。

## 特色与能力展示

- **5 章热梗剧情**：如果电话亭免责声明、饮品需求集合论翻车、NVL 情感现代文阅读选择题、“做题王，你的解法怎么变简单了？”名场面、夕阳矮墙翻墙逃跑、引擎下场防作弊抽查与 5 个互斥结局。
- **官方新版品牌 Loading 页**：`pages/index.vue` 使用新版 ADV.JS LOGO（`AdvBrandLogo`），支持点击或 Enter / Space 立即跳过。
- **两个自定义互动组件**（`runtime-plugins/`）：
  - `ExamSheetActivity.vue`：机读答题卡 + 15 秒压迫感倒计时 + 默认未勾选「解：」暴击暗坑。
  - `AntiCheatActivity.vue`：二周目记忆预警 + 会逃跑 3 次的「拒检并交白卷」按钮 + 懒加载 Three.js 3D 鬼畜印章（`ExamGag3DStage.vue`）。
- **离线合成无版权音频**：`scripts/generate-audio.mjs` 使用 PCM + `ffmpeg` 生成 2 首循环 BGM 与 5 个喜剧 SFX，并登记至 `adv/assets.json` 与 `adv/audio/mixer.json`。
- **传播钩子**：结算成绩单（`components/AdvEnd.vue`）支持 Canvas 一键导出 900×1200 PNG 战绩卡；封面与结算页均可「偷看 `.adv.md` 剧本」。

## 常用命令

在仓库根目录或 `demo/exam-world/` 下运行：

```bash
# 本地开发试玩
pnpm demo:exam

# 重新生成无版权 BGM / SFX 与 catalog 哈希
pnpm -C demo/exam-world run assets:audio

# 静态校验
pnpm -C demo/exam-world exec adv check

# 常规静态构建 / 单 HTML 文件构建
pnpm build:demo:exam
pnpm -C demo/exam-world run build:singlefile
```

## 署名与素材说明

- **小云形象设计**：云游君。
- 当前音频与图片均体积轻量（2 张小云 WebP 约 237 KB、7 个 MP3 约 310 KB、其余为纯文本 SVG），便于离线开发和单文件打包；若后续扩充高清 AI 立绘、CG 或配音至 MB 级，建议参考 `demo/hamster` 托管至 `https://cos.advjs.yunle.fun/games/<slug>/v1/`，避免重资源进入 Git 仓库。
