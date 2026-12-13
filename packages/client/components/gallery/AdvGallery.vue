<script setup lang="ts">
import type { AdvGalleryItem } from '@advjs/types'
import { useAdvContext } from '@advjs/client'
import { DialogClose, DialogContent, DialogRoot, DialogTitle } from 'reka-ui'
import { computed, ref } from 'vue'
import { useAdvMotionPreference } from '../../composables/useAdvMotionPreference'
import { createExtrasId, useExtrasI18n } from '../../composables/useExtrasI18n'

const { $adv } = useAdvContext()
const { t } = useExtrasI18n()
const motion = useAdvMotionPreference()
const idPrefix = createExtrasId('adv-gallery')
const selected = ref<AdvGalleryItem>()
const items = computed(() => $adv.gameConfig.value.gallery?.items ?? [])
const unlockedIds = computed(() => $adv.gallery?.unlocked.value ?? [])
const unlockedCount = computed(() => items.value.filter(item => unlockedIds.value.includes(item.id)).length)

let returnFocus: HTMLElement | null = null

const lightboxOpen = computed({
  get: () => Boolean(selected.value),
  set: (value: boolean) => {
    if (!value)
      selected.value = undefined
  },
})

function open(item: AdvGalleryItem, event?: MouseEvent) {
  if (unlockedIds.value.includes(item.id)) {
    returnFocus = event?.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    selected.value = item
  }
}

function close() {
  selected.value = undefined
}

function rememberFocus() {
  if (!returnFocus?.isConnected && document.activeElement instanceof HTMLElement)
    returnFocus = document.activeElement
}

function restoreFocus(event: Event) {
  event.preventDefault()
  if (returnFocus?.isConnected)
    returnFocus.focus({ preventScroll: true })
  returnFocus = null
}

async function download(item: AdvGalleryItem) {
  try {
    const response = await fetch(item.src, { mode: 'cors' })
    if (!response.ok)
      throw new Error(`HTTP ${response.status}`)
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${item.id}.${blob.type.includes('png') ? 'png' : 'webp'}`
    anchor.click()
    URL.revokeObjectURL(url)
  }
  catch {
    window.open(item.src, '_blank', 'noopener,noreferrer')
  }
}
</script>

<template>
  <section class="adv-gallery" :data-motion="motion" :aria-labelledby="`${idPrefix}-title`">
    <header class="adv-gallery__header">
      <div>
        <p>{{ t('gallery.eyebrow') }}</p>
        <h1 :id="`${idPrefix}-title`">
          {{ t('gallery.title') }}
        </h1>
      </div>
      <strong>{{ unlockedCount }} / {{ items.length }}</strong>
    </header>

    <div class="adv-gallery__grid">
      <button
        v-for="item in items"
        :key="item.id"
        type="button"
        class="adv-gallery__item"
        :class="{ 'is-locked': !unlockedIds.includes(item.id) }"
        :aria-label="unlockedIds.includes(item.id) ? item.title : t('gallery.lockedLabel')"
        @click="open(item, $event)"
      >
        <img
          v-if="unlockedIds.includes(item.id)"
          :src="item.thumbnail || item.src"
          :alt="item.alt || item.title"
          loading="lazy"
        >
        <span v-else class="adv-gallery__locked-art" aria-hidden="true">?</span>
        <span class="adv-gallery__caption">{{ unlockedIds.includes(item.id) ? item.title : t('gallery.lockedCaption') }}</span>
      </button>
    </div>

    <DialogRoot v-model:open="lightboxOpen">
      <DialogContent
        v-if="selected"
        class="adv-gallery__lightbox"
        :aria-describedby="undefined"
        @open-auto-focus="rememberFocus"
        @close-auto-focus="restoreFocus"
        @click.self="close"
      >
        <DialogTitle class="adv-gallery__sr-title">
          {{ selected.title }}
        </DialogTitle>
        <DialogClose as-child>
          <button class="adv-gallery__close" type="button" :aria-label="t('gallery.close')">
            ×
          </button>
        </DialogClose>
        <img :src="selected.src" :alt="selected.alt || selected.title">
        <footer>
          <div>
            <p>{{ selected.chapterId || 'MEMORY' }}</p>
            <h2>{{ selected.title }}</h2>
          </div>
          <button
            v-if="$adv.gameConfig.value.gallery?.allowDownload !== false"
            type="button"
            @click="download(selected)"
          >
            {{ t('gallery.download') }}
          </button>
        </footer>
      </DialogContent>
    </DialogRoot>
  </section>
</template>

<style scoped>
.adv-gallery {
  --gallery-ink: var(--adv-theme-gallery-ink, var(--adv-gallery-ink, var(--adv-c-text, #f3eee4)));
  --gallery-muted: var(--adv-theme-gallery-muted, var(--adv-gallery-muted, var(--adv-c-text-2, #99a7bf)));
  --gallery-accent: color-mix(
    in srgb,
    var(--adv-theme-gallery-accent, var(--adv-gallery-accent, var(--adv-c-primary, #75ddeb))) 85%,
    var(--adv-c-text, #f3eee4)
  );
  --gallery-surface: var(--adv-theme-gallery-surface, var(--adv-gallery-surface, var(--adv-c-bg-alt, #080d1a)));
  --gallery-radius: var(--adv-control-radius, 4px);
  width: min(76rem, calc(100% - 2rem));
  margin: 0 auto;
  padding: clamp(2rem, 6vw, 5rem) 0;
  color: var(--gallery-ink);
  font-family: var(--adv-font-family, inherit);
}

.adv-gallery__header {
  display: flex;
  align-items: end;
  justify-content: space-between;
  margin-bottom: 2rem;
  border-bottom: 1px solid color-mix(in srgb, var(--gallery-accent), transparent 70%);
  padding-bottom: 1.25rem;
}

.adv-gallery__header p {
  margin: 0;
  color: var(--gallery-accent);
  font: 0.72rem/1.4 monospace;
  letter-spacing: 0.2em;
}

.adv-gallery__lightbox p {
  margin: 0;
  color: color-mix(in srgb, var(--gallery-accent) 45%, #f3eee4);
  font: 0.72rem/1.4 monospace;
  letter-spacing: 0.2em;
}

.adv-gallery__header h1 {
  margin: 0.35rem 0 0;
  font-family: var(--adv-font-serif, serif);
  font-size: clamp(2rem, 5vw, 4rem);
  font-weight: 600;
  line-height: 1.1;
}

.adv-gallery__header strong {
  color: var(--gallery-muted);
  font: 500 1rem/1 monospace;
}

.adv-gallery__grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1rem;
}

.adv-gallery__item {
  position: relative;
  overflow: hidden;
  aspect-ratio: 16 / 9;
  border: 1px solid color-mix(in srgb, var(--gallery-accent), transparent 75%);
  border-radius: var(--gallery-radius);
  background: var(--gallery-surface);
  padding: 0;
  color: var(--gallery-ink);
  font-family: var(--adv-font-family, inherit);
  cursor: pointer;
  transition: border-color var(--adv-motion-duration, 120ms) ease;
}

.adv-gallery__item:not(.is-locked):hover {
  border-color: var(--gallery-accent);
}

.adv-gallery__item:focus-visible {
  outline: 2px solid var(--adv-c-focus, var(--gallery-accent));
  outline-offset: 2px;
}

.adv-gallery__close:focus-visible,
.adv-gallery__lightbox footer button:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--adv-c-focus, #75ddeb) 35%, #f3eee4);
  outline-offset: 2px;
}

.adv-gallery__item img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition:
    transform 280ms ease,
    filter 280ms ease;
}

.adv-gallery__locked-art {
  display: grid;
  width: 100%;
  height: 100%;
  place-items: center;
  background:
    radial-gradient(circle, color-mix(in srgb, var(--gallery-accent), transparent 90%), transparent 55%),
    var(--gallery-surface);
  color: color-mix(in srgb, var(--gallery-accent), transparent 72%);
  font: 500 3rem/1 monospace;
}

.adv-gallery__caption {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  background: linear-gradient(transparent, rgb(4 7 14 / 92%));
  padding: 2rem 0.8rem 0.7rem;
  color: #f3eee4;
  font-size: 0.92rem;
  line-height: 1.4;
  text-align: left;
}

.adv-gallery__item:not(.is-locked):hover img {
  transform: scale(1.025);
}

.adv-gallery[data-motion='reduced'] .adv-gallery__item:not(.is-locked):hover img,
.adv-gallery[data-motion='none'] .adv-gallery__item:not(.is-locked):hover img {
  transform: none;
}

.adv-gallery[data-motion='reduced'] .adv-gallery__item,
.adv-gallery[data-motion='reduced'] .adv-gallery__item img,
.adv-gallery[data-motion='reduced'] .adv-gallery__lightbox footer button,
.adv-gallery[data-motion='reduced'] .adv-gallery__close,
.adv-gallery[data-motion='none'] .adv-gallery__item,
.adv-gallery[data-motion='none'] .adv-gallery__item img,
.adv-gallery[data-motion='none'] .adv-gallery__lightbox footer button,
.adv-gallery[data-motion='none'] .adv-gallery__close {
  transition: none;
}

.adv-gallery__item.is-locked {
  cursor: default;
}

.adv-gallery__sr-title {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.adv-gallery__lightbox {
  position: fixed;
  z-index: 10000;
  inset: 0;
  display: grid;
  background: rgb(2 4 10 / 96%);
  color: #f3eee4;
  grid-template-rows: 1fr auto;
  place-items: center;
}

.adv-gallery__lightbox > img {
  max-width: 100vw;
  max-height: calc(100vh - 7rem);
  object-fit: contain;
}

.adv-gallery__lightbox footer {
  display: flex;
  width: min(70rem, calc(100% - 2rem));
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 1rem 0 1.5rem;
}

.adv-gallery__lightbox h2 {
  margin: 0.3rem 0 0;
  font-family: var(--adv-font-serif, serif);
}
.adv-gallery__lightbox footer button,
.adv-gallery__close {
  border: 1px solid color-mix(in srgb, var(--gallery-accent) 55%, #f3eee4 45%);
  border-radius: var(--gallery-radius);
  background: rgb(9 14 27 / 92%);
  padding: 0.65rem 1rem;
  color: #f3eee4;
  font-family: var(--adv-font-family, inherit);
  cursor: pointer;
  transition:
    border-color var(--adv-motion-duration, 120ms) ease,
    background-color var(--adv-motion-duration, 120ms) ease;
}

.adv-gallery__lightbox footer button:hover,
.adv-gallery__close:hover {
  border-color: color-mix(in srgb, var(--gallery-accent) 45%, #f3eee4);
  background: color-mix(in srgb, var(--gallery-accent), rgb(9 14 27) 82%);
}

.adv-gallery__close {
  position: absolute;
  z-index: 1;
  top: 1rem;
  right: 1rem;
  display: inline-grid;
  place-items: center;
  min-width: 40px;
  min-height: 40px;
  padding: 0.4rem 0.65rem;
  font-size: 1.5rem;
  line-height: 1;
}

@media (max-width: 900px) {
  .adv-gallery__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 520px) {
  .adv-gallery {
    padding-top: 4.5rem;
  }
  .adv-gallery__grid {
    grid-template-columns: 1fr;
  }
}

@media (prefers-reduced-motion: reduce) {
  .adv-gallery__item,
  .adv-gallery__item img,
  .adv-gallery__lightbox footer button,
  .adv-gallery__close {
    transition: none;
  }

  .adv-gallery__item:not(.is-locked):hover img {
    transform: none;
  }
}
</style>
