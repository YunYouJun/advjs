<script setup lang="ts">
import {
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { computed } from 'vue'
import {
  dismissToast,
  resolveActiveActionSheet,
  resolveActiveAlert,
  studioOverlayState,
} from '../../composables/useStudioOverlay'
import SIcon from './SIcon.vue'

const topToasts = computed(() => studioOverlayState.toasts.filter(t => t.position === 'top'))
const bottomToasts = computed(() => studioOverlayState.toasts.filter(t => t.position !== 'top'))

function handleToastButton(toastId: number, handler?: () => void | boolean | Promise<void | boolean>) {
  void Promise.resolve(handler?.()).then((result) => {
    if (result !== false)
      dismissToast(toastId)
  })
}

function onAlertOpenChange(open: boolean) {
  if (!open && studioOverlayState.alert?.backdropDismiss !== false)
    void resolveActiveAlert({ text: '', role: 'cancel' })
}

function onAlertInteractOutside(event: Event) {
  if (!studioOverlayState.alert?.backdropDismiss)
    event.preventDefault()
}

function onSheetOpenChange(open: boolean) {
  if (!open && studioOverlayState.actionSheet?.backdropDismiss !== false)
    void resolveActiveActionSheet(undefined)
}

function onSheetInteractOutside(event: Event) {
  if (!studioOverlayState.actionSheet?.backdropDismiss)
    event.preventDefault()
}

const sheetActionButtons = computed(() =>
  (studioOverlayState.actionSheet?.buttons ?? []).filter(b => b.role !== 'cancel'),
)
const sheetCancelButton = computed(() =>
  (studioOverlayState.actionSheet?.buttons ?? []).find(b => b.role === 'cancel'),
)
</script>

<template>
  <!-- Top toasts -->
  <div
    v-if="topToasts.length > 0"
    class="s-toast-stack s-toast-stack--top"
    role="region"
    aria-live="polite"
  >
    <div
      v-for="toast in topToasts"
      :key="toast.id"
      class="s-toast"
      :class="`s-toast--${toast.color}`"
      role="status"
      @studio-toast-dismiss="dismissToast(toast.id)"
    >
      <span class="s-toast__message">{{ toast.message }}</span>
      <div v-if="toast.buttons.length > 0" class="s-toast__actions">
        <button
          v-for="(btn, idx) in toast.buttons"
          :key="idx"
          type="button"
          class="s-toast__btn"
          @click="handleToastButton(toast.id, btn.handler)"
        >
          {{ btn.text }}
        </button>
      </div>
    </div>
  </div>

  <!-- Bottom toasts -->
  <div
    v-if="bottomToasts.length > 0"
    class="s-toast-stack s-toast-stack--bottom"
    role="region"
    aria-live="polite"
  >
    <div
      v-for="toast in bottomToasts"
      :key="toast.id"
      class="s-toast"
      :class="`s-toast--${toast.color}`"
      role="status"
      @studio-toast-dismiss="dismissToast(toast.id)"
    >
      <span class="s-toast__message">{{ toast.message }}</span>
      <div v-if="toast.buttons.length > 0" class="s-toast__actions">
        <button
          v-for="(btn, idx) in toast.buttons"
          :key="idx"
          type="button"
          class="s-toast__btn"
          @click="handleToastButton(toast.id, btn.handler)"
        >
          {{ btn.text }}
        </button>
      </div>
    </div>
  </div>

  <!-- Alert / Prompt Dialog -->
  <DialogRoot :open="Boolean(studioOverlayState.alert)" @update:open="onAlertOpenChange">
    <DialogPortal>
      <DialogOverlay class="s-overlay-backdrop" />
      <DialogContent
        v-if="studioOverlayState.alert"
        class="s-alert-dialog"
        role="alertdialog"
        @interact-outside="onAlertInteractOutside"
      >
        <DialogTitle v-if="studioOverlayState.alert.header" class="s-alert-dialog__title">
          {{ studioOverlayState.alert.header }}
        </DialogTitle>
        <p v-if="studioOverlayState.alert.subHeader" class="s-alert-dialog__sub">
          {{ studioOverlayState.alert.subHeader }}
        </p>
        <DialogDescription v-if="studioOverlayState.alert.message" class="s-alert-dialog__message">
          {{ studioOverlayState.alert.message }}
        </DialogDescription>

        <div v-if="studioOverlayState.alert.inputs.length > 0" class="s-alert-dialog__inputs">
          <div v-for="input in studioOverlayState.alert.inputs" :key="input.name" class="s-alert-dialog__field">
            <label v-if="input.label" class="s-alert-dialog__label">{{ input.label }}</label>
            <textarea
              v-if="input.type === 'textarea'"
              v-model="studioOverlayState.alert.values[input.name]"
              class="s-alert-dialog__input s-alert-dialog__textarea"
              :placeholder="input.placeholder"
              rows="4"
            />
            <input
              v-else
              v-model="studioOverlayState.alert.values[input.name]"
              class="s-alert-dialog__input"
              :type="input.type || 'text'"
              :placeholder="input.placeholder"
              @keydown.enter.prevent="resolveActiveAlert(studioOverlayState.alert.buttons.find(b => b.role !== 'cancel'))"
            >
          </div>
        </div>

        <div class="s-alert-dialog__actions">
          <button
            v-for="(btn, idx) in studioOverlayState.alert.buttons"
            :key="idx"
            type="button"
            class="s-alert-dialog__btn"
            :class="[
              btn.role === 'cancel' && 's-alert-dialog__btn--cancel',
              (btn.role === 'destructive' || btn.cssClass?.includes('danger')) && 's-alert-dialog__btn--destructive',
              btn.role !== 'cancel' && btn.role !== 'destructive' && !btn.cssClass?.includes('danger') && 's-alert-dialog__btn--primary',
            ]"
            @click="resolveActiveAlert(btn)"
          >
            {{ btn.text }}
          </button>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>

  <!-- Action Sheet -->
  <DialogRoot :open="Boolean(studioOverlayState.actionSheet)" @update:open="onSheetOpenChange">
    <DialogPortal>
      <DialogOverlay class="s-overlay-backdrop" />
      <DialogContent
        v-if="studioOverlayState.actionSheet"
        class="s-action-sheet"
        @interact-outside="onSheetInteractOutside"
      >
        <div class="s-action-sheet__group">
          <div v-if="studioOverlayState.actionSheet.header || studioOverlayState.actionSheet.subHeader" class="s-action-sheet__header">
            <DialogTitle v-if="studioOverlayState.actionSheet.header" class="s-action-sheet__title">
              {{ studioOverlayState.actionSheet.header }}
            </DialogTitle>
            <DialogDescription v-if="studioOverlayState.actionSheet.subHeader" class="s-action-sheet__sub">
              {{ studioOverlayState.actionSheet.subHeader }}
            </DialogDescription>
          </div>
          <button
            v-for="(btn, idx) in sheetActionButtons"
            :key="idx"
            type="button"
            class="s-action-sheet__btn"
            :class="{ 's-action-sheet__btn--destructive': btn.role === 'destructive' }"
            @click="resolveActiveActionSheet(btn)"
          >
            <SIcon v-if="btn.icon" :icon="btn.icon" class="s-action-sheet__icon" />
            <span>{{ btn.text }}</span>
          </button>
        </div>

        <button
          v-if="sheetCancelButton"
          type="button"
          class="s-action-sheet__cancel"
          @click="resolveActiveActionSheet(sheetCancelButton)"
        >
          {{ sheetCancelButton.text }}
        </button>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style>
.s-toast-stack {
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  z-index: 3000;
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: min(calc(100vw - 32px), 420px);
  pointer-events: none;
}

.s-toast-stack--top {
  top: calc(env(safe-area-inset-top, 0px) + 16px);
}

.s-toast-stack--bottom {
  bottom: calc(env(safe-area-inset-bottom, 0px) + 72px);
}

.s-toast {
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-radius: var(--adv-radius-md, 12px);
  background: var(--adv-text-primary, #0f172a);
  color: #ffffff;
  font-size: var(--adv-font-body-sm, 13px);
  font-weight: 500;
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.25);
}

.s-toast--primary {
  background: var(--adv-primary, #2563eb);
}

.s-toast--success {
  background: var(--adv-success, #16a34a);
}

.s-toast--warning {
  background: var(--adv-accent-shade, #d97706);
}

.s-toast--danger {
  background: var(--adv-danger, #ef4444);
}

.s-toast--medium {
  background: #475569;
}

.s-toast__message {
  flex: 1;
  line-height: 1.45;
}

.s-toast__actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}

.s-toast__btn {
  padding: 4px 10px;
  border: none;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.18);
  color: #ffffff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.s-overlay-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2500;
  background: rgba(15, 23, 42, 0.48);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
}

.s-alert-dialog {
  position: fixed;
  top: 50%;
  left: 50%;
  z-index: 2501;
  transform: translate(-50%, -50%);
  width: min(calc(100vw - 40px), 380px);
  padding: 20px;
  border-radius: var(--adv-radius-xl, 20px);
  border: 1px solid var(--adv-border-subtle);
  background: var(--adv-surface-card);
  color: var(--adv-text-primary);
  box-shadow: 0 24px 64px rgba(15, 23, 42, 0.3);
  outline: none;
}

.s-alert-dialog__title {
  margin: 0 0 6px;
  font-size: 17px;
  font-weight: 700;
}

.s-alert-dialog__sub {
  margin: 0 0 6px;
  font-size: 13px;
  color: var(--adv-text-secondary);
}

.s-alert-dialog__message {
  margin: 0 0 16px;
  max-height: 45dvh;
  overflow-y: auto;
  font-size: 14px;
  line-height: 1.55;
  color: var(--adv-text-secondary);
  white-space: pre-wrap;
  word-break: break-word;
}

.s-alert-dialog__inputs {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 16px;
}

.s-alert-dialog__label {
  display: block;
  margin-bottom: 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--adv-text-secondary);
}

.s-alert-dialog__input {
  width: 100%;
  box-sizing: border-box;
  padding: 9px 12px;
  border: 1.5px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-sm, 8px);
  background: var(--adv-surface-elevated);
  color: var(--adv-text-primary);
  font-family: inherit;
  font-size: 14px;
}

.s-alert-dialog__input:focus {
  outline: none;
  border-color: var(--adv-primary);
}

.s-alert-dialog__textarea {
  resize: vertical;
  min-height: 88px;
}

.s-alert-dialog__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}

.s-alert-dialog__btn {
  min-height: 38px;
  padding: 0 16px;
  border: none;
  border-radius: var(--adv-radius-sm, 8px);
  font-family: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.s-alert-dialog__btn--cancel {
  background: var(--adv-surface-elevated);
  color: var(--adv-text-secondary);
}

.s-alert-dialog__btn--primary {
  background: var(--adv-primary);
  color: #ffffff;
}

.s-alert-dialog__btn--destructive {
  background: var(--adv-danger, #ef4444);
  color: #ffffff;
}

.s-action-sheet {
  position: fixed;
  bottom: calc(env(safe-area-inset-bottom, 0px) + 12px);
  left: 50%;
  z-index: 2501;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: min(calc(100vw - 24px), 440px);
  outline: none;
}

.s-action-sheet__group {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--adv-radius-lg, 16px);
  border: 1px solid var(--adv-border-subtle);
  background: var(--adv-surface-card);
  box-shadow: 0 16px 48px rgba(15, 23, 42, 0.24);
}

.s-action-sheet__header {
  padding: 12px 16px;
  text-align: center;
  border-bottom: 1px solid var(--adv-border-subtle);
}

.s-action-sheet__title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--adv-text-secondary);
}

.s-action-sheet__sub {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--adv-text-tertiary);
}

.s-action-sheet__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 48px;
  padding: 12px 16px;
  border: none;
  background: transparent;
  color: var(--adv-primary);
  font-family: inherit;
  font-size: 16px;
  font-weight: 500;
  cursor: pointer;
}

.s-action-sheet__btn + .s-action-sheet__btn {
  border-top: 1px solid var(--adv-border-subtle);
}

.s-action-sheet__btn:hover {
  background: var(--adv-surface-elevated);
}

.s-action-sheet__btn--destructive {
  color: var(--adv-danger, #ef4444);
}

.s-action-sheet__icon {
  font-size: 18px;
}

.s-action-sheet__cancel {
  min-height: 48px;
  padding: 12px 16px;
  border: 1px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-lg, 16px);
  background: var(--adv-surface-card);
  color: var(--adv-text-primary);
  font-family: inherit;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.16);
}
</style>
