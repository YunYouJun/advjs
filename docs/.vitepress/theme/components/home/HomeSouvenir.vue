<script setup lang="ts">
import type { Component } from 'vue'
import type { SkinId } from './data/skin-ids'
import { onBeforeUnmount, ref, shallowRef, useTemplateRef } from 'vue'
import { useHomeCopy } from '../../composables/home'
import { useHomeSkin } from '../../composables/skin'

const emit = defineEmits<{ pause: [paused: boolean] }>()
const { skin } = useHomeSkin()
const t = useHomeCopy()
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const panel = shallowRef<Component>()
const failed = ref(false)
const stations = {
  tram: () => import('./skins/tram/TramRadio.vue'),
  romance: () => import('./skins/romance/RomanceBookmark.vue'),
  book: () => import('./skins/book/BookGallery.vue'),
  life: () => import('./skins/life/LifeAlbum.vue'),
  fantasy: () => import('./skins/fantasy/FantasyChart.vue'),
  scifi: () => import('./skins/scifi/ScifiOrbit.vue'),
} satisfies Record<SkinId, () => Promise<{ default: Component }>>

async function open() {
  failed.value = false
  dialog.value?.showModal()
  emit('pause', true)
  try {
    const module = await stations[skin.value]()
    if (dialog.value?.open)
      panel.value = module.default
  }
  catch {
    failed.value = true
  }
}

function close() {
  panel.value = undefined
  emit('pause', false)
}

defineExpose({ open })
onBeforeUnmount(close)
</script>

<template>
  <button type="button" class="souvenir" aria-haspopup="dialog" @click="open">
    <span class="i-ri-bookmark-line" aria-hidden="true" />
    {{ t.souvenir[skin] }} ↗
  </button>
  <dialog ref="dialog" class="keepsake" :aria-label="t.souvenir[skin]" @close="close" @click="event => event.target === dialog && dialog?.close()">
    <div class="keepsake-body">
      <header>
        <b>{{ t.souvenir[skin] }}</b>
        <button type="button" autofocus :aria-label="t.script.close" @click="dialog?.close()">
          <span class="i-ri-close-line" aria-hidden="true" />
        </button>
      </header>
      <component :is="panel" v-if="panel" />
      <button v-else-if="failed" type="button" @click="open">
        {{ t.souvenir.retry }}
      </button>
      <p v-else role="status">
        {{ t.souvenir.loading }}
      </p>
    </div>
  </dialog>
</template>

<style scoped>
.souvenir,
.keepsake header {
  display: flex;
  gap: 6px;
  align-items: center;
}

.souvenir {
  margin-top: 8px;
  min-height: 36px;
  color: var(--vp-c-brand-1);
  font-size: 14px;
  font-weight: 600;
}

.keepsake {
  width: min(480px, 92vw);
  max-height: 85svh;
  margin: auto;
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--vp-c-divider);
  border-radius: 16px;
  padding: 0;
  color: var(--vp-c-text-1);
  background: var(--vp-c-bg);
  font: 15px/1.65 var(--h-system);
}

.keepsake-body {
  padding: 20px;
}

.keepsake::backdrop {
  background: #080e19a6;
}
.keepsake header {
  justify-content: space-between;
  margin-bottom: 12px;
}
.keepsake header button {
  display: grid;
  place-items: center;
  min-width: 40px;
  min-height: 40px;
  padding: 0;
}
.keepsake header span {
  display: block;
  font-size: 20px;
}
.keepsake :deep(button) {
  min-height: 36px;
  padding: 0 10px;
  border-radius: 6px;
  background: var(--vp-c-default-soft);
}
.keepsake :deep(button:disabled) {
  opacity: 0.55;
}
.keepsake :deep(button[aria-pressed='true']) {
  color: var(--vp-c-brand-1);
  box-shadow: inset 0 0 0 1px;
}
.keepsake :deep(p) {
  margin: 10px 0;
}
.keepsake :deep(.actions) {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 12px;
}
</style>
