<script setup lang="ts">
import type { JsonValue, RuntimePendingActivity } from '@advjs/types'
import { computed, defineAsyncComponent, ref, watch } from 'vue'

const props = defineProps<{
  activity: RuntimePendingActivity
}>()

const emit = defineEmits<{
  complete: [result: JsonValue]
  back: []
}>()

const ExamGag3DStage = defineAsyncComponent(() => import('./ExamGag3DStage.vue'))

type MilkTeaKey = 'math-water' | 'cloud-pearl' | 'rebel-ice'

const answer = ref<MilkTeaKey | ''>('')
const dodgeCount = ref(0)
const dodgeOffset = ref(0)
const feedback = ref('')
const finished = ref(false)
let finishTimer: ReturnType<typeof setTimeout> | undefined

const playCount = computed(() => {
  const value = props.activity.input.playCount
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
})

const realMilkTea = computed(() => {
  const value = props.activity.input.milkTeaOrder
  return typeof value === 'string' ? value : ''
})

const choices: Array<{ key: MilkTeaKey, label: string }> = [
  { key: 'math-water', label: '常温白开水（集合论推导翻车）' },
  { key: 'cloud-pearl', label: '多加珍珠、甜一点（帮小云翻译）' },
  { key: 'rebel-ice', label: '冰美式（拍桌拒做菜单题）' },
]

const dodgeMessages = [
  '想交白卷？监考老师盯着你呢，没门！',
  '按钮都逃跑了，你还不乖乖回忆奶茶？',
  '……行吧，算你反骨值 +2，现在可以点“交白卷”了。',
]

watch(() => props.activity.id, () => {
  answer.value = ''
  dodgeCount.value = 0
  dodgeOffset.value = 0
  feedback.value = ''
  finished.value = false
  if (finishTimer) {
    clearTimeout(finishTimer)
    finishTimer = undefined
  }
})

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

function handleDodgeHover() {
  if (finished.value || dodgeCount.value >= 3 || prefersReducedMotion())
    return
  dodgeCount.value += 1
  dodgeOffset.value = dodgeCount.value === 3 ? 0 : (dodgeCount.value % 2 === 1 ? 64 : -64)
  feedback.value = dodgeMessages[dodgeCount.value - 1]
}

function handleBlankSubmit() {
  if (finished.value)
    return
  if (dodgeCount.value < 3) {
    dodgeCount.value += 1
    dodgeOffset.value = prefersReducedMotion() || dodgeCount.value === 3 ? 0 : (dodgeCount.value % 2 === 1 ? 64 : -64)
    feedback.value = dodgeMessages[dodgeCount.value - 1]
    return
  }
  finished.value = true
  feedback.value = '已记录拒检交白卷：监考系统气得冒烟！'
  finishTimer = setTimeout(() => {
    emit('complete', { passed: false, dodgeCount: dodgeCount.value })
  }, prefersReducedMotion() ? 160 : 480)
}

function submitCheck() {
  if (finished.value || !answer.value)
    return
  finished.value = true
  const passed = realMilkTea.value ? answer.value === realMilkTea.value : true
  feedback.value = passed
    ? '✓ 核验通过！你果然过目不忘。'
    : '× 记忆误差！刚喝完就忘了，还想考清北？'
  finishTimer = setTimeout(() => {
    emit('complete', { passed, dodgeCount: dodgeCount.value })
  }, prefersReducedMotion() ? 180 : 560)
}
</script>

<template>
  <section class="anti-cheat" aria-labelledby="anti-cheat-title">
    <div class="monitor-card">
      <div v-if="playCount >= 1" class="cheat-banner" role="alert">
        二周目预警：检测到考生携带上个周目记忆小抄（第 {{ playCount + 1 }} 次参考），已自动切换为【江苏卷 · 防剧透抽查】！
      </div>

      <header class="monitor-head">
        <span class="monitor-tag">ADV.JS 引擎下场监考</span>
        <h2 id="anti-cheat-title">
          终审防作弊抽查
        </h2>
        <Suspense>
          <ExamGag3DStage :dodge-count="dodgeCount" :is-second-run="playCount >= 1" />
          <template #fallback>
            <div class="gag-3d-loading" aria-hidden="true">
              正在加载 3D 鬼畜印章…
            </div>
          </template>
        </Suspense>
        <p class="monitor-prompt">
          请诚实回忆：在第一考场奶茶店，你最后拿到的是哪一杯？
        </p>
      </header>

      <div class="check-options" role="radiogroup" aria-label="奶茶回忆抽查">
        <button
          v-for="choice in choices"
          :key="choice.key"
          type="button"
          role="radio"
          class="check-option"
          :class="{ 'is-selected': answer === choice.key }"
          :aria-checked="answer === choice.key"
          :disabled="finished"
          @click="answer = choice.key"
        >
          {{ choice.label }}
        </button>
      </div>

      <p v-if="feedback" class="monitor-feedback" role="status" aria-live="polite">
        {{ feedback }}
      </p>

      <footer class="monitor-foot">
        <button type="button" class="btn-back" :disabled="finished" @click="emit('back')">
          返回
        </button>
        <button
          type="button"
          class="btn-dodge"
          :style="{ transform: `translateX(${dodgeOffset}px)` }"
          :disabled="finished"
          @mouseenter="handleDodgeHover"
          @click="handleBlankSubmit"
        >
          {{ dodgeCount >= 3 ? '行，交白卷！' : '拒检并交白卷' }}
        </button>
        <button
          type="button"
          class="btn-confirm"
          :disabled="finished || !answer"
          @click="submitCheck"
        >
          提交核验
        </button>
      </footer>
    </div>
  </section>
</template>

<style scoped>
.anti-cheat {
  position: absolute;
  inset: 0;
  z-index: 120;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: clamp(0.75rem, 3vw, 2rem);
  overflow: auto;
  background: rgb(15 23 42 / 78%);
  backdrop-filter: blur(4px);
}

.monitor-card {
  width: min(100%, 40rem);
  max-height: 100%;
  overflow: auto;
  box-sizing: border-box;
  padding: clamp(1rem, 3vw, 1.75rem);
  border: 2px solid #b91c1c;
  border-radius: var(--adv-control-radius, 4px);
  background: #fdfbf4;
  color: #1e2430;
  box-shadow: 0 20px 44px rgb(0 0 0 / 38%);
  font-family: var(--adv-font-serif, 'Songti SC', serif);
}

.cheat-banner {
  margin-bottom: 0.9rem;
  padding: 0.55rem 0.75rem;
  border: 1.5px solid #b91c1c;
  border-radius: 4px;
  background: #fee2e2;
  color: #991b1b;
  font-size: 0.88rem;
  font-weight: 700;
  line-height: 1.45;
}

.monitor-tag {
  display: inline-block;
  padding: 0.15rem 0.5rem;
  background: #1e2430;
  color: #faf6ec;
  font-family: monospace;
  font-size: 0.78rem;
  font-weight: 700;
}

.monitor-head h2 {
  margin: 0.5rem 0 0.4rem;
  font-size: clamp(1.2rem, 2.5vw, 1.5rem);
}

.gag-3d-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 152px;
  margin-bottom: 0.85rem;
  border: 1.5px dashed #cbd5e1;
  border-radius: 4px;
  background: #faf6ec;
  color: #64748b;
  font-size: 0.85rem;
}

.monitor-prompt {
  margin: 0 0 0.9rem;
  color: #475569;
  font-size: 0.98rem;
  line-height: 1.55;
}

.check-options {
  display: grid;
  gap: 0.55rem;
}

.check-option {
  min-height: 46px;
  padding: 0.65rem 0.85rem;
  border: 1.5px solid #1e2430;
  border-radius: 4px;
  background: #fffdf7;
  color: #1e2430;
  font: inherit;
  font-size: 0.95rem;
  text-align: left;
  cursor: pointer;
}

.check-option:hover:not(:disabled) {
  background: #fee2e2;
  border-color: #b91c1c;
}

.check-option.is-selected {
  background: #fef2f2;
  border-color: #b91c1c;
  box-shadow: inset 4px 0 0 #b91c1c;
  font-weight: 700;
}

.check-option:focus-visible {
  outline: 2.5px solid #1d4ed8;
  outline-offset: 2px;
}

.monitor-feedback {
  margin: 0.85rem 0 0;
  padding: 0.55rem 0.75rem;
  border-left: 4px solid #b91c1c;
  background: #f1e9d8;
  color: #1e2430;
  font-size: 0.92rem;
  font-weight: 600;
}

.monitor-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.6rem;
  margin-top: 1.15rem;
}

.btn-back,
.btn-dodge,
.btn-confirm {
  min-height: 44px;
  padding: 0.5rem 1rem;
  border-radius: 4px;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.btn-back {
  border: 1.5px solid #64748b;
  background: transparent;
  color: #1e2430;
}

.btn-dodge {
  border: 1.5px dashed #b91c1c;
  background: #fffdf7;
  color: #b91c1c;
  transition: transform 140ms ease;
}

.btn-confirm {
  border: 1.5px solid #b91c1c;
  background: #b91c1c;
  color: #ffffff;
}

.btn-confirm:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.btn-back:focus-visible,
.btn-dodge:focus-visible,
.btn-confirm:focus-visible {
  outline: 2.5px solid #1d4ed8;
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .btn-dodge {
    transition: none;
  }
}
</style>
