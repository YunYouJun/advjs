<script setup lang="ts">
import type { JsonValue, RuntimePendingActivity } from '@advjs/types'
import type { DiceComparisonMode, DiceOutcome, DiceRollResult } from './tabletop-logic'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { activityMessages } from './messages'
import { computeEffectiveModifier, createInitialSeed, evaluateDiceRoll, nextSeededRandom, parseDiceNotation } from './tabletop-logic'
import './style.css'

const props = defineProps<{
  activity: RuntimePendingActivity
}>()
const emit = defineEmits<{
  complete: [result: JsonValue]
  back: []
}>()

const { locale, t } = useI18n({ useScope: 'local', messages: activityMessages })

const d6Pips: Record<number, readonly [number, number][]> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 25], [72, 25], [28, 50], [72, 50], [28, 75], [72, 75]],
}

const rolling = ref(false)
const displayRolls = ref<number[]>([])
const finalResult = ref<DiceRollResult | null>(null)
let tumbleTimer: ReturnType<typeof setInterval> | undefined
let settleTimer: ReturnType<typeof setTimeout> | undefined

const parsed = computed(() => {
  const input = props.activity.input
  return parseDiceNotation(typeof input.notation === 'string' ? input.notation : '1d20')
})
const baseModifier = computed(() => {
  const raw = props.activity.input.modifier
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : parsed.value.modifier
})
const statBonus = computed(() => {
  const raw = props.activity.input.statBonus
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : 0
})
const totalModifier = computed(() => computeEffectiveModifier(baseModifier.value, statBonus.value))
const statLabel = computed(() => {
  const raw = props.activity.input.statLabel
  return typeof raw === 'string' && raw.trim() ? raw.trim() : ''
})
const dc = computed(() => {
  const raw = props.activity.input.dc
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.trunc(raw) : undefined
})
const mode = computed<DiceComparisonMode>(() => props.activity.input.mode === 'lte' ? 'lte' : 'gte')
const title = computed(() => {
  const raw = props.activity.input.title
  return typeof raw === 'string' && raw.trim() ? raw.trim() : t('dice.title')
})
const description = computed(() => {
  const raw = props.activity.input.description
  return typeof raw === 'string' && raw.trim() ? raw.trim() : t('dice.description')
})
const fixedSeed = computed(() => {
  const raw = props.activity.input.seed
  return typeof raw === 'number' && Number.isFinite(raw) ? (Math.trunc(raw) >>> 0) : undefined
})
const activeRolls = computed(() => {
  if (displayRolls.value.length > 0)
    return displayRolls.value
  return Array.from<number>({ length: parsed.value.count }).fill(parsed.value.sides)
})
const isD6 = computed(() => parsed.value.sides === 6)
const modifierText = computed(() => {
  if (totalModifier.value === 0)
    return ''
  return totalModifier.value > 0 ? `+${totalModifier.value}` : String(totalModifier.value)
})
const notationLabel = computed(() => `${parsed.value.count}d${parsed.value.sides}${modifierText.value}`)
const targetLabel = computed(() => {
  if (dc.value === undefined)
    return ''
  return mode.value === 'lte' ? `≤ ${dc.value}` : `≥ ${dc.value}`
})
const breakdownText = computed(() => {
  if (!finalResult.value)
    return ''
  const rollsPart = finalResult.value.rolls.length > 1
    ? `(${finalResult.value.rolls.join(' + ')})`
    : String(finalResult.value.rawTotal)
  if (finalResult.value.modifier === 0)
    return `${rollsPart} = ${finalResult.value.total}`
  const sign = finalResult.value.modifier > 0 ? '+' : '−'
  return `${rollsPart} ${sign} ${Math.abs(finalResult.value.modifier)} = ${finalResult.value.total}`
})

function outcomeLabel(outcome: DiceOutcome) {
  return t(`dice.outcomes.${outcome}`)
}

function clearTimers() {
  if (tumbleTimer !== undefined) {
    clearInterval(tumbleTimer)
    tumbleTimer = undefined
  }
  if (settleTimer !== undefined) {
    clearTimeout(settleTimer)
    settleTimer = undefined
  }
}

function reset() {
  clearTimers()
  rolling.value = false
  displayRolls.value = []
  finalResult.value = null
}

function prefersInstant() {
  if (props.activity.input.instant === true || props.activity.input.reducedMotion === true || fixedSeed.value !== undefined)
    return true
  if (typeof document !== 'undefined' && (document.documentElement.dataset.advMotion === 'reduced' || Boolean(document.querySelector('[data-adv-reduced-motion="true"]'))))
    return true
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function rollDice() {
  if (rolling.value || finalResult.value)
    return
  const seed = fixedSeed.value ?? createInitialSeed()
  const result = evaluateDiceRoll({
    count: parsed.value.count,
    sides: parsed.value.sides,
    modifier: totalModifier.value,
    dc: dc.value,
    mode: mode.value,
    seed,
  })

  if (prefersInstant()) {
    displayRolls.value = [...result.rolls]
    finalResult.value = result
    return
  }

  rolling.value = true
  let previewSeed = (seed ^ 0x9E3779B9) >>> 0
  tumbleTimer = setInterval(() => {
    const next: number[] = []
    for (let i = 0; i < parsed.value.count; i++) {
      const step = nextSeededRandom(previewSeed)
      previewSeed = step.seed
      next.push(1 + Math.floor(step.value * parsed.value.sides))
    }
    displayRolls.value = next
  }, 60)

  settleTimer = setTimeout(() => {
    clearTimers()
    rolling.value = false
    displayRolls.value = [...result.rolls]
    finalResult.value = result
  }, 480)
}

function confirm() {
  if (!finalResult.value)
    return
  const result = finalResult.value
  emit('complete', {
    notation: result.notation,
    count: result.count,
    sides: result.sides,
    modifier: result.modifier,
    ...(result.dc === undefined ? {} : { dc: result.dc }),
    mode: result.mode,
    rolls: [...result.rolls],
    rawTotal: result.rawTotal,
    total: result.total,
    passed: result.passed,
    outcome: result.outcome,
    ...(result.seed === undefined ? {} : { seed: result.seed }),
  })
}

watch(() => props.activity, reset, { immediate: true })
onBeforeUnmount(clearTimers)
</script>

<template>
  <div class="interaction-activity dice-activity" :lang="locale">
    <header class="interaction-activity__header">
      <div>
        <p class="interaction-activity__eyebrow">
          {{ t('dice.eyebrow') }}
        </p>
        <h2 class="interaction-activity__title">
          {{ title }}
        </h2>
      </div>
      <div class="dice-activity__meta">
        <span class="tabletop-pill">{{ notationLabel }}</span>
        <span v-if="targetLabel" class="tabletop-pill tabletop-pill--accent">
          {{ t('dice.target') }} {{ targetLabel }}
        </span>
      </div>
    </header>

    <p class="interaction-activity__description">
      {{ description }}
    </p>

    <div v-if="statBonus !== 0 || baseModifier !== 0" class="dice-activity__modifiers">
      <span v-if="baseModifier !== 0" class="tabletop-pill">
        {{ t('dice.baseModifier') }} {{ baseModifier > 0 ? `+${baseModifier}` : baseModifier }}
      </span>
      <span v-if="statBonus !== 0" class="tabletop-pill">
        {{ statLabel || t('dice.statBonus') }} {{ statBonus > 0 ? `+${statBonus}` : statBonus }}
      </span>
    </div>

    <div class="dice-tray" :class="{ 'is-rolling': rolling, 'is-settled': Boolean(finalResult) }">
      <div
        v-for="(value, index) in activeRolls"
        :key="`die-${index}`"
        class="die-face"
        :class="{
          'is-d6': isD6,
          'is-placeholder': !finalResult && !rolling,
          'is-critical': finalResult?.outcome === 'critical-success' || finalResult?.outcome === 'critical-failure',
        }"
        aria-hidden="true"
      >
        <svg v-if="isD6" viewBox="0 0 100 100" class="die-svg">
          <rect x="6" y="6" width="88" height="88" rx="18" class="die-svg__body" />
          <circle
            v-for="(pip, pipIndex) in (d6Pips[value] ?? d6Pips[6])"
            :key="pipIndex"
            :cx="pip[0]"
            :cy="pip[1]"
            r="8"
            class="die-svg__pip"
          />
        </svg>
        <svg v-else viewBox="0 0 100 100" class="die-svg">
          <polygon points="50,6 91,29 91,71 50,94 9,71 9,29" class="die-svg__body" />
          <polygon points="50,18 79,35 79,65 50,82 21,65 21,35" class="die-svg__facet" />
          <text x="50" y="59" text-anchor="middle" class="die-svg__num">
            {{ (!finalResult && !rolling) ? '?' : value }}
          </text>
        </svg>
      </div>
    </div>

    <div class="dice-summary" aria-live="polite">
      <template v-if="finalResult">
        <div class="dice-summary__score">
          <span class="dice-summary__label">{{ t('dice.total') }}</span>
          <strong data-testid="dice-total" class="dice-summary__total">{{ finalResult.total }}</strong>
          <span class="dice-summary__breakdown">{{ breakdownText }}</span>
        </div>
        <span class="dice-outcome" :class="`is-${finalResult.outcome}`">
          {{ outcomeLabel(finalResult.outcome) }}
        </span>
      </template>
      <span v-else class="dice-summary__prompt">
        {{ rolling ? t('dice.rolling') : t('dice.ready') }}
      </span>
    </div>

    <div class="interaction-activity__actions">
      <button type="button" class="secondary" @click="emit('back')">
        {{ t('back') }}
      </button>
      <button
        v-if="!finalResult"
        type="button"
        data-testid="dice-roll-btn"
        :disabled="rolling"
        @click="rollDice"
      >
        {{ rolling ? t('dice.rolling') : t('dice.roll') }}
      </button>
      <button
        v-else
        type="button"
        data-testid="dice-confirm-btn"
        @click="confirm"
      >
        {{ t('dice.confirm') }}
      </button>
    </div>
  </div>
</template>
