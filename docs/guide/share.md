# 分享与社交卡片

ADV.JS 提供了一套跨作品复用的分享契约，用于让互动故事在 QQ、微信、X 等平台呈现完整的链接预览卡片，并解决手机端内置浏览器无法直接 `<a download>` 保存海报图的兼容性问题。

## 1. 在 `adv/settings/game.json` 中声明 `share`

所有标准项目均可按需声明可选字段 `share`（类型 `AdvGameShareConfig`）：

```json
{
  "title": "如果全世界都是做题王",
  "description": "买奶茶要先解集合论、压轴题漏写「解：」直接倒扣 12 分！",
  "share": {
    "url": "https://play.advjs.org/exam/",
    "title": "如果全世界都是做题王 — ADV.JS Play",
    "description": "3 分钟点开即玩，生成你的绝密联考成绩单。",
    "image": "/img/og-exam.png",
    "siteName": "ADV.JS Play",
    "locale": "zh-CN",
    "hashtags": ["如果全世界都是做题王", "ADVJS"],
    "playerNameParam": "name"
  }
}
```

| 字段              | 说明                                                            |
| ----------------- | --------------------------------------------------------------- |
| `url`             | 规范分享链接，用于 `og:url`、分享文案、二维码与相对封面路径解析 |
| `title`           | 社交卡片与静态 `<title>`，缺省回退 `gameConfig.title`           |
| `description`     | 社交卡片摘要，缺省回退 `gameConfig.description`                 |
| `image`           | 分享封面图 URL 或项目相对路径（如 `/img/og-cover.png`）         |
| `siteName`        | `og:site_name` 站点名                                           |
| `locale`          | BCP-47 语言标签，写入 `<html lang="...">`（如 `zh-CN`）         |
| `hashtags`        | 格式化分享文案时追加的话题标签（自动补齐 `#`）                  |
| `playerNameParam` | URL 中用于预填昵称的参数名，默认 `name`                         |

## 2. 构建期自动注入社交 Meta

`adv build` 会在编译期通过 `prepareProjectGame` 自动将本地 `share.image` 打包为 `project-assets/<hash>.<ext>`，并由 `setupIndexHtml` 在静态 `index.html` 中注入：

- `<title>` 与 `<html lang>`（无需等 JS 执行完成）
- Open Graph：`og:type`、`og:title`、`og:description`、`og:url`、`og:site_name`、`og:image`
- QQ 卡片抓取：`itemprop="name"`、`itemprop="description"`、`itemprop="image"`
- Twitter / X：`twitter:card`（有图时为 `summary_large_image`）、`twitter:title`、`twitter:description`、`twitter:image`

若 `share.image` 为相对路径且配置了 `http(s)://` 开头的 `share.url`，构建期会自动解析为绝对 URL（例如 `https://play.advjs.org/exam/project-assets/<hash>.png`），确保外部爬虫可抓取。

### 封面图建议

- 推荐尺寸：**1200 × 630**，PNG 或 JPEG 格式（避免使用 SVG，QQ/微信爬虫普遍忽略 SVG）。
- 重要文字居中留出安全边距，避免在群聊方形缩略图裁剪时丢失标题。

## 3. 手机 QQ / 微信内置浏览器兼容契约

在手机 QQ、微信、微博、钉钉、支付宝等内置 WebView 中：

1. `<a download>` 下载 `data:` URL 图片经常被静默拦截。
2. `navigator.clipboard.writeText` 在部分旧 WebView 或非安全上下文会抛错。

因此公共客户端工具提供了三件套：

- **`useAdvShare()`**（`@advjs/client`）：读取 `gameConfig.share`，维护 `playerName`（支持 URL 参数与 `localStorage` 持久化）、`shareUrl`、`isSocialWebView`、预览弹窗状态与复制提示。
- **`<AdvShareModal />`**（`@advjs/client`）：将生成的海报渲染为 `<img>`，提示手机用户「长按保存或转发」，同时提供「下载原图 PNG」与「复制战绩文案去群里晒」按钮。
- **工具函数**（`@advjs/client`）：`isEmbeddedSocialWebView`、`resolveShareUrl`、`readSharedPlayerName`、`formatShareText`、`copyShareText`（带 `<textarea>` + `execCommand('copy')` 回退）、`renderQrCodeToCanvas`（按需懒加载 `qrcode` 绘制到 Canvas）。

## 4. 最小接入示例

```vue
<script setup lang="ts">
import { formatShareText, renderQrCodeToCanvas, useAdvShare } from '@advjs/client'

const share = useAdvShare()

async function openShareCard() {
  const canvas = document.createElement('canvas')
  canvas.width = 900
  canvas.height = 1200
  const ctx = canvas.getContext('2d')!
  // ...绘制海报内容...
  await renderQrCodeToCanvas(ctx, share.shareUrl.value, { x: 680, y: 980, size: 140 })

  const text = formatShareText({
    title: '如果全世界都是做题王',
    endingTitle: '解法变简单了',
    scoreText: '132/150 分',
    playerName: share.playerName.value,
    url: share.shareUrl.value,
    hashtags: share.shareHashtags.value,
  })
  share.openPreview({ dataUrl: canvas.toDataURL('image/png'), filename: 'score-card.png', text })
}
</script>

<template>
  <button @click="openShareCard">
    生成分享卡片
  </button>
  <AdvShareModal
    v-model:open="share.previewOpen.value"
    :image-url="share.previewImageUrl.value"
    :share-text="share.shareText.value"
    :is-social-web-view="share.isSocialWebView"
    :notice="share.notice.value"
    @download="share.downloadPreview"
    @copy-text="share.copyText()"
  />
</template>
```

> 完整的实战参考见 [`demo/exam-world/components/AdvEnd.vue`](https://github.com/YunYouJun/advjs/blob/main/demo/exam-world/components/AdvEnd.vue)。
