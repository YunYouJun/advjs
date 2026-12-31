<script setup lang="ts">
import { computed } from 'vue'
import { useAiMode } from '../../../composables/ai-mode'
import { usePlayer } from '../../../composables/player'
import AiFreeInput from './AiFreeInput.vue'
import { aiCopy } from './copy'

const ai = useAiMode()!
const t = aiCopy[ai.locale]
const { chapterId, choices } = usePlayer()

const run = computed(() => ai.run.value)
const status = computed(() => run.value?.status.value)
const writing = computed(() => run.value?.writing.value)
const canFreeInput = computed(() => status.value === 'playing' && choices.value.length > 0 && chapterId.value === run.value?.openChapter.value)
const canRewrite = computed(() => status.value === 'playing' && (run.value?.segments.value.length ?? 0) > 0)
const fallbackHere = computed(() => run.value?.segments.value.find(seg => seg.chapterId === chapterId.value)?.fallback)
const tokens = computed(() => {
  const usage = run.value?.usage.value
  return usage && { total: usage.promptTokens + usage.completionTokens, estimated: usage.estimated }
})

function openSettings() {
  ai.settingsOpen.value = true
}
</script>

<template>
  <div class="continuation-layer">
    <div class="toolbar">
      <button v-if="canRewrite" type="button" class="chip" @click="run?.rewriteCurrent()">
        {{ t.rewrite }}
      </button>
      <button type="button" class="chip" @click="run?.exportProjectZip()">
        {{ t.exportZip }}
      </button>
      <button type="button" class="chip" @click="ai.leave()">
        {{ t.continuation.exit }}
      </button>
    </div>

    <div v-if="writing || status === 'starting' || status === 'error' || fallbackHere || run?.quotaPrompt.value" class="status-slot" aria-live="polite">
      <div v-if="run?.quotaPrompt.value" class="pill" role="alert">
        <span>{{ t.quota.prompt(run.segments.value.length, tokens?.total ?? 0) }}</span>
        <button type="button" class="chip" @click="run?.acknowledgeQuota()">
          {{ t.quota.continue }}
        </button>
        <button type="button" class="chip" @click="run?.finish()">
          {{ t.quota.stop }}
        </button>
      </div>
      <div v-else-if="writing" class="pill">
        <span>{{ writing.attempt > 1 ? t.continuation.repairing : t.continuation.writing }}</span>
        <b v-if="writing.title">· {{ writing.title }}</b>
      </div>
      <div v-else-if="status === 'starting'" class="pill">
        {{ t.continuation.starting }}
      </div>
      <div v-else-if="status === 'error'" class="pill is-error" role="alert">
        <span>{{ t.errors[run!.error.value?.type ?? 'internal'] }}</span>
        <button type="button" class="chip" @click="run?.retry()">
          {{ t.retry }}
        </button>
        <button type="button" class="chip" @click="openSettings">
          {{ t.settings }}
        </button>
      </div>
      <div v-else-if="fallbackHere" class="pill">
        {{ t.continuation.fallback }}
      </div>
    </div>

    <div v-if="canFreeInput" class="free-input-slot">
      <AiFreeInput
        :placeholder="t.freeInput.placeholder"
        :submit-label="t.freeInput.submit"
        :input-label="t.freeInput.label"
        :max-length="run!.freeInputLimit"
        @submit="text => run?.submitFreeInput(text)"
      />
    </div>
  </div>
</template>

<style scoped>
.continuation-layer {
  position: absolute;
  inset: 0;
  z-index: 6;
  pointer-events: none;
}

.continuation-layer :is(button, .free-input-slot, .pill) {
  pointer-events: auto;
}

.toolbar {
  position: absolute;
  top: 10px;
  left: 12px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.chip {
  height: 26px;
  padding: 0 9px;
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 6px;
  font-size: 11px;
  font-weight: 600;
  color: #f4f6f5;
  cursor: pointer;
  background: rgba(14, 18, 20, 0.85);
}

.status-slot {
  position: absolute;
  top: 44px;
  left: 12px;
  right: 12px;
  display: flex;
  justify-content: center;
}

.pill {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  padding: 6px 12px;
  border-radius: 8px;
  font-size: 12px;
  color: #f4f6f5;
  background: rgba(14, 18, 20, 0.88);
}

.pill.is-error {
  color: #ffd6a1;
}

.free-input-slot {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 8px;
  color: #f4f6f5;
}
</style>
