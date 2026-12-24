# ADV.JS VRM 编辑器

[在线编辑器](https://vrm.advjs.org)用于调试 VRM 0.x 人物姿势、表情和镜头。可以先用内置的 Orbit 练习，或拖入本地模型。操作说明见[VRM 人物模型编辑器](../../docs/guide/editor/vrm.md#vrm-人物模型编辑器)。

在仓库根目录运行以下命令。

```sh
pnpm vrm:dev
pnpm run vrm:build
pnpm exec vue-tsc --noEmit -p editor/vrm/tsconfig.json
pnpm exec vitest run tests/unit/editor/vrm-*.test.ts tests/unit/tooling/vrm-vite-config.test.ts
pnpm exec playwright test --config editor/vrm/playwright.config.ts
```

浏览器回归默认使用 Orbit。在命令前加 `ADVJS_TEST_VRM=/absolute/path/to/character.vrm` 可额外验证连续替换真实模型。模型需要包含头部和臀部骨骼。

手动验收时先在 Orbit 上调整头部，再反复打开同一个本地 VRM，确认每次都能拖动场景中的旋转环。导入损坏文件后检查原姿势仍可编辑。调整相机和父骨骼后，分别用轨迹球、旋转环、数值框和重置按钮检查同一骨骼。
