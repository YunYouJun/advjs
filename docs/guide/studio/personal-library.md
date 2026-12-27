# 在项目间复用角色和场景图片

个人角色库保存角色文件，适合把同一个人物带到另一个故事。场景图片保存在账号的私有项目空间，跟随项目同步。两项功能目前只在本机联调环境开放，使用虚构的云乐坊测试身份。请用测试项目和素材体验。

## 启动联调环境

在包含 Studio 服务的 `YunLeFun/api` 工作区中，按 `docs/services/advjs-studio.md` 安装依赖，执行以下命令。保持这个终端运行，默认的内存数据库会在服务退出时清空。

```sh
pnpm build
node test/_fixtures/advjs-studio-local.mjs
```

在已安装依赖的 ADV.JS 仓库根目录另开终端，构建工作区依赖并启动 Web Studio。

```sh
pnpm prepare:workspace studio-ios
VITE_ADVJS_STUDIO_API_ORIGIN=http://127.0.0.1:4380 pnpm -C apps/studio dev --host 127.0.0.1 --port 3455 --strictPort
```

用浏览器打开 `http://127.0.0.1:3455`。请保持该地址与服务端登记的登录回调来源一致，并允许浏览器使用会话存储。

要在同一台 Mac 的模拟器上联调原生 Studio，先准备离线资源。

```sh
pnpm -C apps/studio-ios build:engine
pnpm -C apps/studio-ios build:samples
pnpm -C apps/studio-ios build:player
```

用 Xcode 打开 `apps/studio-ios/StudioApp.xcodeproj`。在 StudioApp 的 Run 环境变量中设置 `ADVJS_STUDIO_API_ORIGIN=http://127.0.0.1:4380`，用 Debug 配置运行。应用只接受回环地址。结束联调后移除环境变量并重启客户端。

## 复用角色

1. 在 Web Studio 工作区打开「角色」，或在 iPhone、iPad 项目的内容列表中打开「角色」。点击「个人角色库」并登录。两端都选择同一测试身份。
2. 在「当前项目」中选一个已保存的角色，点击「存入角色库」。在另一项目打开角色库，按名字或 ID 搜索，点击「导入项目」（原生端为「导入」）。
3. 用已有的角色编辑器修改名字并保存。重新打开角色库，点击「更新角色库」，核对名字和 ID 后确认。回到第一台设备刷新角色库，再导入更新。

角色按文件中的 `id` 匹配。重命名文件不会改变身份，已有同 ID 文件会沿用原路径。覆盖不同内容前会要求确认。若有未保存的草稿、同 ID 的多个文件或另一个设备已更新角色，先处理本地冲突并刷新角色库。

角色库传递完整的 Markdown，包括自定义字段和正文。引用的立绘和语音仍属于项目，跨项目复用时需要在目标项目的[资源目录](/guide/assets/catalog)中提供相应素材。

## 上传与同步场景图片

1. 在 Web Studio 的「工作区 → 场景」新建或编辑场景，选择本地图片并保存。此时图片只在项目中。
2. 在场景中点击「上传图片」，成功后点「云端预览」。预览使用临时地址，项目继续保存资源 ID。单文件上限为 16 MiB。
3. 回到工作区点击「云同步」并确认。单独上传图片只保存图片字节，同步项目才会带上场景和资源目录。在另一个浏览器中使用相同测试账号和项目 ID，同步后重新打开场景核对图片。
4. 在 iPhone 或 iPad 的「设置 → 云端同步 → 云端项目」找到这个项目，点击「下载工作副本」。打开副本中的场景，可以按资源 ID 查看图片。改名会保留引用，主动替换图片后才会改用新文件的路径。

要在试玩时显示图片，请在章节中用[背景指令](/guide/advscript/code#舞台节点)引用场景 ID。下例的场景 ID 是 `pier`，场景名称是「渡口」。地点、时间和内外景描述本身不会切换背景。

````adv
【渡口，黄昏，外景】

```yaml
type: background
name: pier
```

> 船开了。
````

私有预览仅供当前账号使用。向玩家发布游戏时请另行遵循 [COS 素材发布规范](/guide/assets/cos)。
