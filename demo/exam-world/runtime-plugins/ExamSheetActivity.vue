<script setup lang="ts">
import type { JsonValue, RuntimePendingActivity } from '@advjs/types'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

type SolutionKey = 'lagrange' | 'simple' | 'blank' | 'obvious'

const props = defineProps<{
  activity: RuntimePendingActivity
}>()
const emit = defineEmits<{
  complete: [result: JsonValue]
  back: []
}>()

const selected = ref<SolutionKey>('simple')
const wroteJie = ref(false)
const stampVisible = ref(false)
const stampText = ref('')
const stampTone = ref<'bad' | 'good'>('good')
const submitting = ref(false)
const remainingSeconds = ref(15)
let submitTimer: ReturnType<typeof setTimeout> | undefined
let countdownTimer: ReturnType<typeof setInterval> | undefined

const options: Array<{
  key: SolutionKey
  code: string
  label: string
  detail: string
}> = [
  {
    key: 'lagrange',
    code: 'A',
    label: '拉格朗日乘数法 + 洛必达法则',
    detail: '3 行炫技，150 分卷王专用，但小云大概率直接睡着。',
  },
  {
    key: 'simple',
    code: 'B',
    label: '慢慢画云朵分糖果（多写 4 步）',
    detail: '放弃炫技步骤，保证戴着云朵发卡的她一眼就能看懂。',
  },
  {
    key: 'blank',
    code: 'C',
    label: '把压轴题折成一只纸飞机',
    detail: '物理意义上的交白卷，反骨值 UP，顺便省一支 2B 铅笔。',
  },
  {
    key: 'obvious',
    code: 'D',
    label: '直接写「由题意显然可得」跳过步骤',
    detail: '做题王终极神词，省纸省墨，但 99% 会让阅卷老师当场红温。',
  },
]

const title = computed(() => {
  const raw = props.activity.input.title
  return typeof raw === 'string' && raw.trim() ? raw : '压轴大题：草稿纸答题卡（12 分）'
})

const isUrgent = computed(() => remainingSeconds.value > 0 && remainingSeconds.value <= 5)
const isTimedOut = computed(() => remainingSeconds.value <= 0)

function stopCountdown() {
  if (countdownTimer) {
    clearInterval(countdownTimer)
    countdownTimer = undefined
  }
}

function startCountdown() {
  stopCountdown()
  remainingSeconds.value = 15
  countdownTimer = setInterval(() => {
    if (remainingSeconds.value <= 1) {
      remainingSeconds.value = 0
      stopCountdown()
      return
    }
    remainingSeconds.value -= 1
  }, 1000)
}

watch(() => props.activity.id, () => {
  selected.value = 'simple'
  wroteJie.value = false
  stampVisible.value = false
  stampText.value = ''
  submitting.value = false
  if (submitTimer) {
    clearTimeout(submitTimer)
    submitTimer = undefined
  }
  startCountdown()
})

onMounted(startCountdown)

onBeforeUnmount(() => {
  stopCountdown()
  if (submitTimer)
    clearTimeout(submitTimer)
})

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

function submitSheet() {
  if (submitting.value)
    return
  submitting.value = true
  stopCountdown()
  const forgotJie = !wroteJie.value
  const payload: JsonValue = {
    solutionStyle: selected.value,
    forgotJie,
  }

  if (forgotJie) {
    stampTone.value = 'bad'
    stampText.value = '× 未写「解：」扣 12 分！'
  }
  else if (selected.value === 'obvious') {
    stampTone.value = 'bad'
    stampText.value = '× 「显然」？展开写三页！'
  }
  else if (selected.value === 'simple') {
    stampTone.value = 'good'
    stampText.value = '✓ 已书写「解：」· 解法变简单了'
  }
  else {
    stampTone.value = 'good'
    stampText.value = '✓ 答题卡已收卷'
  }
  stampVisible.value = true

  const delay = prefersReducedMotion() ? 180 : 620
  submitTimer = setTimeout(() => {
    emit('complete', payload)
  }, delay)
}
</script>

<template>
  <section class="exam-activity" aria-labelledby="exam-sheet-title">
    <div class="exam-sheet">
      <header class="exam-sheet__head">
        <div class="exam-sheet__meta-row">
          <span class="exam-sheet__badge">机读答题卡 · 第 22 题</span>
          <span
            class="exam-timer"
            :class="{ 'is-urgent': isUrgent, 'is-timeout': isTimedOut }"
            aria-live="off"
          >
            {{ isTimedOut ? '已超时 0s' : `距交卷 ${remainingSeconds}s` }}
          </span>
        </div>
        <h2 id="exam-sheet-title">
          {{ title }}
        </h2>
        <p v-if="isTimedOut" class="timeout-banner" role="status">
          已超时！监考老师正死死盯着你开头写没写「解：」……
        </p>
        <p class="exam-sheet__prompt">
          已知小云盯着窗外的云朵发呆了 3 分钟，没有带草稿纸。请涂选你打算写在黑板上的<strong>最终解法</strong>：
        </p>
      </header>

      <div class="exam-options" role="radiogroup" aria-label="压轴题解法选项">
        <button
          v-for="item in options"
          :key="item.key"
          type="button"
          role="radio"
          class="exam-choice"
          :class="{ 'is-selected': selected === item.key }"
          :aria-checked="selected === item.key"
          :disabled="submitting"
          @click="selected = item.key"
        >
          <span class="exam-choice__bubble" aria-hidden="true">{{ item.code }}</span>
          <span class="exam-choice__body">
            <strong>{{ item.label }}</strong>
            <small>{{ item.detail }}</small>
          </span>
        </button>
      </div>

      <label class="jie-checkbox" :class="{ 'is-checked': wroteJie }">
        <input v-model="wroteJie" type="checkbox" :disabled="submitting">
        <span>
          在答题区开头规范书写「<strong>解：</strong>」二字
          <em class="jie-hint">（注：不写「解：」按全国卷规范倒扣 12 分）</em>
        </span>
      </label>

      <div v-if="stampVisible" class="exam-stamp-overlay" :class="`is-${stampTone}`" role="status" aria-live="polite">
        <span class="exam-stamp-box">{{ stampText }}</span>
      </div>

      <p class="exam-notice-line">
        考场须知：新高考多选漏选得 2 分、错选 0 分；草稿纸不够请举手，严禁在桌面写拉格朗日。
      </p>

      <footer class="exam-sheet__foot">
        <button type="button" class="btn-secondary" :disabled="submitting" @click="emit('back')">
          返回上一步
        </button>
        <button type="button" class="btn-primary" :disabled="submitting" @click="submitSheet">
          {{ submitting ? '正在阅卷…' : '提交答题卡' }}
        </button>
      </footer>
    </div>
  </section>
</template>

<style scoped>
.exam-activity {
  position: absolute;
  inset: 0;
  z-index: 120;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: clamp(0.75rem, 3vw, 2rem);
  overflow: auto;
  background: rgb(30 36 48 / 62%);
  backdrop-filter: blur(4px);
}

.exam-sheet {
  position: relative;
  width: min(100%, 42rem);
  max-height: 100%;
  overflow: auto;
  box-sizing: border-box;
  padding: clamp(1rem, 3vw, 1.8rem);
  border: 2px solid var(--adv-theme-ink, #1e2430);
  border-radius: var(--adv-control-radius, 4px);
  background:
    repeating-linear-gradient(to right, transparent 0 23px, rgb(229 220 197 / 45%) 23px 24px),
    repeating-linear-gradient(to bottom, transparent 0 23px, rgb(229 220 197 / 45%) 23px 24px),
    var(--adv-theme-paper, #faf6ec);
  color: var(--adv-theme-ink, #1e2430);
  box-shadow: 0 18px 40px rgb(15 23 42 / 28%);
  font-family: var(--adv-font-serif, 'Songti SC', serif);
}

.exam-sheet__meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.exam-timer {
  display: inline-block;
  padding: 0.15rem 0.6rem;
  border: 1.5px solid #1e2430;
  border-radius: 4px;
  background: #fffdf7;
  color: #1e2430;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.85rem;
  font-weight: 800;
}

.exam-timer.is-urgent,
.exam-timer.is-timeout {
  border-color: #b91c1c;
  background: #fee2e2;
  color: #b91c1c;
}

.timeout-banner {
  margin: 0.45rem 0 0;
  padding: 0.4rem 0.65rem;
  border-left: 4px solid #b91c1c;
  background: #fef2f2;
  color: #991b1b;
  font-size: 0.88rem;
  font-weight: 700;
}

.exam-sheet__badge {
  display: inline-block;
  padding: 0.15rem 0.55rem;
  border: 1.5px solid var(--adv-theme-red, #b91c1c);
  color: var(--adv-theme-red, #b91c1c);
  font-size: 0.85rem;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.exam-sheet__head h2 {
  margin: 0.55rem 0 0.45rem;
  font-size: clamp(1.2rem, 2.5vw, 1.55rem);
  line-height: 1.3;
}

.exam-sheet__prompt {
  margin: 0 0 1rem;
  font-size: clamp(0.95rem, 1.8vw, 1.05rem);
  line-height: 1.6;
  color: var(--adv-c-text-2, #475569);
}

.exam-options {
  display: grid;
  gap: 0.65rem;
}

.exam-choice {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  width: 100%;
  min-height: 52px;
  padding: 0.75rem 0.9rem;
  border: 1.5px solid var(--adv-theme-ink, #1e2430);
  border-radius: var(--adv-control-radius, 4px);
  background: #fffdf7;
  color: var(--adv-theme-ink, #1e2430);
  text-align: left;
  font: inherit;
  cursor: pointer;
  transition:
    background-color 120ms ease,
    border-color 120ms ease;
}

.exam-choice:hover:not(:disabled) {
  background: #fee2e2;
  border-color: var(--adv-theme-red, #b91c1c);
}

.exam-choice.is-selected {
  background: #fef2f2;
  border-color: var(--adv-theme-red, #b91c1c);
  box-shadow: inset 4px 0 0 var(--adv-theme-red, #b91c1c);
}

.exam-choice:focus-visible {
  outline: 2.5px solid var(--adv-theme-blue, #1d4ed8);
  outline-offset: 2px;
}

.exam-choice__bubble {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 2rem;
  height: 1.5rem;
  margin-top: 0.1rem;
  border: 1.5px solid currentColor;
  border-radius: 3px;
  font-family: monospace;
  font-weight: 700;
  font-size: 0.9rem;
}

.exam-choice.is-selected .exam-choice__bubble {
  background: var(--adv-theme-ink, #1e2430);
  border-color: var(--adv-theme-ink, #1e2430);
  color: #fffdf7;
}

.exam-choice__body {
  display: grid;
  gap: 0.2rem;
}

.exam-choice__body strong {
  font-size: 1rem;
  line-height: 1.35;
}

.exam-choice__body small {
  font-size: 0.86rem;
  line-height: 1.45;
  color: var(--adv-c-text-2, #475569);
}

.jie-checkbox {
  display: flex;
  align-items: flex-start;
  gap: 0.6rem;
  min-height: 44px;
  margin-top: 0.95rem;
  padding: 0.65rem 0.75rem;
  border: 1px dashed #94a3b8;
  border-radius: var(--adv-control-radius, 4px);
  background: rgb(255 253 247 / 80%);
  font-size: 0.92rem;
  line-height: 1.45;
  cursor: pointer;
}

.jie-checkbox.is-checked {
  border-color: var(--adv-theme-blue, #1d4ed8);
  border-style: solid;
}

.jie-checkbox input {
  width: 1.15rem;
  height: 1.15rem;
  margin-top: 0.15rem;
  flex-shrink: 0;
  accent-color: var(--adv-theme-red, #b91c1c);
}

.jie-hint {
  display: block;
  margin-top: 0.15rem;
  font-style: normal;
  font-size: 0.76rem;
  color: #64748b;
}

.exam-stamp-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgb(250 246 236 / 74%);
  pointer-events: none;
}

.exam-stamp-box {
  padding: 0.65rem 1.25rem;
  border: 4px solid currentColor;
  border-radius: 6px;
  background: #fffdf7;
  font-size: clamp(1.1rem, 3vw, 1.65rem);
  font-weight: 800;
  transform: rotate(-8deg);
  box-shadow: 0 8px 24px rgb(15 23 42 / 22%);
}

.exam-stamp-overlay.is-bad {
  color: var(--adv-theme-red, #b91c1c);
  animation: stamp-shake 360ms ease;
}

.exam-stamp-overlay.is-good {
  color: var(--adv-theme-blue, #1d4ed8);
}

@keyframes stamp-shake {
  0%,
  100% {
    transform: translateX(0);
  }
  20% {
    transform: translateX(-8px);
  }
  45% {
    transform: translateX(8px);
  }
  70% {
    transform: translateX(-5px);
  }
}

.exam-notice-line {
  margin: 0.7rem 0 0;
  color: #64748b;
  font-size: 0.8rem;
  line-height: 1.45;
}

.exam-sheet__foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.65rem;
  margin-top: 1.15rem;
}

.btn-primary,
.btn-secondary {
  min-height: 44px;
  padding: 0.55rem 1.2rem;
  border-radius: var(--adv-control-radius, 4px);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.btn-primary {
  border: 1.5px solid var(--adv-theme-red, #b91c1c);
  background: var(--adv-theme-red, #b91c1c);
  color: #ffffff;
}

.btn-primary:hover:not(:disabled) {
  background: #991b1b;
}

.btn-secondary {
  border: 1.5px solid var(--adv-theme-ink, #1e2430);
  background: #fffdf7;
  color: var(--adv-theme-ink, #1e2430);
}

.btn-primary:focus-visible,
.btn-secondary:focus-visible {
  outline: 2.5px solid var(--adv-theme-blue, #1d4ed8);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .exam-choice {
    transition: none;
  }

  .exam-stamp-overlay.is-bad {
    animation: none;
  }
}
</style>
