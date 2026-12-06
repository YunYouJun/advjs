<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { studioIcons } from './ui/icons'
import SIcon from './ui/SIcon.vue'
import SPopover from './ui/SPopover.vue'

const props = defineProps<{
  trigger?: string
  open?: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  'pickPlot': []
  'pickRoleplay': []
  'pickDraft': []
  'pickConsistency': []
  'dismiss': []
}>()

const { t } = useI18n()
const internalOpen = ref(false)
const isOpen = computed(() => props.open !== undefined ? props.open : internalOpen.value)

let boundTriggerEl: HTMLElement | null = null
let suppressNextClick = false

function setOpen(next: boolean) {
  const prev = isOpen.value
  if (props.open === undefined)
    internalOpen.value = next
  emit('update:open', next)
  if (prev && !next)
    emit('dismiss')
}

function onTriggerPointerDown() {
  suppressNextClick = isOpen.value
}

function onTriggerClick() {
  if (suppressNextClick) {
    suppressNextClick = false
    return
  }
  setOpen(!isOpen.value)
}

function unbindTrigger() {
  if (!boundTriggerEl)
    return
  boundTriggerEl.removeEventListener('pointerdown', onTriggerPointerDown)
  boundTriggerEl.removeEventListener('click', onTriggerClick)
  boundTriggerEl = null
}

function bindTrigger(id?: string) {
  unbindTrigger()
  if (!id || typeof document === 'undefined')
    return
  const el = document.getElementById(id)
  if (!el)
    return
  boundTriggerEl = el
  el.addEventListener('pointerdown', onTriggerPointerDown)
  el.addEventListener('click', onTriggerClick)
}

onMounted(() => {
  bindTrigger(props.trigger)
})

watch(() => props.trigger, (id) => {
  bindTrigger(id)
})

onBeforeUnmount(() => {
  unbindTrigger()
})

function handlePick(action: 'plot' | 'roleplay' | 'draft' | 'consistency') {
  if (action === 'plot')
    emit('pickPlot')
  else if (action === 'roleplay')
    emit('pickRoleplay')
  else if (action === 'draft')
    emit('pickDraft')
  else if (action === 'consistency')
    emit('pickConsistency')
  if (isOpen.value)
    setOpen(false)
  else
    emit('dismiss')
}
</script>

<template>
  <SPopover
    :open="isOpen"
    side="bottom"
    align="end"
    @update:open="setOpen"
  >
    <template #trigger>
      <slot name="trigger">
        <span class="ai-tools-popover__anchor" aria-hidden="true" />
      </slot>
    </template>

    <div class="ai-tools-popover__list" role="menu">
      <button type="button" role="menuitem" class="ai-tools-popover__item" @click="handlePick('plot')">
        <SIcon :icon="studioIcons.bulb" class="ai-tools-popover__icon" />
        <span class="ai-tools-popover__body">
          <span class="ai-tools-popover__title">{{ t('aiAuthoring.plot.suggest') }}</span>
          <span class="ai-tools-popover__desc">{{ t('aiAuthoring.shortDesc.plot') }}</span>
        </span>
      </button>
      <button type="button" role="menuitem" class="ai-tools-popover__item" @click="handlePick('roleplay')">
        <SIcon :icon="studioIcons.people" class="ai-tools-popover__icon" />
        <span class="ai-tools-popover__body">
          <span class="ai-tools-popover__title">{{ t('aiAuthoring.roleplay.run') }}</span>
          <span class="ai-tools-popover__desc">{{ t('aiAuthoring.shortDesc.roleplay') }}</span>
        </span>
      </button>
      <button type="button" role="menuitem" class="ai-tools-popover__item" @click="handlePick('draft')">
        <SIcon :icon="studioIcons.sparkles" class="ai-tools-popover__icon" />
        <span class="ai-tools-popover__body">
          <span class="ai-tools-popover__title">{{ t('aiAuthoring.chapter.draft') }}</span>
          <span class="ai-tools-popover__desc">{{ t('aiAuthoring.shortDesc.draft') }}</span>
        </span>
      </button>
      <button type="button" role="menuitem" class="ai-tools-popover__item" @click="handlePick('consistency')">
        <SIcon :icon="studioIcons.shieldCheckmark" class="ai-tools-popover__icon" />
        <span class="ai-tools-popover__body">
          <span class="ai-tools-popover__title">{{ t('aiAuthoring.consistency.run') }}</span>
          <span class="ai-tools-popover__desc">{{ t('aiAuthoring.shortDesc.consistency') }}</span>
        </span>
      </button>
    </div>
  </SPopover>
</template>

<style scoped>
.ai-tools-popover__anchor {
  display: inline-block;
  width: 0;
  height: 0;
  pointer-events: none;
}

.ai-tools-popover__list {
  display: flex;
  flex-direction: column;
  width: 268px;
  max-width: 100%;
}

.ai-tools-popover__item {
  display: flex;
  align-items: flex-start;
  gap: var(--adv-space-sm);
  width: 100%;
  padding: 10px 12px;
  border: none;
  border-radius: var(--adv-radius-sm);
  background: transparent;
  color: var(--adv-text-primary);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: background var(--adv-duration-fast) var(--adv-ease-default);
}

.ai-tools-popover__item + .ai-tools-popover__item {
  border-top: 1px solid var(--adv-border-subtle);
  border-top-left-radius: 0;
  border-top-right-radius: 0;
}

.ai-tools-popover__item:hover {
  background: var(--adv-surface-elevated);
}

.ai-tools-popover__icon {
  margin-top: 2px;
  font-size: var(--adv-font-icon-sm);
  color: var(--adv-primary);
}

.ai-tools-popover__body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ai-tools-popover__title {
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  color: var(--adv-text-primary);
  line-height: 1.35;
}

.ai-tools-popover__desc {
  font-size: var(--adv-font-caption);
  color: var(--adv-text-secondary);
  line-height: 1.4;
}
</style>
