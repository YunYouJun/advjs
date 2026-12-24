<script setup lang="ts">
import type { AdvMusicGenerationFormat, AdvMusicMetadata } from '@advjs/types'
import type {
  EditorMusicJobsReviewedPlan,
  EditorMusicJobsSnapshot,
} from '../../../../../../packages/advjs/shared/editor-audio'
import AGUIDetails from '@advjs/gui/client/components/AGUIDetails.vue'
import AGUIProperty from '@advjs/gui/client/components/AGUIProperty.vue'
import AGUIButton from '@advjs/gui/client/components/button/AGUIButton.vue'
import AGUISelect from '@advjs/gui/client/components/select/AGUISelect.vue'
import { computed, shallowRef, watch } from 'vue'
import { useAudioStore } from '../../../stores/useAudioStore'
import { useProjectStore } from '../../../stores/useProjectStore'

const props = defineProps<{ music: AdvMusicMetadata, disabled?: boolean }>()
const audio = useAudioStore()
const project = useProjectStore()

const snapshot = shallowRef<EditorMusicJobsSnapshot>()
const reviewed = shallowRef<EditorMusicJobsReviewedPlan>()
const providerId = shallowRef('')
const modelId = shallowRef('')
const format = shallowRef<AdvMusicGenerationFormat>('mp3')
const allowUnknownCost = shallowRef(false)
const busy = shallowRef(false)
const status = shallowRef('')
const error = shallowRef('')

const port = computed(() => audio.supportedRoot ? audio.musicJobs() : undefined)
const providers = computed(() => snapshot.value?.providers ?? [])
const activeProvider = computed(() => providers.value.find(item => item.id === providerId.value) ?? providers.value[0])
const models = computed(() => activeProvider.value?.models ?? [])
const activeModel = computed(() => models.value.find(item => item.id === modelId.value) ?? models.value[0])
const formatOptions = computed(() => (activeModel.value?.formats ?? ['mp3', 'wav']).map(value => ({ value, label: value.toUpperCase() })))
const needsUnknownCostAck = computed(() => Boolean(activeModel.value && activeModel.value.estimatedCost === null))

const estimatedLabel = computed(() => {
  const cost = activeModel.value?.estimatedCost
  if (!cost)
    return '未知费用（需明确确认）'
  return `${cost.currency} ${(cost.amountMicros / 1_000_000).toFixed(4)}`
})

async function refresh() {
  if (!port.value) {
    snapshot.value = undefined
    return
  }
  try {
    const next = await port.value.read()
    snapshot.value = next
    if (!providerId.value && next.defaultProvider)
      providerId.value = next.defaultProvider
    if (!modelId.value && next.defaultModel)
      modelId.value = next.defaultModel
    error.value = ''
  }
  catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
  }
}

watch(port, () => {
  reviewed.value = undefined
  void refresh()
}, { immediate: true })

watch(activeProvider, (provider) => {
  if (provider && !provider.models.some(item => item.id === modelId.value))
    modelId.value = provider.models[0]?.id ?? ''
})

watch(activeModel, (model) => {
  reviewed.value = undefined
  if (model && !model.formats.includes(format.value))
    format.value = model.formats[0] ?? 'mp3'
})

async function planGeneration() {
  if (!port.value || !activeProvider.value || !activeModel.value)
    return
  if (!props.music.brief?.summary?.trim()) {
    error.value = '请先在上方音乐创作方案中填写说明。'
    return
  }
  busy.value = true
  error.value = ''
  status.value = ''
  try {
    reviewed.value = await port.value.plan({
      providerId: activeProvider.value.id,
      model: activeModel.value.id,
      usage: props.music.usage,
      format: format.value,
      brief: props.music.brief,
      ...(props.music.rights ? { rights: props.music.rights } : {}),
      budget: {
        maxTracks: 1,
        allowUnknownCost: needsUnknownCostAck.value ? allowUnknownCost.value : false,
        ...(activeModel.value.estimatedCost
          ? { maxCost: { ...activeModel.value.estimatedCost } }
          : {}),
      },
    })
    status.value = reviewed.value.cacheHit
      ? '命中已生成母版缓存，确认后可直接复用且不重复计费。'
      : '方案已评估，请确认费用后发起生成。'
  }
  catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
  }
  finally {
    busy.value = false
  }
}

async function confirmAndRun() {
  if (!port.value || !reviewed.value)
    return
  busy.value = true
  error.value = ''
  status.value = '正在提交并执行音乐生成…'
  try {
    const plan = reviewed.value
    const job = await port.value.enqueue({ planId: plan.plan.id, planHash: plan.planHash })
    reviewed.value = undefined
    const finished = await port.value.command({ jobId: job.id, action: 'run' })
    await refresh()
    if (finished.status === 'committed') {
      await project.refreshProject()
      status.value = '已登记为待试听审核母版（pending），请试听确认后再批准并绑定剧情。'
    }
    else if (finished.status === 'unknown') {
      status.value = '计费执行结果未知，已保留预算预留；请使用“查询状态”核对，切勿重复发起。'
    }
    else {
      status.value = `任务状态：${finished.status}`
    }
  }
  catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
    await refresh()
  }
  finally {
    busy.value = false
  }
}

async function jobAction(jobId: string, action: 'cancel' | 'poll' | 'resume') {
  if (!port.value)
    return
  busy.value = true
  error.value = ''
  try {
    const next = await port.value.command({ jobId, action })
    await refresh()
    if (next.status === 'committed') {
      await project.refreshProject()
      status.value = '音乐母版已回流至资源列表（待审核）。'
    }
    else {
      status.value = `任务状态：${next.status}`
    }
  }
  catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <AGUIDetails title="AI 音乐生成（官方供应商）" class="ae-music-gen" data-testid="editor-music-gen">
    <p v-if="!port || !snapshot?.configured" class="ae-resource-caption" role="status">
      当前宿主未配置音乐生成供应商。可在 adv.config.ts 注册 @advjs/plugin-google-lyria 并在宿主设置 GEMINI_API_KEY；仍可继续使用上方手动 / Suno 交接流程。
    </p>
    <template v-else>
      <AGUIProperty label="供应商">
        <AGUISelect
          v-model="providerId"
          :options="providers.map(p => ({ value: p.id, label: p.label }))"
          :disabled="disabled || busy"
          label="音乐供应商"
        />
      </AGUIProperty>
      <AGUIProperty label="模型">
        <AGUISelect
          v-model="modelId"
          :options="models.map(m => ({ value: m.id, label: m.id }))"
          :disabled="disabled || busy"
          label="音乐模型"
        />
      </AGUIProperty>
      <AGUIProperty label="格式">
        <AGUISelect
          v-model="format"
          :options="formatOptions"
          :disabled="disabled || busy"
          label="输出格式"
        />
      </AGUIProperty>
      <p class="ae-resource-caption">
        预估费用：{{ estimatedLabel }}
      </p>
      <label v-if="needsUnknownCostAck" class="ae-music-gen-check">
        <input v-model="allowUnknownCost" type="checkbox" :disabled="disabled || busy">
        我已知悉该模型无法预估费用，仍继续评估
      </label>
      <div class="ae-resource-actions">
        <AGUIButton :disabled="disabled || busy" data-testid="music-gen-plan" @click="planGeneration">
          评估生成方案
        </AGUIButton>
        <AGUIButton
          v-if="reviewed"
          :disabled="disabled || busy"
          :loading="busy"
          data-testid="music-gen-confirm"
          @click="confirmAndRun"
        >
          确认生成
        </AGUIButton>
        <AGUIButton :disabled="busy" @click="refresh">
          刷新
        </AGUIButton>
      </div>
      <p v-if="reviewed" class="ae-resource-caption" data-testid="music-gen-review">
        计划校验码：<code>{{ reviewed.planHash.slice(0, 12) }}</code> · 预估 {{ reviewed.plan.estimatedCost ? `${reviewed.plan.estimatedCost.currency} ${(reviewed.plan.estimatedCost.amountMicros / 1_000_000).toFixed(4)}` : '未知' }}
      </p>
      <ul v-if="snapshot.jobs.length" class="ae-music-gen-jobs">
        <li v-for="job in snapshot.jobs" :key="job.id" :data-job-id="job.id" class="ae-music-gen-job">
          <span><strong>{{ job.model }}</strong> · {{ job.status }}<template v-if="job.errorCode"> · {{ job.errorCode }}</template></span>
          <span v-if="job.status === 'unknown'" class="ae-resource-error">结果未知，禁止静默重试</span>
          <div class="ae-resource-actions">
            <AGUIButton v-if="job.status === 'running' || job.status === 'unknown'" :disabled="busy" @click="jobAction(job.id, 'poll')">
              查询状态
            </AGUIButton>
            <AGUIButton v-if="job.status === 'queued' || job.status === 'generated'" :disabled="busy" @click="jobAction(job.id, 'resume')">
              继续
            </AGUIButton>
            <AGUIButton v-if="job.status === 'queued' || job.status === 'running'" :disabled="busy" @click="jobAction(job.id, 'cancel')">
              取消
            </AGUIButton>
          </div>
        </li>
      </ul>
    </template>
    <p v-if="status" role="status" class="ae-resource-caption">
      {{ status }}
    </p>
    <p v-if="error" role="alert" class="ae-resource-error">
      {{ error }}
    </p>
  </AGUIDetails>
</template>

<style scoped>
.ae-music-gen {
  margin-top: 8px;
}
.ae-music-gen-check {
  display: flex;
  gap: 6px;
  align-items: center;
  margin-block: 4px;
  font-size: 12px;
}
.ae-music-gen-jobs {
  display: grid;
  gap: 6px;
  padding: 0;
  margin: 8px 0 0;
  list-style: none;
}
.ae-music-gen-job {
  display: grid;
  gap: 4px;
  padding: 6px;
  font-size: 12px;
  border: 1px solid var(--agui-c-border);
  border-radius: 4px;
}
</style>
