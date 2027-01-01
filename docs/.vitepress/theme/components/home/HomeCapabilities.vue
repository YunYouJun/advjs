<script setup lang="ts">
import type { PlayOptions } from '../../composables/hero'
import type { CapabilityStatus } from './data/capabilities'
import type { SkinId } from './data/skin-ids'
import { computed, inject, nextTick, ref, useTemplateRef } from 'vue'
import { playKey } from '../../composables/hero'
import { useHomeCopy } from '../../composables/home'
import { useHomeSkin } from '../../composables/skin'
import FeatureStatus from '../FeatureStatus.vue'
import { capabilities } from './data/capabilities'
import HomeRich from './HomeRich.vue'

const t = useHomeCopy()
const { set, skin } = useHomeSkin()
const play = inject(playKey)!

const INSPECT_ACTIONS: Record<string, { labelKey: 'tryJson' | 'tryXray' | 'tryFlow', options: PlayOptions, skin?: SkinId }> = {
  program: { labelKey: 'tryJson', options: { tab: 'json' } },
  devtools: { labelKey: 'tryJson', options: { tab: 'json' } },
  conditions: { labelKey: 'tryXray', options: { tab: 'stage', xray: true }, skin: 'scifi' },
  choiceActions: { labelKey: 'tryXray', options: { tab: 'stage', xray: true }, skin: 'scifi' },
  jumps: { labelKey: 'tryFlow', options: { tab: 'flow' } },
  chapters: { labelKey: 'tryFlow', options: { tab: 'flow' } },
}

async function visit(id: SkinId) {
  if (skin.value !== id)
    await set(id)
  if (skin.value === id)
    play()
}

async function inspect(id: string) {
  const action = INSPECT_ACTIONS[id]
  if (!action)
    return
  if (action.skin && skin.value !== action.skin)
    await set(action.skin)
  if (!action.skin || skin.value === action.skin)
    play(action.options)
}

const STATUSES: CapabilityStatus[] = ['shown', 'station']

const featured = ['syntax', 'jumps', 'conditions', 'choiceActions', 'snapshots', 'hostUi', 'program', 'devtools', 'tachie', 'cg', 'glossary', 'check']
const expanded = ref(false)
const control = useTemplateRef('control')

async function toggle() {
  expanded.value = !expanded.value
  await nextTick()
  const button = control.value
  if (!expanded.value && button) {
    const rect = button.getBoundingClientRect()
    if (rect.top < 64 || rect.bottom > window.innerHeight)
      button.scrollIntoView({ block: 'nearest' })
  }
}

const groups = computed(() => STATUSES.map(status => ({
  status,
  ...t.value.capabilities.groups[status],
  items: capabilities
    .filter(item => item.status === status)
    .map(item => ({
      ...item,
      rank: featured.includes(item.id) ? featured.indexOf(item.id) : featured.length,
      ...t.value.capabilities.items[item.id],
      external: item.href.startsWith('http'),
    }))
    .sort((a, b) => a.rank - b.rank),
})))

const total = capabilities.length
</script>

<template>
  <section id="features" class="h-section capabilities" aria-labelledby="capabilities-title">
    <header class="h-head">
      <a class="h-anchor h-hud" href="#features">{#features}</a>
      <h2 id="capabilities-title" class="h-title">
        {{ t.capabilities.title }}
      </h2>
      <p class="h-lead">
        {{ t.capabilities.lead }}
        <a class="h-link" href="/guide/demos#home-tour">{{ t.capabilities.tour }} →</a>
      </p>
    </header>

    <div class="ledger">
      <section
        v-for="group in groups"
        :key="group.status"
        class="column"
        :class="`is-${group.status}`"
        :aria-labelledby="`capabilities-${group.status}`"
      >
        <h3 :id="`capabilities-${group.status}`" class="column-head">
          <span class="mark" aria-hidden="true" />
          <span class="column-title">{{ group.title }}</span>
          <span class="column-count">{{ group.items.length }} / {{ total }}</span>
        </h3>
        <p class="column-note">
          {{ group.note }}
        </p>
        <ul :id="`items-${group.status}`" class="items">
          <li v-for="item in group.items" :key="item.id" :hidden="item.rank === featured.length && !expanded" :class="{ extra: item.rank === featured.length }">
            <a
              class="item"
              :href="item.href"
              :target="item.external ? '_blank' : undefined"
              :rel="item.external ? 'noreferrer' : undefined"
            >
              <span class="item-name">{{ item.name }}<FeatureStatus v-if="item.feature" :id="item.feature" class="item-status" /></span>
              <span v-if="item.note" class="item-note"><HomeRich :text="item.note" /></span>
              <span v-if="item.external" class="item-source">{{ t.capabilities.source }}</span>
              <span class="item-arrow i-ri-arrow-right-up-line" aria-hidden="true" />
            </a>
            <button v-if="item.skin" type="button" class="item-example" @click="visit(item.skin)">
              ▶ {{ t.skins[item.skin].name }}
            </button>
            <button
              v-else-if="INSPECT_ACTIONS[item.id]"
              type="button"
              class="item-example"
              @click="inspect(item.id)"
            >
              ▶ {{ t.capabilities[INSPECT_ACTIONS[item.id].labelKey] }}
            </button>
            <a v-if="item.exampleHref && item.example" class="item-example" :href="item.exampleHref">
              {{ item.example }}
            </a>
          </li>
        </ul>
      </section>
    </div>
    <div class="controls">
      <span aria-live="polite">{{ t.capabilities.count(expanded, featured.length, total) }}</span>
      <button ref="control" type="button" aria-controls="items-shown items-station" :aria-expanded="expanded" @click="toggle">
        {{ t.capabilities.toggle(expanded, total - featured.length) }}
      </button>
    </div>
  </section>
</template>

<style scoped>
/* Status marks: a lit dot, a ring */
.capabilities {
  --shown: var(--vp-c-brand-1);
  --station: var(--vp-c-text-1);
}

.ledger {
  display: grid;
  gap: 40px;
}

@media (min-width: 960px) {
  .ledger {
    grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
    gap: 48px;
  }

  /* The script list is the longer one: let it run in two columns of its own */
  .is-shown .items {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 32px;
  }
}

.controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--vp-c-divider);
  font: 12px var(--h-mono);
  color: var(--vp-c-text-3);
}

.controls button {
  scroll-margin-top: var(--vp-nav-height);
  min-height: 44px;
  font: 600 14px var(--h-system);
  color: var(--vp-c-brand-1);
}

@media (prefers-reduced-motion: no-preference) {
  .extra:not([hidden]) {
    animation: reveal 240ms var(--h-ease);
  }
}

@keyframes reveal {
  from {
    opacity: 0;
  }
}

@media (scripting: none) {
  .items li[hidden] {
    display: list-item !important;
  }
  .controls {
    display: none;
  }
}

.item-status {
  margin-left: 8px;
}

.column-head {
  display: flex;
  gap: 10px;
  align-items: center;
  margin: 0;
  padding-bottom: 10px;
  border-bottom: 2px solid var(--vp-c-text-1);
  font-size: 17px;
  font-weight: 700;
}

.mark {
  flex: none;
  width: 11px;
  height: 11px;
  box-sizing: border-box;
  border-radius: 50%;
}

.is-shown .mark {
  background: var(--shown);
  box-shadow: 0 0 0 3px var(--vp-c-brand-soft);
}

.is-station .mark {
  border: 2px solid var(--station);
}

.column-count {
  margin-left: auto;
  font-family: var(--h-mono);
  font-size: 12px;
  font-weight: 500;
  color: var(--vp-c-text-3);
}

.column-note {
  margin: 8px 0 6px;
  font-size: 13px;
  color: var(--vp-c-text-3);
}

.items {
  margin: 0;
  padding: 0;
  list-style: none;
}

.items > li {
  border-bottom: 1px solid var(--vp-c-divider);
}

.item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 2px 10px;
  padding: 11px 2px;
  color: var(--vp-c-text-1);
  text-decoration: none;
  transition: background-color 0.2s;
}

.item:hover {
  background: var(--vp-c-default-soft);
}

.item-example {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  margin-bottom: 8px;
  padding: 0 2px;
  color: var(--vp-c-brand-1);
  font-size: 13px;
  text-decoration: underline;
  text-underline-offset: 2px;
}

@media (max-width: 639px) {
  .item-example {
    min-height: 36px;
    padding: 4px 2px;
  }
}

.item-name {
  grid-column: 1;
  font-size: 15px;
  font-weight: 600;
}

.item-note {
  grid-column: 1;
  font-size: 13px;
  line-height: 1.6;
  color: var(--vp-c-text-3);
}

.item-note :deep(code) {
  padding: 0 4px;
  border-radius: 3px;
  font-family: var(--h-mono);
  font-size: 0.92em;
  background: var(--vp-c-default-soft);
}

.item-source {
  grid-column: 2;
  grid-row: 1;
  align-self: center;
  font-family: var(--h-mono);
  font-size: 10.5px;
  color: var(--vp-c-text-3);
}

.item-arrow {
  grid-column: 2;
  grid-row: 1 / span 2;
  align-self: center;
  justify-self: end;
  font-size: 14px;
  color: var(--vp-c-text-3);
  transition:
    color 0.2s,
    transform 0.2s var(--h-ease);
}

.item:has(.item-source) .item-arrow {
  grid-row: 2;
}

.item:hover .item-arrow,
.item:focus-visible .item-arrow {
  color: var(--vp-c-brand-1);
  transform: translate(2px, -2px);
}

@media (prefers-reduced-motion: reduce) {
  .item,
  .item-arrow {
    transition: none;
  }
}
</style>
