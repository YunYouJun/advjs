<script setup lang="ts">
import type { ChatMessage } from '../stores/useChatStore'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { studioIcons } from './ui/icons'
import SButton from './ui/SButton.vue'
import SIcon from './ui/SIcon.vue'

const props = defineProps<{
  message: ChatMessage
  isLast?: boolean
  isLoading?: boolean
  /** Hide the edit button (e.g. in group chat where editing single messages is not supported) */
  showEdit?: boolean
  /** Current feedback state of this message */
  feedback?: 'up' | 'down'
}>()

const emit = defineEmits<{
  copy: []
  edit: []
  delete: []
  regenerate: []
  feedbackUp: []
  feedbackDown: []
}>()

const { t } = useI18n()

// Mobile touch support: show actions for a brief period after touch
const mobileVisible = ref(false)
let hideTimer: ReturnType<typeof setTimeout> | null = null

function onTouchStart() {
  if (hideTimer)
    clearTimeout(hideTimer)
  mobileVisible.value = true
  hideTimer = setTimeout(() => {
    mobileVisible.value = false
  }, 2000)
}
</script>

<template>
  <div
    class="msg-actions"
    :class="{ 'msg-actions--visible': mobileVisible }"
    @touchstart.passive="onTouchStart"
  >
    <!-- Copy -->
    <SButton
      variant="icon"
      size="sm"
      :disabled="props.isLoading"
      :aria-label="t('chat.copyMessage')"
      class="msg-action-btn"
      @click.stop="emit('copy')"
    >
      <SIcon :icon="studioIcons.copy" class="msg-action-btn__icon" />
    </SButton>

    <!-- Edit (user messages only, hidden when showEdit is false) -->
    <SButton
      v-if="props.message.role === 'user' && props.showEdit !== false"
      variant="icon"
      size="sm"
      :disabled="props.isLoading"
      :aria-label="t('chat.editMessage')"
      class="msg-action-btn"
      @click.stop="emit('edit')"
    >
      <SIcon :icon="studioIcons.create" class="msg-action-btn__icon" />
    </SButton>

    <!-- Regenerate (last assistant message only) -->
    <SButton
      v-if="props.message.role === 'assistant' && props.isLast"
      variant="icon"
      size="sm"
      :disabled="props.isLoading"
      :aria-label="t('chat.regenerate')"
      class="msg-action-btn"
      @click.stop="emit('regenerate')"
    >
      <SIcon :icon="studioIcons.refresh" class="msg-action-btn__icon" />
    </SButton>

    <!-- Feedback (assistant messages only) -->
    <SButton
      v-if="props.message.role === 'assistant'"
      variant="icon"
      size="sm"
      :disabled="props.isLoading"
      :aria-label="t('chat.goodResponse')"
      class="msg-action-btn"
      :class="{ 'msg-action-btn--active': props.feedback === 'up' }"
      @click.stop="emit('feedbackUp')"
    >
      <SIcon :icon="props.feedback === 'up' ? studioIcons.thumbsUpFilled : studioIcons.thumbsUp" class="msg-action-btn__icon" />
    </SButton>
    <SButton
      v-if="props.message.role === 'assistant'"
      variant="icon"
      size="sm"
      :disabled="props.isLoading"
      :aria-label="t('chat.badResponse')"
      class="msg-action-btn"
      :class="{ 'msg-action-btn--active': props.feedback === 'down' }"
      @click.stop="emit('feedbackDown')"
    >
      <SIcon :icon="props.feedback === 'down' ? studioIcons.thumbsDownFilled : studioIcons.thumbsDown" class="msg-action-btn__icon" />
    </SButton>

    <!-- Delete -->
    <SButton
      variant="icon"
      size="sm"
      :disabled="props.isLoading"
      :aria-label="t('chat.deleteMessage')"
      class="msg-action-btn msg-action-btn--danger"
      @click.stop="emit('delete')"
    >
      <SIcon :icon="studioIcons.trash" class="msg-action-btn__icon" />
    </SButton>
  </div>
</template>

<style scoped>
.msg-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  opacity: 0;
  transition: opacity var(--adv-duration-fast, 150ms) ease;
  pointer-events: none;
}

/* Show on desktop hover (parent .message:hover triggers via CSS) */
.message:hover .msg-actions,
.msg-actions:focus-within {
  opacity: 1;
  pointer-events: auto;
}

/* Mobile: show on touch */
.msg-actions--visible {
  opacity: 1;
  pointer-events: auto;
}

.msg-action-btn {
  width: 28px;
  height: 28px;
  padding: 0;
  font-size: var(--adv-font-body-sm);
}

.msg-action-btn__icon {
  font-size: var(--adv-font-body-sm);
}

.msg-action-btn--active {
  color: var(--adv-primary);
}

.msg-action-btn--danger {
  color: var(--adv-danger);
}

.msg-action-btn--danger:hover:not(:disabled) {
  background: var(--adv-danger-light);
  color: var(--adv-danger);
}
</style>
