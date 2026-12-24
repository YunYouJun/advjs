# VRM 模型编辑器

::: tip

- [VRM 模型编辑器](https://vrm.advjs.org): 在线 VRM 模型编辑器（当你使用 3D 能力时，你可能会用到它）
  :::

## 什么是 VRM？

VRM Consortium 于 2019 年在 SIGGRAPH Asia 上介绍了 VRM 格式，
它是一种基于 glTF 的跨平台文件格式，可以处理类人角色/化身(3D模型数据)。
VRM 文件可以在不同的环境中访问，如游戏引擎（Unity、Babylon）、Web等。

VRM 具有以下特点：

- 基于 glTF 2.0 通用 3D 格式，专用于人体骨骼模型
- 可以从人体捕捉数据复现人体动作
- 支持运行时的 VRM 导入：所有的纹理和材质以及骨骼都被包含在一个文件中，方便使用
- 支持面部表情控制（比如笑、眨眼等预设的混合变形）
- 支持三种类型着色器：MToon、Unlit、PBR
- 标准化的眼控（Eye Gaze），可处理使用骨骼、BlendShape 或 UV 控制的视线
- 实现了一种不依赖物理引擎的弹簧物理，可用于设置模型的头发、衣服等
- 可在 VR 中使用第一人称视角
- 可包含模型标题、作者、缩略图、许可证等信息

由于 VRM 应用于人物立绘系统中，基础表现仅需模拟人物衣服与头发的下垂，
因此不依赖物理引擎的弹簧物理省去了大量的物理引擎性能成本。

VRM 被设计为可在加载后立即在程序中进行使用。
被誉为元宇宙入口雏形的 VR Chat 即支持使用标准的 VRM 模型作为虚拟化身。
VRM 官方团队提供了一个针对 Unity 使用 C\# 构建的 SDK — UniVRM。
Pixiv 公司的工程师 OBUCHI Yutaka 于 2019 年的 W3C Developer Meetup 分享了 VRM 在 three.js 上的实现 — three-vrm。
VirtualCast 同样提供了一个基于 Babylon 的 VRM 实现 — babylon-vrm-loader。

> 参见：[What is VRM? What can VRM do?](https://vrm.dev/en/vrm/vrm_about)

本项目基于 [Babylon.js](https://github.com/BabylonJS/Babylon.js) 与 [babylon-vrm-loader](https://github.com/virtual-cast/babylon-vrm-loader)。

## VRM 人物模型编辑器

打开[编辑器](https://vrm.advjs.org)就能用内置的 Orbit 人偶练习。需要自己的角色时，点击「打开模型」或将本地 VRM 0.x 文件拖到窗口中。编辑器在浏览器中读取模型。导入失败时，当前模型和姿势会保留。

1. 在「骨骼」里选择要调整的关节。列表只显示当前模型提供的骨骼。
2. 拖动「自由旋转」球面，按当前观察方向调整姿势。选中球面后也可以按方向键微调，每次 1°，按住 Shift 时每次 5°。在画布空白处拖动可以转动镜头。
3. 拖动画布上的单轴旋转环，或在 X、Y、Z 输入框中填写角度。三种方式操作的是同一关节。点击「重置当前骨骼」可恢复打开模型时该关节的位置和朝向。
4. 用「旋转环」和「平移轴」开关控制画布上的操作手柄。快捷键分别是 `E` 和 `W`。

在「表情」中调整模型提供的预设，在「镜头」中记录当前视角。姿势与表情只在当前页面中预览，刷新页面或成功更换模型会丢失修改。目前尚未提供姿势文件导出。

> [Unity 中的旋转和方向 | 欧拉角和四元数](https://docs.unity3d.com/cn/2019.4/Manual/QuaternionAndEulerRotationsInUnity.html)

### 与 VRoid 的区别？

> [VRoid Hub](https://hub.vroid.com/)

由于使用 3D 建模软件从零开始创建人物模型十分复杂且耗费时间，制作一个完整的 3D 模型通常需要两三周时间。
Pixiv 开发了 VRoid Studio（如图~\ref{fig:vroid-studio}），并在其中预置了可商业使用的人物模型与素材，用户可以基于此快速创建 3D 模型，并可将其导出为 VRM 格式在 VR/AR 中查看使用。
此外它还搭建了一个 VRM 模型上传分享平台 VRoid Hub，这有助于用户之间对模型进行分享与改进。

VRoid 是官方的 VRM 模型制作客户端，但其并未提供动作数据导出功能。

## FAQ

- [Do VRoid Studio's sample models come with conditions of use?](https://vroid.pixiv.help/hc/en-us/articles/4402614652569-Do-VRoid-Studio-s-sample-models-come-with-conditions-of-use-)
