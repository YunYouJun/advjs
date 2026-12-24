<script setup lang="ts">
import type { ExhibitView } from '../../composables/exhibit'
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { EXHIBIT_MEMORY_KEY, useExhibitMemory } from '../../composables/exhibit-memory'
import { useHomeCopy } from '../../composables/home'
import LostAndFoundDemo from '../home/LostAndFoundDemo.vue'
import DossierShowcase from './DossierShowcase.vue'
import ExhibitSource from './ExhibitSource.vue'

// A separate chunk keeps VitePress's lean hydration transform from removing
// static SVG walls and furniture that are first mounted after hydration.
const SameRoomShowcase = defineAsyncComponent(() => import('./SameRoomShowcase.vue'))

const works = [
  {
    id: 'lost-and-found',
    title: '失物招领处',
    subtitle: '双视图 · Headless Runtime',
    invitation: '换个角度看看末班车，在登记簿上为一把透明伞盖章。',
    note: '车厢与登记簿共用同一个运行时。盖章会执行剧本里的三次 variables/set，伞的去向、座位上的水迹和认领人会同时改变。',
    component: LostAndFoundDemo,
  },
  {
    id: 'dossier',
    title: '卷宗',
    subtitle: '条件分支 · 涂黑解密',
    invitation: '把票根和站台日志放在一起，读出被墨迹盖住的那一行。',
    note: '桌面保留剧本的全部选项，用 runtimeConditionMatches 检查每条 when 条件。集齐票根和日志才能核对记录，找到门卡才能结案。',
    component: DossierShowcase,
  },
  {
    id: 'same-room',
    title: '同一个房间',
    subtitle: '场景语义 · 建筑线稿',
    invitation: '沿着客厅走上几步，看看三十年间，谁坐过同一张沙发。',
    note: '每个选项都指向一个场景锚点。scene.data.time 决定家具的年代，走过的锚点依次连成脚印。回到旧时光也会留下新的一步。',
    component: SameRoomShowcase,
  },
  {
    id: 'hamster',
    title: '仓鼠',
    subtitle: '星海回声 · 16 章旗舰作品',
    invitation: '从一只仓鼠的盛夏午后，走到群星黯淡的那一天。',
  },
]
const stars = [[0, 108], [62, 78], [94, 92], [153, 55], [190, 68], [223, 45], [268, 72], [303, 82], [369, 46], [406, 54], [470, 27], [513, 65], [563, 53], [608, 78], [650, 42], [720, 17]]
const tabs = ['体验', '拆解', '源码']
const copy = useHomeCopy()
const en = computed(() => copy.value.locale === 'en')
const active = shallowRef(works[0])
const view = shallowRef<ExhibitView>()
const ready = ref(false)
const tab = ref(0)
const { memory, yunleUnlocked, hasAnyMemory, clearExhibitMemory } = useExhibitMemory()
const inspectorPayload = computed(() => {
  if (!view.value)
    return null
  return {
    cursor: view.value.state.cursor,
    variables: view.value.state.variables,
    shared: {
      umbrellaReturned: memory.umbrellaReturned,
      caseClosed: memory.caseClosed,
      ...(yunleUnlocked.value ? { colophon: 'yunle.fun' } : {}),
    },
    trail: view.value.trail,
  }
})

function syncHash() {
  const work = works.find(work => work.id === window.location.hash.slice(1)) ?? works[0]
  if (work !== active.value) {
    tab.value = 0
    active.value = work
  }
}

onMounted(() => {
  syncHash()
  ready.value = true
  window.addEventListener('hashchange', syncHash)
})
onBeforeUnmount(() => window.removeEventListener('hashchange', syncHash))

function moveTab(event: KeyboardEvent) {
  const keys: Record<string, number> = {
    ArrowLeft: (tab.value + tabs.length - 1) % tabs.length,
    ArrowRight: (tab.value + 1) % tabs.length,
    Home: 0,
    End: tabs.length - 1,
  }
  const index = keys[event.key]
  if (index === undefined)
    return
  event.preventDefault()
  tab.value = index
  document.getElementById(`exhibit-tab-${index}`)?.focus()
}
</script>

<template>
  <div class="exhibition">
    <span v-for="work in works" :id="work.id" :key="work.id" class="catalog-anchor" />
    <nav class="catalog" aria-label="作品目录">
      <a v-for="(work, i) in works" :key="work.id" :href="`#${work.id}`" :aria-current="work === active ? 'location' : undefined">
        <small>0{{ i + 1 }}</small>{{ work.title }}
      </a>
    </nav>
    <header class="placard">
      <h2>{{ active.title }}</h2>
      <div>{{ active.subtitle }}</div>
      <p>{{ active.invitation }}</p>
    </header>
    <template v-if="active.component">
      <div class="tabs" role="tablist" aria-label="作品视图" @keydown="moveTab">
        <button
          v-for="(label, i) in tabs" :id="`exhibit-tab-${i}`" :key="label"
          role="tab" type="button" :aria-selected="tab === i" :tabindex="tab === i ? 0 : -1"
          :aria-controls="`exhibit-panel-${i}`" @click="tab = i"
        >
          {{ label }}
        </button>
      </div>
      <div v-show="tab === 0" id="exhibit-panel-0" role="tabpanel" aria-labelledby="exhibit-tab-0">
        <component
          :is="active.component" v-if="ready" :key="active.id" ref="view"
          v-bind="active.id === 'lost-and-found' ? { mode: 'expanded' } : { en }"
        />
      </div>
      <div v-show="tab === 1" id="exhibit-panel-1" role="tabpanel" tabindex="0" aria-labelledby="exhibit-tab-1">
        <p>{{ active.note }}</p>
        <pre v-if="inspectorPayload" class="inspector">{{ JSON.stringify(inspectorPayload, null, 2) }}</pre>
        <div class="memory-bar">
          <span>跨作品记忆：<code>{{ EXHIBIT_MEMORY_KEY }}</code></span>
          <button v-if="hasAnyMemory" type="button" @click="clearExhibitMemory">
            清除跨作品记忆
          </button>
        </div>
      </div>
      <div v-show="tab === 2" id="exhibit-panel-2" role="tabpanel" aria-labelledby="exhibit-tab-2">
        <ExhibitSource v-if="tab === 2 && view" :view="view" />
      </div>
    </template>
    <article v-else class="flagship">
      <svg viewBox="0 0 720 140" aria-hidden="true">
        <polyline :points="stars.join(' ')" />
        <circle v-for="([x, y], i) in stars" :key="i" :cx="x" :cy="y" :r="i % 5 === 0 ? 5 : 2" />
      </svg>
      <h3>从笼子里望向星海</h3>
      <p>十六章连成一条航线。沿章节星图寻找下一站，亲手对齐星图，观察一个文明怎样诞生、演化，又怎样看见观察者。</p>
      <p>旅途中解锁的 8 张 CG 收在画廊里。打开 Extras 音乐室，还能重听 8 首 BGM。通关后，回到标题页，试试第二周目的「回声演算」。</p>
      <p>在仓库根目录运行 <code>pnpm demo:hamster</code></p>
      <footer>
        <a href="https://github.com/YunYouJun/advjs/tree/main/demo/hamster">仓鼠项目</a>
        <a href="https://github.com/YunYouJun/advjs/tree/main/demo/starter">demo/starter</a>
        <a href="https://demo.advjs.org">武林外传</a>
        <a href="https://love.demo.advjs.org">Love</a>
      </footer>
    </article>
  </div>
</template>

<style scoped>
.exhibition {
  container-type: inline-size;
}

.catalog,
.tabs,
footer {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0 clamp(24px, 5cqi, 48px);
}

.catalog,
.tabs {
  border-bottom: 1px solid var(--vp-c-border);
}

.catalog a,
.tabs button {
  padding: 10px 2px;
  text-decoration: none;
  color: var(--vp-c-text-2);
  font-size: 15px;
  line-height: 24px;
}

.catalog-anchor {
  display: block;
  scroll-margin-top: var(--vp-nav-height);
  /* VitePress temporarily focuses hash targets when scrolling to them. */
  outline: none;
}

.catalog a:focus-visible,
.tabs button:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

@media (min-width: 960px) {
  #exhibit-panel-0 {
    min-height: 540px;
  }
}

.catalog small {
  font: 12px var(--vp-font-family-mono);
  margin-right: 8px;
}

.catalog a[aria-current],
.tabs button[aria-selected='true'] {
  color: var(--vp-c-text-1);
  font-weight: 600;
  box-shadow: inset 0 -2px currentColor;
}

.catalog a:hover,
.tabs button:hover {
  color: var(--vp-c-brand-1);
}

.placard {
  color: var(--vp-c-text-2);
  font-size: 14px;
}

.exhibition .placard h2 {
  margin: 22px 0 2px;
  padding: 0;
  border: none;
  background: none;
  font-size: 25px;
  line-height: 1.4;
  color: var(--vp-c-text-1);
}

.placard p {
  margin: 6px 0 8px;
  font: 16px/1.7 var(--adv-font-story);
}

.inspector {
  padding: 18px;
  color: var(--vp-c-text-1);
  background: var(--vp-c-bg-soft);
  font: 14px/1.6 var(--vp-font-family-mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.memory-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-top: 12px;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.memory-bar button {
  color: var(--vp-c-text-1);
  text-decoration: underline;
  text-underline-offset: 4px;
}

.memory-bar button:hover {
  color: var(--vp-c-brand-1);
}

.flagship {
  margin-top: 30px;
  border-top: 1px solid var(--vp-c-border);
}

.flagship svg {
  display: block;
  width: 100%;
  margin: 12px 0;
  color: var(--vp-c-text-2);
  overflow: visible;
}

.flagship polyline {
  stroke: currentColor;
  stroke-width: 0.75;
  fill: none;
}

.flagship circle {
  fill: var(--vp-c-brand-1);
}

.flagship h3 {
  font: 700 24px/1.5 var(--adv-font-story);
}

.flagship footer {
  margin-top: 28px;
  padding-top: 16px;
  border-top: 1px solid var(--vp-c-border);
}

@container (max-width: 520px) {
  .catalog {
    display: grid;
    grid-template-columns: 1fr 1fr;
    justify-items: start;
    column-gap: 8px;
  }
}
</style>
