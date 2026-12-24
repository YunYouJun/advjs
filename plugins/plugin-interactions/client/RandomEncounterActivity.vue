<script setup lang="ts">
import type { JsonValue, RuntimePendingActivity } from '@advjs/types'
import type { RandomEncounterChoice, RandomEncounterEntry } from './tabletop-logic'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { activityMessages } from './messages'
import { clampVariableDeltas, createInitialSeed, normalizeEncounterEntries, pickWeightedEncounter } from './tabletop-logic'
import './style.css'

const props = defineProps<{
  activity: RuntimePendingActivity
}>()
const emit = defineEmits<{
  complete: [result: JsonValue]
  back: []
}>()

const { locale, t } = useI18n({ useScope: 'local', messages: activityMessages })

const drawn = ref<RandomEncounterEntry | null>(null)
const drawnSeed = ref<number | undefined>(undefined)
const selectedChoiceId = ref<string | undefined>(undefined)

const title = computed(() => {
  const raw = props.activity.input.title
  return typeof raw === 'string' && raw.trim() ? raw.trim() : t('encounter.title')
})
const description = computed(() => {
  const raw = props.activity.input.description
  return typeof raw === 'string' && raw.trim() ? raw.trim() : t('encounter.description')
})
const prompt = computed(() => {
  const raw = props.activity.input.prompt
  return typeof raw === 'string' && raw.trim() ? raw.trim() : ''
})
const choiceButtons = ref<HTMLButtonElement[]>([])
const allowedVariables = computed(() => {
  const raw = props.activity.input.allowedVariables
  if (!Array.isArray(raw))
    return undefined
  return raw.filter((item): item is string => typeof item === 'string' && Boolean(item))
})
const maxDelta = computed(() => {
  const raw = props.activity.input.maxDelta
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : 10
})
const fixedSeed = computed(() => {
  const raw = props.activity.input.seed
  return typeof raw === 'number' && Number.isFinite(raw) ? (Math.trunc(raw) >>> 0) : undefined
})
const contextEntries = computed(() => {
  const raw = props.activity.input.contextVariables
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return []
  return Object.entries(raw as Record<string, unknown>)
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([key, value]) => ({ key, value: String(value) }))
})
const fallbackDeck = computed<RandomEncounterEntry[]>(() => [
  {
    id: 'quiet-omens',
    title: t('encounter.fallbackTitle'),
    summary: t('encounter.fallbackSummary'),
    tone: 'neutral',
    weight: 1,
  },
])
const deck = computed(() => {
  const parsed = normalizeEncounterEntries(props.activity.input.events)
  return parsed.length > 0 ? parsed : fallbackDeck.value
})
const selectedChoice = computed<RandomEncounterChoice | undefined>(() => {
  if (!drawn.value?.choices?.length)
    return undefined
  return drawn.value.choices.find(choice => choice.id === selectedChoiceId.value) ?? drawn.value.choices[0]
})
const effectiveDeltas = computed(() => {
  if (!drawn.value)
    return {}
  const base = clampVariableDeltas(drawn.value.deltas, allowedVariables.value, maxDelta.value)
  const choice = clampVariableDeltas(selectedChoice.value?.deltas, allowedVariables.value, maxDelta.value)
  const merged: Record<string, number> = { ...base }
  for (const [key, delta] of Object.entries(choice)) {
    merged[key] = (merged[key] ?? 0) + delta
  }
  return clampVariableDeltas(merged, allowedVariables.value, maxDelta.value)
})
const deltaEntries = computed(() => Object.entries(effectiveDeltas.value))

function reset() {
  drawn.value = null
  drawnSeed.value = undefined
  selectedChoiceId.value = undefined
}

function drawEncounter() {
  const seed = fixedSeed.value ?? createInitialSeed()
  const picked = pickWeightedEncounter(deck.value, seed)
  if (!picked)
    return
  drawn.value = picked.entry
  drawnSeed.value = picked.seed
  selectedChoiceId.value = picked.entry.choices?.[0]?.id
}

function resolveEncounter() {
  if (!drawn.value)
    return
  const choice = selectedChoice.value
  emit('complete', {
    id: drawn.value.id,
    title: drawn.value.title,
    summary: drawn.value.summary,
    source: 'deck',
    ...(choice ? { choiceId: choice.id } : {}),
    outcome: choice?.outcome ?? drawn.value.tone ?? 'neutral',
    deltas: { ...effectiveDeltas.value },
    ...(drawnSeed.value === undefined ? {} : { seed: drawnSeed.value }),
  })
}

function handleChoiceKeydown(event: KeyboardEvent, index: number) {
  const choices = drawn.value?.choices
  if (!choices?.length)
    return
  let nextIndex = -1
  if (event.key === 'ArrowDown' || event.key === 'ArrowRight')
    nextIndex = (index + 1) % choices.length
  else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft')
    nextIndex = (index - 1 + choices.length) % choices.length
  if (nextIndex === -1)
    return
  event.preventDefault()
  selectedChoiceId.value = choices[nextIndex].id
  choiceButtons.value[nextIndex]?.focus()
}

watch(() => props.activity, reset, { immediate: true })
</script>

<template>
  <div class="interaction-activity encounter-activity" :lang="locale">
    <header class="interaction-activity__header">
      <div>
        <p class="interaction-activity__eyebrow">
          {{ t('encounter.eyebrow') }}
        </p>
        <h2 class="interaction-activity__title">
          {{ title }}
        </h2>
      </div>
      <span v-if="drawn" class="encounter-tone" :class="`is-${drawn.tone ?? 'neutral'}`">
        {{ t(`encounter.tones.${drawn.tone ?? 'neutral'}`) }}
      </span>
    </header>

    <p class="interaction-activity__description">
      {{ description }}
    </p>

    <div v-if="contextEntries.length > 0" class="encounter-context">
      <span v-for="item in contextEntries" :key="item.key" class="tabletop-pill">
        {{ item.key }}: {{ item.value }}
      </span>
    </div>

    <div v-if="prompt" class="encounter-prompt">
      {{ prompt }}
    </div>

    <article v-if="drawn" class="encounter-card" :class="`is-${drawn.tone ?? 'neutral'}`" aria-live="polite">
      <h3 data-testid="encounter-title" class="encounter-card__title">
        {{ drawn.title }}
      </h3>
      <p class="encounter-card__summary">
        {{ drawn.summary }}
      </p>

      <div v-if="drawn.choices?.length" class="encounter-choices" role="radiogroup" :aria-label="t('encounter.choices')">
        <button
          v-for="(choice, choiceIndex) in drawn.choices"
          :key="choice.id"
          ref="choiceButtons"
          type="button"
          role="radio"
          class="encounter-choice"
          :class="{ active: selectedChoice?.id === choice.id }"
          :aria-checked="selectedChoice?.id === choice.id"
          :tabindex="selectedChoice?.id === choice.id ? 0 : -1"
          @click="selectedChoiceId = choice.id"
          @keydown="handleChoiceKeydown($event, choiceIndex)"
        >
          {{ choice.label }}
        </button>
      </div>

      <div v-if="deltaEntries.length > 0" class="encounter-deltas">
        <span class="encounter-deltas__label">{{ t('encounter.effects') }}</span>
        <span
          v-for="[key, value] in deltaEntries"
          :key="key"
          class="encounter-delta"
          :class="value > 0 ? 'is-positive' : 'is-negative'"
        >
          {{ key }} {{ value > 0 ? `+${value}` : value }}
        </span>
      </div>
    </article>

    <div v-else class="encounter-placeholder">
      <span>{{ t('encounter.deckCount', { count: deck.length }) }}</span>
    </div>

    <div class="interaction-activity__actions">
      <button type="button" class="secondary" @click="emit('back')">
        {{ t('back') }}
      </button>
      <button
        v-if="!drawn"
        type="button"
        data-testid="encounter-draw-btn"
        @click="drawEncounter"
      >
        {{ t('encounter.draw') }}
      </button>
      <button
        v-else
        type="button"
        data-testid="encounter-confirm-btn"
        @click="resolveEncounter"
      >
        {{ t('encounter.confirm') }}
      </button>
    </div>
  </div>
</template>
