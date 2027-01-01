<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useHomeCopy, useTimer } from '../../composables/home'

const props = defineProps<{ inView: boolean }>()
const t = useHomeCopy()
const key = 'advjs:home-demo-guide-dismissed'
const dismissed = ref(false)
const touched = ref(false)
const started = ref(false)
const completed = ref([false, false, false])
const timer = useTimer()

onMounted(() => {
  try {
    dismissed.value = sessionStorage.getItem(key) === '1'
  }
  catch {}
})

watch(() => props.inView, (visible) => {
  if (visible)
    started.value = true
})

function dismiss() {
  dismissed.value = true
  try {
    sessionStorage.setItem(key, '1')
  }
  catch {}
}

function mark(index: 0 | 1 | 2) {
  if (dismissed.value || completed.value[index])
    return
  completed.value[index] = true
  if (completed.value.every(Boolean))
    timer.start(dismiss, 1200)
}

defineExpose({ mark, touch: () => touched.value = true })
</script>

<template>
  <Transition name="guide">
    <div v-if="!dismissed" class="guide" :class="{ pulse: started && !touched }">
      <ol aria-live="polite">
        <li v-for="(label, i) in t.demoGuide.steps" :key="label" :class="{ done: completed[i] }">
          {{ completed[i] ? '✓' : i + 1 }}
          <span class="full">{{ label }}</span>
          <span class="short" aria-hidden="true">{{ t.demoGuide.short[i] }}</span>
        </li>
      </ol>
      <button type="button" :aria-label="t.demoGuide.close" @click="dismiss">
        <span>{{ t.demoGuide.close }}</span> ×
      </button>
    </div>
  </Transition>
</template>

<style scoped>
.guide,
ol {
  display: flex;
  align-items: center;
  gap: 12px;
  white-space: nowrap;
}
.guide {
  height: 40px;
  border-block: 1px solid var(--vp-c-divider);
  margin-bottom: 12px;
  color: var(--vp-c-text-2);
  font: 13px var(--h-system);
}
ol {
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-x: auto;
  gap: clamp(12px, 3vw, 40px);
}
.done,
button:hover {
  color: var(--vp-c-text-1);
}
button {
  margin-left: auto;
  min-width: 32px;
  height: 36px;
}
.short {
  display: none;
}
@media (max-width: 780px) {
  .full {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .short {
    display: inline;
  }
  ol {
    gap: 9px;
  }
  .guide {
    gap: 4px;
  }
  button span {
    display: none;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .guide-leave-active {
    transition: opacity 240ms var(--h-ease);
  }
  .guide-leave-to {
    opacity: 0;
  }
  .pulse:deep(+ .demo #script-panel-stage)::before {
    content: '';
    position: absolute;
    pointer-events: none;
    z-index: 3;
    left: 50%;
    top: 75%;
    width: 40px;
    height: 40px;
    border: 1px solid var(--h-mist);
    border-radius: 50%;
    animation: ring 1200ms var(--h-ease) both;
  }
}
@keyframes ring {
  from {
    transform: translate(-50%, -50%) scale(0.5);
  }
  to {
    transform: translate(-50%, -50%) scale(1.8);
    opacity: 0;
  }
}
</style>
