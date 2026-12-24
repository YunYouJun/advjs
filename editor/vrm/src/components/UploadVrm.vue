<script lang="ts" setup>
import AGUIButton from '@advjs/gui/components/button/AGUIButton.vue'
import { useEventListener } from '@vueuse/core'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVrmStore } from '../stores/vrm'

const { t } = useI18n()
const vrm = useVrmStore()
const picker = ref<HTMLInputElement>()
const dragging = ref(false)

function pick(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file)
    void vrm.open(file)
}

useEventListener('dragover', (event) => {
  if (!event.dataTransfer?.types.includes('Files'))
    return
  event.preventDefault()
  dragging.value = !vrm.loading && vrm.error !== 'webgl'
})
useEventListener('dragleave', (event) => {
  if (!event.relatedTarget)
    dragging.value = false
})
useEventListener('drop', (event) => {
  if (!event.dataTransfer?.types.includes('Files'))
    return
  event.preventDefault()
  dragging.value = false
  const file = event.dataTransfer.files[0]
  if (file)
    void vrm.open(file)
})
</script>

<template>
  <header class="model-bar" :class="{ empty: !vrm.stage }">
    <strong>VRM</strong>
    <span class="filename" :title="vrm.fileName" role="status">
      {{ vrm.loading ? t('model.loading') : vrm.fileName || (vrm.stage ? t('model.practice') : t('model.drop')) }}
    </span>
    <span v-if="vrm.stage && !vrm.fileName && !vrm.loading" class="hint">{{ t('model.drop') }}</span>
    <input ref="picker" type="file" accept=".vrm" hidden @change="pick">
    <AGUIButton :disabled="vrm.loading || vrm.error === 'webgl'" :theme="vrm.fileName ? 'default' : 'primary'" @click="picker?.click()">
      {{ t('model.open') }}
    </AGUIButton>
    <span v-if="vrm.error" role="alert">{{ t(`model.${vrm.error}`) }}</span>
  </header>
  <div v-if="dragging" class="drop-target">
    {{ t('model.drop') }}
  </div>
</template>

<style scoped>
.model-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--agui-space-2);
  padding: var(--agui-space-2) var(--agui-space-3);
  background: var(--agui-c-bg-panel);
  border-bottom: 1px solid var(--agui-c-border);
}
.model-bar.empty {
  position: absolute;
  place-self: center;
  justify-content: center;
  flex-direction: column;
  gap: var(--agui-space-3);
  padding: var(--agui-space-4);
  max-width: min(82%, 22rem);
  border: 1px solid var(--agui-c-border);
  border-radius: var(--agui-radius-md);
}
.empty strong {
  font-size: var(--agui-font-size-title);
}
.filename {
  min-width: 0;
  flex: 1;
  color: var(--agui-c-text-2);
  text-overflow: ellipsis;
  overflow: hidden;
  white-space: nowrap;
}
.hint {
  color: var(--agui-c-text-2);
  font-size: var(--agui-font-size-caption);
}
@media (max-width: 620px) {
  .hint {
    display: none;
  }
}
[role='alert'] {
  color: var(--agui-c-danger-text);
  flex-basis: 100%;
  overflow-wrap: anywhere;
}
.drop-target {
  pointer-events: none;
  position: absolute;
  z-index: 1;
  inset: var(--agui-space-2);
  display: grid;
  place-content: center;
  background: var(--agui-c-bg-panel);
  border: 2px dashed var(--agui-c-focus);
}
</style>
