<script setup lang="ts">
import type { RuntimeProgressionController } from '@advjs/client/runtime/progression'
import type { SkinId } from './data/skin-ids'
import { createBrowserRuntimeProgression } from '@advjs/client/runtime/progression'
import { computed, onMounted, ref, watch } from 'vue'
import { validateRuntimeSaveRecord } from '../../../../../packages/core/src/storage/validate'
import { useHomeCopy } from '../../composables/home'
import { usePlayer } from '../../composables/player'
import { useHomeSkin } from '../../composables/skin'

const stops: SkinId[] = ['tram', 'romance', 'book', 'life', 'fantasy', 'scifi']
const t = useHomeCopy()
const { skin, set } = useHomeSkin()
const { ended, started, activity, choices, instantText, skipping, selectingId, current, save, load, auto } = usePlayer()
const stamps = ref<string[]>([])
const count = computed(() => stops.filter(id => stamps.value.includes(id)).length)
const message = ref('')
const open = ref(false)
const hasSave = ref(false)
const slot = computed(() => `advjs:home:quick:${skin.value}`)
let progression: RuntimeProgressionController | undefined

function checkSlot() {
  message.value = ''
  try {
    hasSave.value = localStorage.getItem(slot.value) !== null
  }
  catch {
    hasSave.value = false
  }
}

onMounted(() => {
  checkSlot()
  try {
    progression = createBrowserRuntimeProgression(
      { id: 'home-ticket', keys: ['stamps'] },
      { unlockKeys: ['stamps'] },
    )
    const saved = progression.restore({}).stamps
    if (Array.isArray(saved))
      stamps.value = stops.filter(id => saved.includes(id))
  }
  catch {
    // A private tab can still collect stamps in memory.
  }
})
watch(skin, checkSlot)
watch(ended, (done) => {
  if (!done)
    return
  open.value = true
  if (stamps.value.includes(skin.value))
    return
  stamps.value = [...stamps.value, skin.value]
  try {
    if (progression)
      progression.capture({ stamps: [...stamps.value] })
    else
      message.value = t.value.ticket.unavailable
  }
  catch {
    message.value = t.value.ticket.unavailable
  }
})

function quickSave() {
  try {
    const record = { id: slot.value, snapshot: save(), updatedAt: Date.now() }
    localStorage.setItem(slot.value, JSON.stringify(record))
    hasSave.value = true
    message.value = t.value.ticket.saved
  }
  catch {
    message.value = t.value.ticket.unavailable
  }
}

function quickLoad() {
  try {
    const record = validateRuntimeSaveRecord(JSON.parse(localStorage.getItem(slot.value) ?? 'null'))
    if (record.id !== slot.value || !load(record.snapshot))
      throw new Error('Invalid demo save')
    auto.value = false
    message.value = t.value.ticket.loaded
  }
  catch {
    message.value = t.value.ticket.invalid
  }
}
</script>

<template>
  <details class="ticket" :open="open" @toggle="open = ($event.target as HTMLDetailsElement).open">
    <summary>{{ t.ticket.title }} · {{ count }}/{{ stops.length }}</summary>
    <div class="stops">
      <button
        v-for="id in stops" :key="id" type="button" :disabled="skin === id"
        :class="{ stamped: stamps.includes(id) }" @click="set(id)"
      >
        {{ stamps.includes(id) ? '✓' : '○' }} {{ t.skins[id].name }}
      </button>
    </div>
    <p>{{ count === stops.length ? t.ticket.letter : t.ticket.hint }}</p>
    <div class="tools">
      <button type="button" :aria-pressed="instantText" @click="instantText = !instantText">
        {{ t.ticket.instant }}
      </button>
      <button type="button" :disabled="!started || ended || !!activity || !!choices.length" :aria-pressed="skipping" @click="skipping = !skipping">
        {{ skipping ? t.ticket.stop : t.ticket.skip }}
      </button>
      <button type="button" :disabled="!started || ended || !!selectingId || current?.kind === 'scene'" @click="quickSave">
        {{ t.ticket.save }}
      </button>
      <button type="button" :disabled="!hasSave || !!selectingId" @click="quickLoad">
        {{ t.ticket.load }}
      </button>
    </div>
    <span role="status">{{ message }}</span>
  </details>
</template>

<style scoped>
.ticket {
  margin-top: 12px;
  border-block: 1px dashed var(--vp-c-divider);
  font-size: 13px;
  color: var(--vp-c-text-2);
}

summary {
  padding: 10px 0;
  font-weight: 600;
  color: var(--vp-c-text-1);
  cursor: pointer;
}

.stops,
.tools {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
}

.ticket button {
  min-height: 36px;
  cursor: pointer;
}

button:disabled {
  cursor: default;
  opacity: 0.55;
}

button:enabled:hover,
.stamped,
button[aria-pressed='true'] {
  color: var(--vp-c-brand-1);
}

.tools button {
  padding-inline: 8px;
  border-radius: 6px;
  background: var(--vp-c-default-soft);
}

.tools button[aria-pressed='true'] {
  box-shadow: inset 0 0 0 1px currentColor;
}

.ticket p {
  margin: 6px 0 12px;
  line-height: 1.6;
}

.ticket[open] {
  padding-bottom: 12px;
}
</style>
