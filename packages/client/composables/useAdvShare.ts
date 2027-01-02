import { computed, ref, watch } from 'vue'
import { downloadDataUrlAsImage } from '../utils/screenshots'
import {
  copyShareText,
  isEmbeddedSocialWebView,
  readSharedPlayerName,
  resolveShareUrl,
  saveSharedPlayerName,
} from '../utils/share'
import { useGameConfig } from './config'

export interface OpenAdvSharePreviewOptions {
  dataUrl: string
  filename?: string
  text?: string
}

export interface UseAdvShareOptions {
  storageKey?: string
}

/** Shared state and helpers for social card previews, copy text, and mobile WebView saving. */
export function useAdvShare(options: UseAdvShareOptions = {}) {
  const game = useGameConfig()
  const shareConfig = computed(() => game.value.share)
  const paramName = computed(() => shareConfig.value?.playerNameParam || 'name')
  const storageKey = computed(() => {
    if (options.storageKey)
      return options.storageKey
    const namespace = game.value.progression?.id || game.value.title || 'default'
    return `advjs:share:player-name:${namespace}`
  })

  const playerName = ref(readSharedPlayerName(paramName.value, storageKey.value))
  const previewOpen = ref(false)
  const previewImageUrl = ref('')
  const previewFilename = ref('advjs-share-card.png')
  const shareText = ref('')
  const notice = ref('')
  const isSocialWebView = isEmbeddedSocialWebView()

  watch(playerName, (next) => {
    saveSharedPlayerName(next, storageKey.value)
  })

  const shareUrl = computed(() => resolveShareUrl(shareConfig.value?.url))

  const shareTitle = computed(() =>
    shareConfig.value?.title || game.value.title || 'ADV.JS',
  )

  const shareHashtags = computed(() => shareConfig.value?.hashtags ?? [])

  function openPreview(payload: OpenAdvSharePreviewOptions) {
    previewImageUrl.value = payload.dataUrl
    if (payload.filename)
      previewFilename.value = payload.filename
    if (payload.text !== undefined)
      shareText.value = payload.text
    notice.value = isSocialWebView
      ? '检测到内置浏览器：请长按图片保存或转发给群友。'
      : ''
    previewOpen.value = true
  }

  function closePreview() {
    previewOpen.value = false
  }

  function downloadPreview() {
    if (!previewImageUrl.value)
      return
    downloadDataUrlAsImage(previewImageUrl.value, previewFilename.value)
    notice.value = isSocialWebView
      ? '已触发下载；若内置浏览器拦截，请直接长按上方图片保存。'
      : '分享卡片 PNG 已开始下载！'
  }

  async function copyText(text?: string) {
    const content = text ?? shareText.value
    const ok = await copyShareText(content)
    notice.value = ok
      ? '战绩文案已复制，快去 QQ 群 / 微信群粘贴吧！'
      : '自动复制失败，请手动选中上方文案复制。'
    return ok
  }

  return {
    shareConfig,
    shareUrl,
    shareTitle,
    shareHashtags,
    playerName,
    previewOpen,
    previewImageUrl,
    previewFilename,
    shareText,
    notice,
    isSocialWebView,
    openPreview,
    closePreview,
    downloadPreview,
    copyText,
  }
}
