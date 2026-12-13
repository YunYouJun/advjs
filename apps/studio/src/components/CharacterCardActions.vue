<script setup lang="ts">
import type { AdvCharacter } from '@advjs/types'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { studioIcons } from './ui/icons'
import SIcon from './ui/SIcon.vue'

const props = defineProps<{
  character: AdvCharacter
}>()

const emit = defineEmits<{
  edit: [character: AdvCharacter]
  chat: [character: AdvCharacter]
  share: [character: AdvCharacter]
  delete: [character: AdvCharacter]
}>()

const { t } = useI18n()
const router = useRouter()

function onEdit() {
  emit('edit', props.character)
}

function onChat() {
  emit('chat', props.character)
}

function onDiary() {
  router.push(`/tabs/world/diary/${props.character.id}`)
}

function onInfo() {
  router.push(`/tabs/world/info/${props.character.id}`)
}

function onShare() {
  emit('share', props.character)
}

function onDelete() {
  emit('delete', props.character)
}
</script>

<template>
  <div class="cca">
    <button type="button" class="cca-btn" :title="t('characters.editCharacter')" @click.stop="onEdit">
      <SIcon :icon="studioIcons.create" class="cca-btn__icon" />
      <span class="cca-btn__label">{{ t('characters.actionEdit') }}</span>
    </button>
    <button type="button" class="cca-btn" :title="t('characters.chatWithCharacter', { name: character.name })" @click.stop="onChat">
      <SIcon :icon="studioIcons.chatbubble" class="cca-btn__icon" />
      <span class="cca-btn__label">{{ t('characters.actionChat') }}</span>
    </button>
    <button type="button" class="cca-btn" :title="t('characters.viewDiary')" @click.stop="onDiary">
      <SIcon :icon="studioIcons.journal" class="cca-btn__icon" />
      <span class="cca-btn__label">{{ t('characters.actionDiary') }}</span>
    </button>
    <button type="button" class="cca-btn" :title="t('characters.viewDetails')" @click.stop="onInfo">
      <SIcon :icon="studioIcons.informationCircle" class="cca-btn__icon" />
      <span class="cca-btn__label">{{ t('characters.actionInfo') }}</span>
    </button>
    <button type="button" class="cca-btn" :title="t('characters.actionShare')" @click.stop="onShare">
      <SIcon :icon="studioIcons.share" class="cca-btn__icon" />
      <span class="cca-btn__label">{{ t('characters.actionShare') }}</span>
    </button>
    <button type="button" class="cca-btn cca-btn--danger" :title="t('characters.actionDelete')" @click.stop="onDelete">
      <SIcon :icon="studioIcons.trash" class="cca-btn__icon" />
      <span class="cca-btn__label">{{ t('characters.actionDelete') }}</span>
    </button>
  </div>
</template>

<style scoped>
.cca {
  display: flex;
  border-top: 1px solid var(--adv-border-subtle, #e2e8f0);
}

.cca-btn {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 7px 2px;
  border: none;
  background: transparent;
  color: var(--adv-text-secondary);
  font-size: var(--adv-font-caption);
  cursor: pointer;
  transition:
    background 0.15s ease,
    color 0.15s ease;
  -webkit-tap-highlight-color: transparent;
  white-space: nowrap;
  min-width: 0;
}

.cca-btn + .cca-btn {
  border-left: 1px solid var(--adv-border-subtle, #e2e8f0);
}

.cca-btn:hover {
  background: rgba(59, 130, 246, 0.06);
  color: var(--adv-primary);
}

.cca-btn:active {
  background: rgba(59, 130, 246, 0.12);
}

.cca-btn__icon {
  font-size: var(--adv-font-body-sm);
  flex-shrink: 0;
}

.cca-btn__label {
  overflow: hidden;
  text-overflow: ellipsis;
}

.cca-btn--danger:hover {
  background: rgba(239, 68, 68, 0.06);
  color: var(--adv-danger);
}

.cca-btn--danger:active {
  background: rgba(239, 68, 68, 0.12);
}

/* Dark mode */
:root.dark .cca {
  border-top-color: var(--adv-border-subtle);
}

:root.dark .cca-btn + .cca-btn {
  border-left-color: var(--adv-border-subtle);
}

:root.dark .cca-btn:hover {
  background: var(--adv-primary-light);
  color: var(--adv-primary);
}

:root.dark .cca-btn--danger:hover {
  background: var(--adv-danger-light);
  color: var(--adv-danger);
}
</style>
