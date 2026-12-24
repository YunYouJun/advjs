<script setup lang="ts">
import type { Exhibit } from '../../composables/exhibit'
import { computed } from 'vue'
import { useExhibit } from '../../composables/exhibit'
import { useExhibitMemory } from '../../composables/exhibit-memory'
import script from './stories/compiled/same-room.json'

defineProps<{ en: boolean }>()
const { memory, yunleUnlocked } = useExhibitMemory()
const { state, lineKey, trail, location, line, choices, choose, reset } = useExhibit(script as Exhibit, {
  sharedVariables: () => ({
    ...(memory.umbrellaReturned ? { umbrellaReturned: true } : {}),
    ...(memory.caseClosed ? { caseClosed: true } : {}),
  }),
})
defineExpose({ state, lineKey, trail, script })

const time = computed(() => String(location.value.data?.time))
const year = computed(() => time.value.slice(0, 4))
const places: Record<string, string> = {
  'living-1996': '116,122',
  'balcony-1996': '352,103',
  'living-2008': '254,171',
  'crib-2008': '228,103',
  'living-2026': '225,104',
  'window-2026': '336,138',
}
function parsePoint(point: string): [number, number] {
  const [x, y] = point.split(',').map(Number)
  return [x, y]
}
function crossesWallOutsideDoor(a: [number, number], b: [number, number]) {
  const [ax, ay] = a
  const [bx, by] = b
  if ((ax < 305 && bx < 305) || (ax > 305 && bx > 305) || ax === bx)
    return false
  const ratio = (305 - ax) / (bx - ax)
  if (ratio < 0 || ratio > 1)
    return false
  const y = ay + (by - ay) * ratio
  return y < 80 || y > 126
}
const route = computed(() => {
  const pts: string[] = []
  for (const id of trail.value) {
    const point = places[id]
    if (!point)
      continue
    const prev = pts.at(-1)
    if (prev && crossesWallOutsideDoor(parsePoint(prev), parsePoint(point)))
      pts.push('305,112')
    pts.push(point)
  }
  return pts.join(' ')
})
</script>

<template>
  <div class="vellum" data-adv-ui="game">
    <header>
      <strong>{{ time }}</strong>
      <span>{{ location.data?.place }}</span>
      <button type="button" @click="reset">
        {{ en ? 'Replay' : '重演' }}
      </button>
    </header>
    <svg viewBox="0 0 432 260" role="img" :aria-label="en ? 'Apartment floor plan' : '住宅平面图'">
      <!-- The walls, windows, door swings and dimension lines never move. -->
      <g class="structure">
        <path stroke-width="4" d="M96 227H38V34H305V73M149 227H305V133" />
        <path d="M305 34H394V227H305M312 38H390V223H307M305 73V133M309 73V133M96 227V174A53 53 0 0 1 149 227" />
        <path d="M38 23V10M305 23V10M394 23V10M31 17H402M33 21L43 13M300 21L310 13M389 21L399 13M19 33V228M14 39L24 29M14 232L24 222M11 34H28M11 227H28" />
        <path d="M334 34V38M362 34V38M334 223V227M362 223V227M390 85H394M390 168H394" />
      </g>
      <g class="dimensions">
        <text x="171.5" y="14" text-anchor="middle">4 800</text>
        <text x="349.5" y="14" text-anchor="middle">1 600</text>
        <text transform="translate(15 130.5) rotate(-90)" text-anchor="middle">3 450</text>
        <text x="304" y="245" text-anchor="end">1 : 50</text>
        <path d="M314 242H394M314 239V245M354 239V245M394 239V245" />
      </g>
      <g :key="year" class="drawing">
        <!-- The outline of the old sofa remains in all three surveys. -->
        <rect x="57" y="50" width="124" height="47" rx="6" />
        <path d="M59 62H179M68 62V97M102 62V97M136 62V97M170 62V97M74 54H98M107 54H130M141 54H165" />
        <g v-if="year === '1996'">
          <path d="M195 192H261V221H195ZM203 197H253V217H203ZM210 197L214 212H242L246 197M209 192Q228 188 247 192" />
          <circle cx="243" cy="79" r="24" />
          <circle cx="243" cy="79" r="20" />
          <circle cx="243" cy="79" r="3" />
          <path v-for="n in 3" :key="n" :transform="`rotate(${120 * n} 243 79)`" d="M243 76Q229 59 245 61Q257 66 246 78Z" />
          <path d="M320 53H383M328 53V60L318 64L321 73L327 70V88H344V70L350 73L353 64L341 60V53M359 53V77H378V53M362 75H375" />
        </g>
        <g v-else-if="year === '2008'">
          <rect x="202" y="48" width="70" height="38" rx="6" />
          <rect x="208" y="53" width="58" height="28" rx="4" />
          <path d="M224 53V81M211 57H220V77H211Z" />
          <path v-for="n in 12" :key="n" :d="`M${204 + 5 * n} 48v5m0 28v5`" />
          <path d="M282 141H303V219H282ZM286 142V218" />
          <path v-for="n in 16" :key="n" :d="`M286 ${140 + 4.6 * n}h${n % 3 === 0 ? 12 : 16}`" />
          <circle cx="62" cy="160" r="16" />
          <path d="M62 147V160L71 166M62 172V175M48 160H51M73 160H76" />
        </g>
        <g v-else>
          <path d="M352 105H386V196H352ZM354 124H377V143H354ZM354 143H377V162H354ZM346 126H327Q320 126 320 133V152Q320 159 327 159H346ZM326 126V159" />
          <circle cx="368" cy="181" r="9" />
          <path d="M368 181L361 173M357 173L361 169L365 173M201 44H264V83H201Z" />
          <circle cx="225" cy="64" r="16" />
          <circle cx="225" cy="64" r="5" />
          <path d="M254 52V72L243 77" />
          <circle cx="364" cy="67" r="13" />
          <path v-for="n in 7" :key="n" :transform="`rotate(${n * 51} 364 67)`" d="M364 67Q355 56 364 47Q371 57 364 67Z" />
          <g v-if="memory.umbrellaReturned" class="returned-umbrella">
            <path d="M55 218L81 196M59 218Q54 223 51 218Q49 214 54 212M62 212L77 199M64 215L79 202M78 198L83 194" />
            <text x="50" y="205" class="micro-label">LN-07</text>
          </g>
          <g v-if="yunleUnlocked" class="yunle-seal">
            <rect x="268" y="65" width="22" height="14" rx="1.5" />
            <text x="279" y="74.5" text-anchor="middle" class="micro-label">{{ en ? 'YLF' : '云乐' }}</text>
          </g>
        </g>
      </g>
      <polyline class="steps" :points="route" />
      <g :transform="`translate(${places[location.id]})`">
        <circle r="8" />
        <circle r="3" fill="currentColor" />
      </g>
    </svg>
    <div class="memory" aria-live="polite">
      {{ line }}
    </div>
    <p v-if="year === '2026' && memory.umbrellaReturned" class="echo">
      {{ en ? 'A clear umbrella now leans by the entrance, handle engraved 1997-07.' : '玄关门后多了一把透明伞，伞柄刻着 1997-07。' }}
    </p>
    <p v-if="year === '2026' && yunleUnlocked" class="colophon">
      {{ en ? 'In the corner of the record sleeve, a tiny blue imprint reads ' : '唱盘纸套右下角，印着一枚极小的蓝印：' }}<a href="https://www.yunle.fun" target="_blank" rel="noopener noreferrer">{{ en ? 'YunLeFun · 1997–2026' : '云乐坊 · 1997—2026' }}</a>
    </p>
    <div class="walk">
      <button v-for="choice in choices" :key="choice.target.nodeId" type="button" @click="choose(choice)">
        {{ choice.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.vellum {
  --blue: #2563a8;
  --accent: #075fd6;
  --ink: #253c53;
  background: #faf7f0;
  color: var(--ink);
  padding: 16px clamp(16px, 4%, 36px);
}

.dark .vellum {
  --blue: #7cb8ff;
  --accent: #aad8ff;
  --ink: #d6e7f9;
  --grid: rgb(124 184 255 / 6%);
  border: 1px solid rgb(124 184 255 / 28%);
  background:
    linear-gradient(to right, var(--grid) 1px, transparent 1px) 0 0 / 12px 12px,
    linear-gradient(var(--grid) 1px, transparent 1px) 0 0 / 12px 12px,
    #0f1829;
}

header,
.walk {
  display: flex;
  align-items: baseline;
  gap: 0 20px;
  font-size: 14px;
}

header strong {
  font: 600 20px/1.5 var(--vp-font-family-mono);
  color: var(--blue);
}

header button {
  margin-left: auto;
}

svg {
  display: block;
  max-width: 590px;
  max-height: 310px;
  width: 100%;
  margin: 6px auto;
  color: var(--blue);
  stroke: currentColor;
  stroke-width: 0.75px;
  fill: none;
  stroke-linejoin: round;
}

.structure {
  color: var(--ink);
  stroke: currentColor;
}

.dimensions text,
.micro-label {
  stroke: none;
  fill: currentColor;
  font: 8px var(--vp-font-family-mono);
}

.micro-label {
  font-size: 6.5px;
  letter-spacing: 0.04em;
}

.yunle-seal rect {
  stroke-width: 0.75px;
  fill: color-mix(in srgb, var(--blue) 10%, transparent);
}

.drawing :is(path, circle, rect) {
  animation: draw 950ms ease-out;
}

@keyframes draw {
  from {
    stroke-dasharray: 520;
    stroke-dashoffset: 520;
  }
  to {
    stroke-dasharray: 520;
    stroke-dashoffset: 0;
  }
}

.steps {
  stroke-width: 3.5;
  stroke-linecap: round;
  stroke-dasharray: 0.1 6;
}

.memory {
  font: 600 17px/1.8 var(--adv-font-story);
}

.echo,
.colophon {
  margin: 4px 0 0;
  font: 15px/1.7 var(--adv-font-story);
  opacity: 0.85;
}

.colophon {
  font-size: 14px;
  color: var(--blue);
}

.colophon a {
  text-decoration: underline;
  text-underline-offset: 4px;
}

.walk {
  flex-wrap: wrap;
  margin-top: 10px;
  color: var(--blue);
}

.walk button {
  min-height: 44px;
  text-decoration: underline;
  text-underline-offset: 5px;
}

button:hover {
  color: var(--accent);
}

@media (prefers-reduced-motion: reduce) {
  .drawing :is(path, circle, rect) {
    animation: none;
  }
}
</style>
