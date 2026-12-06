<script setup lang="ts">
import {
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'

const props = withDefaults(defineProps<{
  open: boolean
  title?: string
  description?: string
  size?: 'sm' | 'md' | 'lg' | 'full' | 'sheet'
  closeOnOverlay?: boolean
}>(), {
  title: '',
  description: '',
  size: 'md',
  closeOnOverlay: true,
})

const emit = defineEmits<{
  'update:open': [value: boolean]
  'close': []
  'didDismiss': []
}>()

function onOpenChange(next: boolean) {
  emit('update:open', next)
  if (!next) {
    emit('close')
    emit('didDismiss')
  }
}

function onInteractOutside(event: Event) {
  if (!props.closeOnOverlay)
    event.preventDefault()
}
</script>

<template>
  <DialogRoot :open="open" @update:open="onOpenChange">
    <DialogPortal>
      <DialogOverlay class="s-modal-overlay" />
      <DialogContent
        class="s-modal-content"
        :class="`s-modal-content--${size ?? 'md'}`"
        @interact-outside="onInteractOutside"
      >
        <DialogTitle class="s-modal-sr-only">
          {{ title || 'Dialog' }}
        </DialogTitle>
        <DialogDescription class="s-modal-sr-only">
          {{ description }}
        </DialogDescription>
        <slot />
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style>
.s-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 2000;
  background: rgba(15, 23, 42, 0.48);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  animation: s-modal-fade 150ms ease;
}

.s-modal-content {
  position: fixed;
  top: 50%;
  left: 50%;
  z-index: 2001;
  transform: translate(-50%, -50%);
  display: flex;
  flex-direction: column;
  width: min(calc(100vw - 32px), 560px);
  max-height: min(calc(100dvh - 48px), 780px);
  overflow: hidden;
  border-radius: var(--adv-radius-xl, 20px);
  border: 1px solid var(--adv-border-subtle);
  background: var(--adv-surface-card);
  color: var(--adv-text-primary);
  box-shadow: 0 24px 64px rgba(15, 23, 42, 0.28);
  outline: none;
}

.s-modal-content--sm {
  width: min(calc(100vw - 32px), 400px);
}

.s-modal-content--lg {
  width: min(calc(100vw - 32px), 760px);
  max-height: min(calc(100dvh - 32px), 860px);
}

.s-modal-content--full {
  inset: 0;
  top: 0;
  left: 0;
  transform: none;
  width: 100vw;
  height: 100dvh;
  max-height: 100dvh;
  border-radius: 0;
  border: none;
}

.s-modal-content--sheet {
  top: auto;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%);
  width: min(100vw, 560px);
  max-height: 88dvh;
  border-radius: var(--adv-radius-xl, 20px) var(--adv-radius-xl, 20px) 0 0;
  padding-bottom: env(safe-area-inset-bottom, 0px);
}

@media (max-width: 640px) {
  .s-modal-content--md,
  .s-modal-content--lg {
    top: auto;
    bottom: 0;
    left: 0;
    transform: none;
    width: 100vw;
    max-height: 92dvh;
    border-radius: var(--adv-radius-xl, 20px) var(--adv-radius-xl, 20px) 0 0;
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }
}

.s-modal-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@keyframes s-modal-fade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
</style>
