<script setup lang="ts">
import type { RuntimeNode } from '@advjs/types'
import type { GlossaryReference } from '../../../utils/glossary'
import { useAdvContext, useAppStore, useSettingsStore } from '@advjs/client'
import { useElementSize } from '@vueuse/core'
import { computed, onBeforeUnmount, shallowRef, useTemplateRef, watch } from 'vue'
import { useAdvDialogBox } from '../../../composables/useAdvDialogBox'
import { useAdvAdvanceHandler } from '../../../composables/useAdvKeys'
import { useAdvMotionPreference } from '../../../composables/useAdvMotionPreference'
import { nextReadingPage } from '../../../utils/reading-page'
import AdvAvatarImage from '../../adv/AdvAvatarImage.vue'

const props = defineProps<{
  node: RuntimeNode
}>()

const emit = defineEmits<{ resize: [height: number] }>()

const { $adv } = useAdvContext()

const settings = useSettingsStore()
const motion = useAdvMotionPreference()
const app = useAppStore()
function openGlossary(reference: GlossaryReference) {
  app.glossaryTerm = reference
  app.showGlossary = true
}
onBeforeUnmount(() => {
  app.showGlossary = false
  app.glossaryTerm = undefined
})

const {
  next,
  curCharacter,
  characterAvatar,
  characterAvatarState,
  characterDefaultAvatar,
  printed,
  animation,
  fontSizeClass,
  showNextCursor,
  curDialog,
} = useAdvDialogBox()
const box = useTemplateRef<HTMLElement>('box')
const content = useTemplateRef<HTMLElement>('content')
const { height } = useElementSize(box, undefined, { box: 'border-box' })
watch(height, value => emit('resize', value))
const readingArea = useElementSize(content)
watch([readingArea.width, readingArea.height], () => {
  // After rotation the old pixel offset may cut the first and last lines in half.
  const el = content.value
  if (!el?.scrollTop)
    return
  const line = Number.parseFloat(getComputedStyle(el).lineHeight)
  if (line > 0)
    el.scrollTop = Math.floor((el.scrollTop + 1) / line) * line
}, { flush: 'post' })

function nextPage() {
  return nextReadingPage(content.value)
}

function advance() {
  if (!printed.value || !nextPage())
    return next()
}
useAdvAdvanceHandler($adv, advance)

const printRun = shallowRef(0)
watch(() => props.node, () => {
  printed.value = false
  app.showGlossary = false
  app.glossaryTerm = undefined
  if (content.value)
    content.value.scrollTop = 0
  printRun.value++
})

const avatarFailed = shallowRef(false)
watch([characterAvatar, characterDefaultAvatar], () => {
  avatarFailed.value = false
})
const showAvatar = computed(() => !!($adv.config.value.showCharacterAvatar && characterAvatar.value && !avatarFailed.value))

// 当前对话框中的台词
const curWords = computed(() => {
  const text = props.node.data?.text
  return typeof text === 'string' ? text : curDialog.value?.text
})
</script>

<template>
  <div
    ref="box"
    class="adv-dialog-box adv-dialog-reading cursor-pointer select-none"
    :class="[fontSizeClass, { 'has-avatar': showAvatar }]"
    :data-character-id="curCharacter?.id"
    :data-character-state="curCharacter ? characterAvatarState : undefined"
    @click="advance"
  >
    <div v-if="curCharacter" class="dialog-name-wrap">
      <template v-if="showAvatar">
        <div class="dialog-avatar-wrap">
          <AdvAvatarImage class="dialog-avatar rounded shadow" :src="characterAvatar" :fallback-src="characterDefaultAvatar" alt="" @exhausted="avatarFailed = true" />
          <span class="dialog-name">{{ curCharacter.name }}</span>
        </div>
      </template>
      <span v-else class="dialog-name">{{ curCharacter.name }}</span>
    </div>
    <div
      ref="content"
      class="dialog-content text-left"
    >
      <PrintWords
        :key="printRun"
        v-model:printed="printed"
        :animation="animation"
        :motion="motion"
        :mode="settings.storage.text.curDisplayMode"
        :speed="settings.storage.text.curSpeed"
        :words="curWords"
        :highlight="$adv.$audio?.voiceHighlight?.value"
        :glossary="node.data?.glossary"
        :marks="node.data?.marks"
        :cues="node.data?.cues"
        @glossary="openGlossary"
        @end="$adv.$auto.notifyPrintDone(nextPage)"
      />
    </div>
    <svg
      v-if="showNextCursor"
      class="typed-cursor"
      :data-motion="motion"
      aria-hidden="true" focusable="false"
      viewBox="0 0 18 12"
    >
      <path d="M2 2.5 9 9.5 16 2.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />
    </svg>
  </div>
</template>

<style lang="scss">
.adv-dialog-box {
  --adv-dialog-name-width: clamp(6rem, 14cqi, 10rem);
  --adv-dialog-min-height: 15rem;
  --adv-dialog-footer-space: calc(
    var(--adv-dialog-controls-height, 32px) + var(--adv-control-bottom, 8px) + 12px / var(--adv-screen-scale, 1)
  );
  --adv-dialog-padding-block: 3.4rem var(--adv-dialog-footer-space);
  --adv-dialog-padding-inline: clamp(1.5rem, 6cqi, 6rem);
  position: absolute;
  left: -1px;
  right: -1px;
  bottom: -5px;
  display: grid;
  min-height: var(--adv-dialog-min-height);
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  align-items: start;
  column-gap: clamp(1.25rem, 3cqi, 3rem);
  row-gap: 0.4em;
  padding-block: var(--adv-dialog-padding-block);
  padding-inline: var(--adv-dialog-padding-inline);

  background: var(
    --adv-dialog-bg,
    linear-gradient(to bottom, transparent 0%, rgba(0, 0, 0, 0.75) 35%, black) no-repeat bottom
  );
  // 硬件加速，修复 1px 空白问题
  transform: translateZ(0);

  text-shadow: var(--adv-dialog-text-shadow, 0 0 0.2rem black);

  &.has-avatar {
    grid-template-columns: var(--adv-dialog-name-width) minmax(0, 1fr);
  }

  .dialog-name-wrap {
    display: flex;
    min-width: 0;
    align-items: baseline;
    justify-content: flex-start;
    text-align: left;
  }

  .dialog-name {
    color: var(--adv-dialog-name-color, #e5e7eb);
    font-size: calc(1em * 10 / 11);
    font-weight: 600;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .dialog-avatar-wrap {
    display: flex;
    align-items: center;
    flex-direction: column;
    gap: 0.75rem;
    text-align: center;
  }

  .dialog-avatar {
    width: 4em;
    height: 4em;
    max-width: 100%;
    object-fit: cover;
    object-position: top;
  }

  &.has-avatar .dialog-name-wrap {
    justify-content: flex-end;
  }

  .dialog-content {
    color: var(--adv-dialog-color, white);
    line-height: inherit;
    letter-spacing: 0.025em;

    text-shadow: var(--adv-dialog-text-shadow, 0 0 0.2rem black);
  }

  .typed-cursor {
    position: absolute;
    right: max(5px, calc((var(--adv-dialog-padding-inline) - 1em) / 2));
    bottom: calc(var(--adv-dialog-footer-space) + 0.3em);
    width: 1em;
    height: 0.67em;
    font-size: clamp(14px, 0.85em, 21px);
    color: var(--adv-dialog-color, white);
    filter: drop-shadow(0 1px 2px rgb(0 0 0 / 45%));
    pointer-events: none;

    &[data-motion='full'] {
      animation: adv-dialog-continue 1.5s ease-in-out infinite;
    }
  }
}

@keyframes adv-dialog-continue {
  0%,
  60%,
  100% {
    transform: translateY(0);
  }
  30% {
    transform: translateY(0.15em);
  }
}

@mixin compact-dialog {
  .adv-dialog-box {
    --adv-dialog-min-height: 12rem;
    --adv-dialog-padding-block: 1.8rem var(--adv-dialog-footer-space);
    --adv-dialog-padding-inline: 1.5rem;
    &.has-avatar {
      grid-template-columns: minmax(0, 1fr);
    }
    row-gap: 0.4rem;

    &.has-avatar .dialog-name-wrap {
      justify-content: flex-start;
      text-align: left;
    }

    .dialog-avatar-wrap {
      flex-direction: row;
      gap: 0.75em;
      text-align: left;
    }

    .dialog-avatar {
      width: 2.5em;
      height: 2.5em;
    }
  }
}

@supports not (container-type: inline-size) {
  @media (max-width: 800px) {
    @include compact-dialog;
  }
}

@container adv-game (max-width: 800px) {
  @include compact-dialog;
}

.is-portrait-phone .adv-dialog-box {
  --adv-dialog-padding-inline: 16px;
  --adv-dialog-top: 24px;
  --adv-dialog-padding-block: var(--adv-dialog-top) var(--adv-dialog-footer-space);
  --adv-dialog-limit: min(
    calc(var(--adv-screen-height) * 0.6),
    calc(var(--adv-screen-height) - var(--adv-toolbar-height, 0px))
  );
  --adv-speaker-height: 0px;
  --adv-dialog-min-height: 0px;

  box-sizing: border-box;
  max-height: var(--adv-dialog-limit);
  display: flex;
  flex-direction: column;
  align-items: stretch;
  background: var(--adv-dialog-bg, linear-gradient(transparent, rgb(0 0 0 / 78%) 64px, black) no-repeat bottom);

  &:has(.dialog-name-wrap) {
    --adv-speaker-height: calc(max(40px, 1.4em) + 0.4rem);
  }

  .dialog-avatar {
    width: 40px;
    height: 40px;
  }

  .dialog-name-wrap {
    flex: none;
    max-height: 2.8em;
    overflow-y: auto;
  }

  .dialog-content {
    min-height: 0;
    // Leave room for full lines. Flex still handles wrapped speaker names.
    --available: calc(
      var(--adv-dialog-limit) - var(--adv-dialog-top) - var(--adv-speaker-height) - var(--adv-dialog-footer-space)
    );
    max-height: max(1lh, round(down, var(--available), 1lh));
    overflow-y: auto;
    overscroll-behavior: contain;
    overflow-wrap: anywhere;
    scrollbar-width: thin;
    padding-right: 14px;
  }

  .typed-cursor {
    right: 8px;
    font-size: 14px;
  }
}

// Limit dialogue to the visible space between the system toolbar and the controls.
// Keep the speaker beside the text even on short letterboxed phone stages.
.is-short-stage:not(.is-portrait-phone) .adv-dialog-box {
  --adv-dialog-min-height: 0px;
  --adv-dialog-padding-block: 12px var(--adv-dialog-footer-space);
  --adv-dialog-padding-inline: 4%;
  --adv-reading-height: calc(var(--adv-screen-height) - var(--adv-stage-top) - var(--adv-dialog-footer-space) - 12px);
  grid-template-columns: minmax(0, 1fr);
  column-gap: 3%;
  align-items: start;
  background: var(--adv-dialog-bg, linear-gradient(transparent, rgb(0 0 0 / 80%) 24px, black) no-repeat bottom);

  &:has(.dialog-name-wrap) {
    grid-template-columns: minmax(0, 22%) minmax(0, 1fr);
  }

  .dialog-avatar-wrap {
    flex-direction: column;
    gap: 0.25em;
  }

  .dialog-avatar {
    width: min(2em, 100%);
    height: auto;
    max-height: max(0px, var(--adv-reading-height) - 1.75em);
    object-fit: contain;
  }

  .dialog-content,
  .dialog-name-wrap {
    max-height: var(--adv-reading-height);
    overflow-y: auto;
    overscroll-behavior: contain;
    overflow-wrap: anywhere;
    scrollbar-width: thin;
  }

  .dialog-content {
    max-height: max(1lh, round(down, var(--adv-reading-height), 1lh));
    padding-right: 0.6em;
  }
}
</style>
