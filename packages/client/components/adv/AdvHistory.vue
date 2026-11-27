<script setup lang="ts">
import type { RuntimeNode } from '@advjs/types'
import { computed, nextTick, onMounted, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAdvContext } from '../../composables'
import { useSettingsStore } from '../../stores'

interface HistoryEntry {
  address: string
  character: string
  text: string
  kind: RuntimeNode['kind']
}

const { $adv } = useAdvContext()
const { t } = useI18n()
const settings = useSettingsStore()
const containerRef = useTemplateRef<HTMLDivElement>('containerRef')

const fontSizeClass = computed(() => `text-${settings.storage.text.curFontSize}`)

function resolveVisitedNode(address: string): RuntimeNode | undefined {
  const separator = address.indexOf('#')
  if (separator < 1)
    return undefined
  const chapterId = address.slice(0, separator)
  const nodeId = address.slice(separator + 1)
  return $adv.store.program?.chapters[chapterId]?.nodes[nodeId]
}

const history = computed<HistoryEntry[]>(() => (
  $adv.store.state.visited.flatMap((address) => {
    const node = resolveVisitedNode(address)
    if (!node || !['dialog', 'text', 'narration'].includes(node.kind))
      return []
    const text = typeof node.data?.text === 'string' ? node.data.text : ''
    if (!text)
      return []
    return [{
      address,
      character: typeof node.data?.character === 'string' ? node.data.character : '',
      text,
      kind: node.kind,
    }]
  })
))

onMounted(async () => {
  await nextTick()
  const el = containerRef.value
  if (!el)
    return
  if (typeof el.scrollTo === 'function')
    el.scrollTo({ top: el.scrollHeight, behavior: 'auto' })
  else
    el.scrollTop = el.scrollHeight
})
</script>

<template>
  <div
    ref="containerRef"
    class="adv-history-panel"
  >
    <div v-if="history.length" class="adv-history-list adv-dialog-reading" :class="fontSizeClass">
      <article
        v-for="entry in history"
        :key="entry.address"
        class="adv-history-entry"
        :class="{ 'is-narration': !entry.character }"
      >
        <p v-if="entry.character" class="adv-history-speaker">
          【{{ entry.character }}】
        </p>
        <p class="adv-history-text">
          {{ entry.character ? `「${entry.text}」` : entry.text }}
        </p>
      </article>
    </div>

    <div v-else class="adv-history-empty">
      <span class="adv-history-empty-icon i-ri-history-line" aria-hidden="true" />
      <p>{{ t('settings.history.empty') }}</p>
    </div>
  </div>
</template>

<style scoped lang="scss">
.adv-history-panel {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  overflow-y: auto;
  padding: calc(20px / var(--adv-screen-scale, 1)) clamp(16px, 4cqi, 48px);
}

.adv-history-list {
  box-sizing: border-box;
  width: 100%;
  max-width: 48em;
  margin: 0 auto;
  color: var(--adv-c-text);
  font-family: var(--adv-font-family, inherit);
}

.adv-history-entry {
  display: grid;
  grid-template-columns: minmax(6em, 10em) minmax(0, 1fr);
  column-gap: 1.25em;
  row-gap: 0.35em;
  align-items: baseline;
  padding-block: 0.9em;
  border-bottom: 1px solid var(--adv-border-subtle, color-mix(in srgb, var(--adv-c-text) 10%, transparent));
}

.adv-history-entry:last-child {
  border-bottom: 0;
}

.adv-history-entry.is-narration {
  grid-template-columns: minmax(0, 1fr);
}

.adv-history-speaker {
  margin: 0;
  color: var(--adv-c-primary);
  font-size: calc(1em * 10 / 11);
  font-weight: 600;
  line-height: 1.4;
  text-align: right;
  overflow-wrap: anywhere;
}

.adv-history-text {
  margin: 0;
  color: var(--adv-c-text);
  text-align: left;
  overflow-wrap: anywhere;
}

.adv-history-entry.is-narration .adv-history-text {
  color: var(--adv-c-text-2);
  font-style: italic;
  line-height: 1.75;
}

.adv-history-empty {
  display: flex;
  height: 100%;
  min-height: 12em;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: calc(12px / var(--adv-screen-scale, 1));
  color: var(--adv-c-text-2);
  font-family: var(--adv-font-family, inherit);
  font-size: calc(18px / var(--adv-screen-scale, 1));
  text-align: center;
}

.adv-history-empty p {
  margin: 0;
}

.adv-history-empty-icon {
  font-size: 2em;
  opacity: 0.45;
}

@mixin compact-history {
  .adv-history-entry {
    grid-template-columns: minmax(0, 1fr);
  }

  .adv-history-speaker {
    text-align: left;
  }
}

@supports not (container-type: inline-size) {
  @media (max-width: 600px) {
    @include compact-history;
  }
}

@container adv-game (max-width: 600px) {
  @include compact-history;
}
</style>
