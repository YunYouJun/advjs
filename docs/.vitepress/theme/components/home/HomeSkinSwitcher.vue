<script setup lang="ts">
import type { SkinId } from './data/skin-ids'
import { computed, ref, useId, useTemplateRef } from 'vue'
import { useHomeCopy } from '../../composables/home'
import { useHomeSkin } from '../../composables/skin'
import { SKINS } from './data/skin-ids'

/**
 * Picks the game the page plays: a shelf of title cards, each a tiny still of its world.
 * Unpicked cards wait in faded colour and wake on hover; the picked one is framed in its own
 * material. A radio group: one tab stop, arrow keys move and select.
 */

const t = useHomeCopy()
const { skin, set, preload, failed, incoming } = useHomeSkin()
const labelId = useId()

const expanded = ref(false)
const featured: SkinId[] = ['tram', 'romance', 'fantasy']
const allStories = [...featured, ...SKINS.filter(id => !featured.includes(id))]
const items = computed(() => {
  // A shared link or a sequel can land on a story outside the short list.
  const shortlist = featured.includes(skin.value) ? featured : [...featured.slice(0, 2), skin.value]
  return (expanded.value ? allStories : shortlist).map(id => ({ id, ...t.value.skins[id] }))
})
const cards = useTemplateRef('cards')
const announcement = ref('')

async function pick(id: SkinId) {
  if (id === skin.value)
    return
  await set(id)
  if (skin.value !== id)
    return
  announcement.value = t.value.skins.switched(t.value.skins[id].name)
}

function onKeydown(event: KeyboardEvent, index: number) {
  const last = items.value.length - 1
  const to = {
    ArrowRight: index === last ? 0 : index + 1,
    ArrowDown: index === last ? 0 : index + 1,
    ArrowLeft: index === 0 ? last : index - 1,
    ArrowUp: index === 0 ? last : index - 1,
    Home: 0,
    End: last,
  }[event.key]
  if (to === undefined)
    return
  event.preventDefault()
  pick(items.value[to].id)
  cards.value?.querySelectorAll('button')[to]?.focus()
}
</script>

<template>
  <div class="shelf">
    <div class="shelf-head">
      <span :id="labelId" class="shelf-label">{{ t.skins.label }}</span>
      <button v-if="failed" type="button" class="h-link" @click="set(failed)">
        {{ t.skins[failed].name }} · {{ t.souvenir.retry }}
      </button>
      <span v-else-if="incoming" role="status">{{ t.souvenir.loading }}</span>
      <button type="button" class="more" :aria-expanded="expanded" aria-controls="home-stories" @click="expanded = !expanded">
        {{ expanded ? t.skins.less : t.skins.more }}
        <span aria-hidden="true">{{ expanded ? '−' : '+' }}</span>
      </button>
    </div>
    <div id="home-stories" ref="cards" class="cards" :class="{ expanded }" role="radiogroup" :aria-labelledby="labelId">
      <button
        v-for="(item, i) in items"
        :key="item.id"
        type="button"
        role="radio"
        class="card"
        :class="`is-${item.id}`"
        :aria-checked="skin === item.id"
        :tabindex="skin === item.id ? 0 : -1"
        @click="pick(item.id)"
        @keydown="onKeydown($event, i)"
        @pointerenter="preload(item.id)"
        @focus="preload(item.id)"
      >
        <span class="still" aria-hidden="true" />
        <span class="text">
          <span class="name">{{ item.name }}</span>
          <span class="genre">{{ item.genre }}</span>
        </span>
      </button>
    </div>
    <span class="h-sr" aria-live="polite">{{ announcement }}</span>
  </div>
</template>

<style scoped>
.shelf {
  display: grid;
  gap: 6px 20px;
}

.shelf-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.more {
  min-height: 40px;
  color: var(--vp-c-brand-1);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

@media (min-width: 960px) {
  .shelf-head {
    flex-direction: column;
    align-items: flex-start;
  }

  .shelf {
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 24px;
  }
}

.shelf-label {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.24em;
  color: var(--vp-c-text-3);
}

.cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

@media (min-width: 640px) {
  .cards.expanded {
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 10px;
  }
}

/* Each card is its world's own paper, ink and accent */
.card {
  --paper: #fff;
  --ink: #222;
  --accent: #222;
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: stretch;
  min-width: 0;
  padding: 5px 5px 7px;
  border-radius: 10px;
  color: var(--ink);
  text-align: left;
  cursor: pointer;
  background: var(--paper);
  box-shadow: 0 1px 0 rgba(0, 0, 0, 0.12);
  filter: saturate(0.68);
  opacity: 0.72;
  transition:
    filter 0.3s ease,
    opacity 0.3s ease,
    box-shadow 0.3s ease;
}

@media (min-width: 960px) {
  .card {
    flex-direction: row;
    gap: 10px;
    align-items: center;
    padding: 5px 12px 5px 5px;
  }
}

/* Hover restores colour while every card stays aligned in its row. */
.card:hover,
.card:focus-visible {
  filter: none;
  opacity: 1;
}

.card[aria-checked='true'] {
  filter: none;
  opacity: 1;
  box-shadow: 0 10px 18px -12px rgba(0, 0, 0, 0.5);
}

.still {
  display: block;
  flex: none;
  width: 100%;
  aspect-ratio: 64 / 44;
  background: var(--cover) center / cover;
  border-radius: 6px;
  overflow: hidden;
}

@media (min-width: 640px) {
  .still {
    align-self: center;
    width: 64px;
  }
}

.text {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1px;
  min-width: 0;
}

.name {
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1.25;
  text-align: center;
  text-wrap: balance;
  hyphens: auto;
  overflow-wrap: break-word;
}

@media (min-width: 960px) {
  .name {
    overflow: hidden;
    font-size: 14px;
    text-align: left;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
}

.genre {
  display: none;
  font-size: 11px;
  letter-spacing: 0.08em;
  opacity: 0.65;
}

@media (min-width: 960px) {
  .genre {
    display: block;
  }
}

@media (960px <= width < 1360px) {
  .card {
    gap: 8px;
    padding-right: 8px;
  }

  .still {
    width: 48px;
  }

  .name {
    font-size: 13px;
  }
}

.adv-home .card:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}

/* 末班电车: green-black car, amber LEDs, an enamel rule when picked */
.card.is-tram {
  --cover: url('https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/games/advjs-home/v1/tram/cover.a9bd3fe8d51b.webp');
  --paper: #111614;
  --ink: #ffb13b;
  --accent: #1e6b50;
}

.is-tram .name {
  text-shadow: 0 0 6px rgba(255, 177, 59, 0.6);
}

.is-tram[aria-checked='true'] {
  box-shadow:
    inset 0 0 0 2px #1e6b50,
    inset 0 0 0 3.5px #eef3ef,
    0 10px 18px -12px rgba(0, 0, 0, 0.6);
}

/* 人生模拟器: archival linen, sage ruler ticks, brass highlight when picked */
.card.is-life {
  --cover: url('https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/games/advjs-home/v1/life/cover.ecb2595bd13e.webp');
  --paper: #f3efe6;
  --ink: #24302b;
  --accent: #2f5e4e;
  border-radius: 6px;
}

.is-life[aria-checked='true'] {
  box-shadow:
    inset 0 0 0 1.5px #2f5e4e,
    0 10px 18px -12px rgba(47, 94, 78, 0.55);
}

.is-life[aria-checked='true'] .name {
  color: #2f5e4e;
}

/* 星海观测站: graphite, mono type, orange corner brackets when picked */
.card.is-scifi {
  --cover: url('https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/games/advjs-home/v1/scifi/cover.766d9b9ec013.webp');
  --paper: #0c0d0e;
  --ink: #e9e7e1;
  --accent: #ff5a1f;
  border-radius: 3px;
}

.is-scifi .name {
  font-family: var(--h-mono);
  font-size: 12.5px;
  letter-spacing: 0.04em;
}

@media (width < 640px) {
  .adv-home[data-locale='en'] .cards {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .card {
    padding-inline: 4px;
  }

  .is-scifi .name {
    font-size: 11px;
    letter-spacing: 0;
  }
}

.is-scifi[aria-checked='true']::before,
.is-scifi[aria-checked='true']::after {
  content: '';
  position: absolute;
  width: 9px;
  height: 9px;
  border: solid #ff5a1f;
}

.is-scifi[aria-checked='true']::before {
  top: -3px;
  left: -3px;
  border-width: 2px 0 0 2px;
}

.is-scifi[aria-checked='true']::after {
  right: -3px;
  bottom: -3px;
  border-width: 0 2px 2px 0;
}

/* 放课后: sunset paper, rounded type, a white and rose ring when picked */
.card.is-romance {
  --cover: url('https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/games/advjs-home/v1/romance/cover.3bc8d74131ee.webp');
  --paper: #f3dfca;
  --ink: #4a3a35;
  --accent: #d94f6a;
  border-radius: 14px;
  font-family: 'Hiragino Maru Gothic ProN', 'Yuanti SC', 'YuanTi SC', 'Arial Rounded MT Bold', var(--h-system);
}

.is-romance[aria-checked='true'] {
  box-shadow:
    0 0 0 2px #fff,
    0 0 0 4px #d94f6a,
    0 10px 18px -12px rgba(120, 60, 40, 0.6);
}

/* 地图之外: parchment, Song type, a double rule when picked */
.card.is-fantasy {
  --cover: url('https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/games/advjs-home/v1/fantasy/cover.6ef90d33438c.webp');
  --paper: #ece2cb;
  --ink: #2a1f16;
  --accent: #a8321c;
  border-radius: 2px;
  font-family: var(--h-story);
}

.is-fantasy[aria-checked='true'] {
  outline: 1.5px solid #2a1f16;
  outline-offset: 2px;
  box-shadow:
    inset 0 0 0 1px #2a1f16,
    0 10px 18px -12px rgba(42, 31, 22, 0.6);
}

.is-fantasy[aria-checked='true'] .name {
  color: #a8321c;
}

/* 小仓鼠的夏天: cream paper, Kai type, a wobbly pen line when picked */
.card.is-book {
  --cover: url('https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/games/advjs-home/v1/book/cover.26be0480d22c.webp');
  --paper: #fbf6ea;
  --ink: #3c2f22;
  --accent: #e86a4f;
  border-radius: 255px 15px 225px 15px / 15px 225px 15px 255px;
  font-family: 'Kaiti SC', 'STKaiti', 'KaiTi', 'BiauKai', var(--h-story);
}

.is-tram .still {
  background-position: left;
}

.is-book .still {
  background-position: 7% 97%;
  background-size: 250% auto;
  border-radius: 40px 8px 30px 8px / 8px 30px 8px 40px;
}

.is-book[aria-checked='true'] {
  box-shadow:
    0 0 0 2px #3c2f22,
    0 10px 18px -12px rgba(60, 47, 34, 0.6);
}

:root:not(.dark) .card:is(.is-tram, .is-scifi):not([aria-checked='true'], :hover, :focus-visible) {
  filter: saturate(0.7);
  opacity: 0.92;
}

:root:not(.dark) .card:is(.is-tram, .is-scifi)[aria-checked='false'] .genre {
  opacity: 0.86;
}

:root.dark .card:not([aria-checked='true']) {
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.08);
}

:root.dark .card:not([aria-checked='true'], :hover, :focus-visible) {
  filter: saturate(0.68) brightness(0.76);
  opacity: 1;
}

:root.dark .card[aria-checked='false'] .genre {
  opacity: 0.94;
}

@media (prefers-reduced-motion: reduce) {
  .card {
    transition: none;
  }
}
</style>
