<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { useGameUiTheme } from '../../composables/useGameUiTheme'

const props = defineProps<{
  open: boolean
  imageUrl: string
  filename?: string
  title?: string
  shareText?: string
  isSocialWebView?: boolean
  notice?: string
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  'download': []
  'copyText': []
}>()

const { colorScheme, style: themeStyle } = useGameUiTheme()

function close() {
  emit('update:open', false)
}

function handleKeydown(event: KeyboardEvent) {
  if (props.open && event.key === 'Escape') {
    event.stopPropagation()
    close()
  }
}

watch(() => props.open, (isOpen) => {
  if (typeof window === 'undefined')
    return
  if (isOpen)
    window.addEventListener('keydown', handleKeydown)
  else
    window.removeEventListener('keydown', handleKeydown)
}, { immediate: true })

onBeforeUnmount(() => {
  if (typeof window !== 'undefined')
    window.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="adv-share-modal"
      data-adv-ui="game"
      :data-adv-color-scheme="colorScheme"
      :style="themeStyle"
      role="dialog"
      aria-modal="true"
      :aria-label="title || '分享卡片预览'"
      @click.self="close"
    >
      <div class="adv-share-modal__panel">
        <header class="adv-share-modal__head">
          <h3>{{ title || '分享卡片预览' }}</h3>
          <button
            type="button"
            class="adv-share-modal__close"
            aria-label="关闭分享预览"
            @click="close"
          >
            关闭
          </button>
        </header>

        <slot name="extra" />

        <p
          class="adv-share-modal__tip"
          :class="{ 'is-highlight': isSocialWebView }"
        >
          手机 QQ / 微信请直接长按上方图片保存或转发给群友
        </p>

        <div class="adv-share-modal__stage">
          <img
            v-if="imageUrl"
            :src="imageUrl"
            :alt="title || '分享卡片'"
            class="adv-share-modal__img"
          >
        </div>

        <p v-if="notice" class="adv-share-modal__notice" role="status" aria-live="polite">
          {{ notice }}
        </p>

        <textarea
          v-if="shareText"
          class="adv-share-modal__copy-box"
          :value="shareText"
          readonly
          rows="3"
          aria-label="分享文案预览"
          @focus="($event.target as HTMLTextAreaElement)?.select()"
        />

        <footer class="adv-share-modal__actions">
          <button
            type="button"
            class="adv-share-modal__btn adv-share-modal__btn--primary"
            @click="emit('download')"
          >
            下载原图 PNG
          </button>
          <button
            v-if="shareText"
            type="button"
            class="adv-share-modal__btn adv-share-modal__btn--secondary"
            @click="emit('copyText')"
          >
            复制战绩文案去群里晒
          </button>
          <button
            type="button"
            class="adv-share-modal__btn adv-share-modal__btn--ghost"
            @click="close"
          >
            完成
          </button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.adv-share-modal {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: clamp(0.75rem, 3vw, 1.5rem);
  background: rgb(15 23 42 / 72%);
  backdrop-filter: blur(4px);
}

.adv-share-modal__panel {
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
  width: min(100%, 30rem);
  max-height: min(92vh, 52rem);
  overflow: auto;
  box-sizing: border-box;
  padding: clamp(0.9rem, 2.8vw, 1.25rem);
  border: 1.5px solid var(--adv-c-text-1, #1e2430);
  border-radius: var(--adv-control-radius, 6px);
  background: var(--adv-c-bg, #faf6ec);
  color: var(--adv-c-text-1, #1e2430);
  font-family: var(--adv-font-family, -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif);
  box-shadow: 0 24px 48px rgb(15 23 42 / 34%);
}

.adv-share-modal__head {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.adv-share-modal__head h3 {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 700;
}

.adv-share-modal__close {
  min-height: 44px;
  padding: 0 0.85rem;
  border: 1px solid var(--adv-c-text-3, #94a3b8);
  border-radius: var(--adv-control-radius, 4px);
  background: transparent;
  color: var(--adv-c-text-1, #1e2430);
  font: inherit;
  font-size: 0.88rem;
  font-weight: 600;
  cursor: pointer;
}

.adv-share-modal__tip {
  flex-shrink: 0;
  margin: 0;
  padding: 0.45rem 0.65rem;
  border-radius: var(--adv-control-radius, 4px);
  background: var(--adv-c-bg-alt, #f1e9d8);
  color: var(--adv-c-text-2, #475569);
  font-size: 0.84rem;
  line-height: 1.45;
  text-align: center;
}

.adv-share-modal__tip.is-highlight {
  border: 1px solid var(--adv-c-primary, #b91c1c);
  color: var(--adv-c-primary, #b91c1c);
  font-weight: 700;
}

.adv-share-modal__stage {
  display: flex;
  justify-content: center;
  padding: 0.35rem;
  border-radius: var(--adv-control-radius, 4px);
  background: rgb(15 23 42 / 6%);
}

.adv-share-modal__img {
  display: block;
  max-width: 100%;
  max-height: 46vh;
  width: auto;
  height: auto;
  border-radius: 4px;
  box-shadow: 0 8px 20px rgb(15 23 42 / 18%);
  -webkit-touch-callout: default;
  user-select: auto;
}

.adv-share-modal__notice {
  flex-shrink: 0;
  margin: 0;
  color: var(--adv-c-focus, #1d4ed8);
  font-size: 0.86rem;
  font-weight: 700;
  text-align: center;
}

.adv-share-modal__copy-box {
  flex-shrink: 0;
  width: 100%;
  box-sizing: border-box;
  min-height: 4.5rem;
  padding: 0.55rem 0.65rem;
  border: 1px solid var(--adv-c-text-3, #cbd5e1);
  border-radius: var(--adv-control-radius, 4px);
  background: var(--adv-c-bg-alt, #fffdf7);
  color: var(--adv-c-text-1, #1e2430);
  font: inherit;
  font-size: 0.82rem;
  line-height: 1.45;
  resize: none;
}

.adv-share-modal__actions {
  display: flex;
  flex-shrink: 0;
  flex-wrap: wrap;
  gap: 0.55rem;
}

.adv-share-modal__btn {
  flex: 1 1 auto;
  min-height: 44px;
  padding: 0.5rem 0.95rem;
  border-radius: var(--adv-control-radius, 4px);
  font: inherit;
  font-size: 0.92rem;
  font-weight: 700;
  cursor: pointer;
}

.adv-share-modal__btn--primary {
  border: 1.5px solid var(--adv-c-primary, #b91c1c);
  background: var(--adv-c-primary, #b91c1c);
  color: #ffffff;
}

.adv-share-modal__btn--secondary {
  border: 1.5px solid var(--adv-c-text-1, #1e2430);
  background: var(--adv-c-bg-alt, #fffdf7);
  color: var(--adv-c-text-1, #1e2430);
}

.adv-share-modal__btn--ghost {
  border: 1px solid var(--adv-c-text-3, #94a3b8);
  background: transparent;
  color: var(--adv-c-text-2, #475569);
}

.adv-share-modal__close:focus-visible,
.adv-share-modal__btn:focus-visible,
.adv-share-modal__copy-box:focus-visible {
  outline: 2.5px solid var(--adv-c-focus, #1d4ed8);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .adv-share-modal__btn {
    transition: none;
  }
}
</style>
