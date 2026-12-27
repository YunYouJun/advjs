<script setup lang="ts">
import type { RuntimeChoice, RuntimeNode } from '@advjs/types'
import { useAdvContext } from '@advjs/client'
import { runtimeAddressKey } from '@advjs/core'
import { useElementSize } from '@vueuse/core'
import { computed, useTemplateRef, watch } from 'vue'
import { useAdvMotionPreference } from '../../composables/useAdvMotionPreference'
import { useGameControlsI18n } from '../../composables/useGameControlsI18n'

const props = defineProps<{
  node: RuntimeNode
}>()

const emit = defineEmits<{ resize: [height: number] }>()
const list = useTemplateRef<HTMLElement>('list')
const { height } = useElementSize(list)
watch(height, value => emit('resize', value))

const { $adv } = useAdvContext()
const motion = useAdvMotionPreference()
const { t } = useGameControlsI18n()
const choices = computed(() => {
  const options = props.node.data?.options
  return Array.isArray(options) ? options as unknown as RuntimeChoice[] : []
})
/** Choices taken in this or any earlier playthrough of the same program. */
const taken = computed(() => {
  const readLog = $adv.readLog
  const cursor = $adv.store.state.cursor
  if (!readLog || cursor.nodeId !== props.node.id)
    return new Set<string>()
  void readLog.revision.value
  const address = runtimeAddressKey(cursor)
  return new Set(choices.value.filter(choice => readLog.isChoiceTaken(address, choice.id)).map(choice => choice.id))
})

function choose(choice: RuntimeChoice) {
  return $adv.runtime.choose(choice.id)
}
</script>

<template>
  <div
    v-if="choices.length"
    class="adv-choice items-center justify-center absolute"
    :data-motion="motion"
    flex="~ col"
    w="full"
    h="full"
    font="bold"
  >
    <ul ref="list" class="adv-options-container">
      <li v-for="choice in choices" :key="choice.id" class="adv-option-item">
        <button
          class="adv-option" :class="{ 'adv-option-read': taken.has(choice.id) }" type="button"
          :data-read="taken.has(choice.id) || undefined" @click="choose(choice)"
        >
          {{ choice.label }}
          <template v-if="taken.has(choice.id)">
            <span class="adv-option-read-mark" aria-hidden="true">✓</span>
            <span class="sr-only">{{ t('choices.read') }}</span>
          </template>
        </button>
      </li>
    </ul>
  </div>
</template>

<style lang="scss" scoped>
.adv-choice {
  box-sizing: border-box;
  // The default choice surface stays dark even in a light host. Buttons
  // inherit this foreground unless the game supplies --adv-choice-color.
  color: white;
  font-size: max(2.25rem, 14px / var(--adv-screen-scale, 1));
  line-height: max(2.5rem, 16px / var(--adv-screen-scale, 1));
  padding-bottom: calc(
    var(--adv-dialog-controls-height, 32px) + var(--adv-control-bottom, 8px) + 8px / var(--adv-screen-scale, 1)
  );

  &.adv-choice-enter-active {
    transition: opacity 160ms ease-out;
  }

  &.adv-choice-leave-active {
    transition: opacity 80ms ease-in;
    pointer-events: none;
  }

  &.adv-choice-enter-from,
  &.adv-choice-leave-to {
    opacity: 0;
  }

  &[data-motion='reduced'] {
    &.adv-choice-enter-active,
    &.adv-choice-leave-active {
      transition-duration: 80ms;
    }
  }

  &[data-motion='none'] {
    &.adv-choice-enter-active,
    &.adv-choice-leave-active,
    .adv-option {
      transition: none;
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  .adv-choice.adv-choice-enter-active,
  .adv-choice.adv-choice-leave-active,
  .adv-choice .adv-option {
    transition: none;
  }
}

.adv-options-container {
  display: flex;
  z-index: var(--adv-options-z, 5);
  width: 100%;
  max-height: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  overflow-y: auto;
}

.adv-option-item {
  display: contents;
}

.adv-option {
  box-sizing: border-box;
  flex-shrink: 0;
  width: 50%;
  min-height: calc(44px / var(--adv-screen-scale, 1));
  overflow-wrap: anywhere;
  margin: 1rem;
  border: 1px solid var(--adv-choice-border, white);
  border-radius: var(--adv-choice-radius, 0);
  padding: 1rem;
  cursor: pointer;
  background-color: var(--adv-choice-bg, rgb(0 0 0 / 80%));
  color: var(--adv-choice-color, inherit);
  @apply shadow;
  transition:
    background-color 120ms ease-out,
    border-color 120ms ease-out,
    color 120ms ease-out,
    box-shadow 120ms ease-out;

  &:hover {
    background-color: var(--adv-choice-hover-bg, rgb(59 130 246 / 80%));
    @apply shadow-lg;
  }

  &.adv-option-read:not(:hover, :focus-visible) {
    color: var(--adv-choice-read-color, var(--adv-choice-color, inherit));
  }
}

.adv-option-read-mark {
  margin-inline-start: 0.35em;
}

@container adv-viewport (max-width: 600px) {
  .adv-options-container {
    width: calc(100% - 16px / var(--adv-screen-scale, 1));
    gap: calc(4px / var(--adv-screen-scale, 1));
    scrollbar-width: thin;
    scrollbar-color: var(--adv-choice-border, white) transparent;
  }

  .adv-option {
    width: 100%;
    margin: 0;
    padding: calc(8px / var(--adv-screen-scale, 1));
    font-size: calc(14px / var(--adv-screen-scale, 1));
    line-height: 1.4;
  }
}

.is-short-stage .adv-choice,
.is-portrait-phone .adv-choice {
  padding-top: var(--adv-stage-top);
}

.is-portrait-phone .adv-choice {
  background: linear-gradient(
    to top,
    rgb(0 0 0 / 85%),
    transparent calc(var(--adv-dialog-controls-height, 0px) + var(--adv-control-bottom, 8px) + 64px)
  );

  .adv-options-container {
    width: calc(100% - 32px);
    margin-top: auto;
    gap: 8px;
    overscroll-behavior: contain;
  }

  .adv-option {
    min-height: 48px;
    padding: 10px 12px;
    font-size: 17px;
  }
}
</style>
