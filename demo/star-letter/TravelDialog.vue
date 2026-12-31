<script setup lang="ts">
import { onBeforeUnmount, onMounted, useId, useTemplateRef } from 'vue'
import { useLocale } from './locale'

defineProps<{ title: string }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useLocale()
const heading = useId()
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => dialog.value?.close())
</script>

<template>
  <dialog ref="dialog" :aria-labelledby="heading" @close="emit('close')">
    <header>
      <h2 :id="heading">
        {{ title }}
      </h2>
      <button type="button" tabindex="0" @click="dialog?.close()">
        {{ t('关闭') }}
      </button>
    </header>
    <slot />
  </dialog>
</template>

<style scoped>
dialog {
  box-sizing: border-box;
  width: min(92vw, var(--dialog-width, 32rem));
  max-height: 85svh;
  border-radius: 12px;
  border: 1px solid #ffe1a370;
  background: var(--adv-theme-ink);
  color: var(--adv-theme-paper);
  padding: clamp(16px, 4vw, 28px);
}
dialog::backdrop {
  background: #030e23cc;
}
header {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 1rem;
}
h2 {
  font-family: 'Songti SC', 'Noto Serif CJK SC', serif;
  line-height: 1.2;
  margin: 0;
}
dialog :deep(button),
dialog :deep(select) {
  min-height: 44px;
  padding: 6px 12px;
  font: inherit;
  border: 1px solid #fff6;
  border-radius: 6px;
  background: var(--adv-theme-ink);
  color: inherit;
  cursor: pointer;
}
dialog :deep(button:disabled) {
  cursor: default;
  color: #b0becd;
  border-style: dashed;
  border-color: #fff3;
}
dialog :deep(button.primary),
dialog :deep(button:enabled:hover) {
  background: var(--adv-theme-gold);
  color: var(--adv-theme-ink);
}
dialog :deep(:focus-visible) {
  outline: 3px solid var(--adv-c-focus, #8adfff);
  outline-offset: 3px;
}
</style>
