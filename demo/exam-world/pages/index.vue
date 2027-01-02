<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const progress = ref(0)
const statusText = ref('正在核对准考证编号…')
let navigated = false
let tickTimer: ReturnType<typeof setInterval> | undefined
let doneTimer: ReturnType<typeof setTimeout> | undefined

const steps = [
  '正在核对准考证编号…',
  '正在印刷 2027 年甲卷答题卡…',
  '正在校准红笔「解：」检测仪…',
  '启封完成，请准备作答。',
]

function enterStart() {
  if (navigated)
    return
  navigated = true
  if (tickTimer) {
    clearInterval(tickTimer)
    tickTimer = undefined
  }
  if (doneTimer) {
    clearTimeout(doneTimer)
    doneTimer = undefined
  }
  router.replace('/start')
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    enterStart()
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
  const reduced = typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  if (reduced) {
    progress.value = 100
    statusText.value = steps[3]
    doneTimer = setTimeout(enterStart, 80)
    return
  }

  let step = 0
  tickTimer = setInterval(() => {
    step += 1
    progress.value = Math.min(100, step * 25)
    statusText.value = steps[Math.min(steps.length - 1, step)]
    if (progress.value >= 100 && tickTimer) {
      clearInterval(tickTimer)
      tickTimer = undefined
      doneTimer = setTimeout(enterStart, 180)
    }
  }, 190)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
  if (tickTimer)
    clearInterval(tickTimer)
  if (doneTimer)
    clearTimeout(doneTimer)
})
</script>

<template>
  <main class="exam-loading" role="status" aria-live="polite" @click="enterStart">
    <div class="loading-rail" aria-hidden="true">
      <span>绝密 ★ 正在拆封</span>
    </div>

    <section class="loading-card">
      <div class="brand-badge">
        <AdvBrandLogo class="brand-logo" />
        <span class="brand-wordmark">ADV.JS</span>
      </div>

      <p class="loading-kicker">
        2027 年全国统一生活能力摸底测试（甲卷）
      </p>
      <h1 class="loading-title">
        如果全世界都是做题王
      </h1>

      <div class="loading-bar-track" aria-hidden="true">
        <div class="loading-bar-fill" :style="{ width: `${progress}%` }" />
      </div>

      <p class="loading-status">
        {{ statusText }}
      </p>
      <p class="loading-skip">
        点击任意位置或按 Enter 跳过
      </p>
    </section>
  </main>
</template>

<route lang="yaml">
meta:
  layout: logo
</route>

<style scoped>
.exam-loading {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  padding: 1.5rem;
  background:
    repeating-linear-gradient(to right, transparent 0 35px, rgb(229 220 197 / 65%) 35px 36px),
    repeating-linear-gradient(to bottom, transparent 0 35px, rgb(229 220 197 / 65%) 35px 36px), #faf6ec;
  color: #1e2430;
  font-family: 'Songti SC', 'STSong', 'Noto Serif CJK SC', serif;
  cursor: pointer;
}

.loading-rail {
  position: fixed;
  inset: 0 auto 0 clamp(0.75rem, 4vw, 3rem);
  display: flex;
  align-items: center;
  justify-content: center;
  border-right: 2px dashed rgb(185 28 28 / 52%);
  padding-right: 0.6rem;
  color: #b91c1c;
  font-size: 0.85rem;
  font-weight: 700;
  letter-spacing: 0.24em;
  writing-mode: vertical-rl;
  pointer-events: none;
}

.loading-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: min(100%, 34rem);
  padding: clamp(1.75rem, 5vw, 2.75rem) clamp(1.25rem, 4vw, 2.5rem);
  border: 2.5px solid #1e2430;
  border-radius: 6px;
  background: #fffdf7;
  box-shadow: 0 20px 44px rgb(30 36 48 / 16%);
  text-align: center;
}

.brand-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.7rem;
  padding: 0.55rem 1.15rem;
  border-radius: 999px;
  background: radial-gradient(circle at 20% 20%, #232c4e, #111526);
  box-shadow: 0 8px 20px rgb(17 21 38 / 24%);
}

.brand-logo {
  width: 2.6rem;
  height: 2.6rem;
  flex-shrink: 0;
}

.brand-wordmark {
  color: #f8fafc;
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-size: 1.35rem;
  font-weight: 800;
  letter-spacing: 0.08em;
}

.loading-kicker {
  margin: 1.25rem 0 0.25rem;
  color: #b91c1c;
  font-size: 0.88rem;
  font-weight: 700;
  letter-spacing: 0.05em;
}

.loading-title {
  margin: 0;
  font-size: clamp(1.5rem, 4vw, 2rem);
  font-weight: 800;
  color: #1e2430;
}

.loading-bar-track {
  width: 100%;
  height: 12px;
  margin-top: 1.4rem;
  border: 2px solid #1e2430;
  border-radius: 4px;
  background: #f1e9d8;
  overflow: hidden;
}

.loading-bar-fill {
  height: 100%;
  background: linear-gradient(90deg, #2595e9, #b91c1c);
  transition: width 180ms ease-out;
}

.loading-status {
  margin: 0.85rem 0 0;
  color: #1e2430;
  font-size: 0.96rem;
  font-weight: 600;
}

.loading-skip {
  margin: 0.4rem 0 0;
  color: #64748b;
  font-size: 0.82rem;
}

@media (max-width: 640px) {
  .loading-rail {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .loading-bar-fill {
    transition: none;
  }
}
</style>
