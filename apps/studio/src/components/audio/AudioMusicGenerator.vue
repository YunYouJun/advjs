<script setup lang="ts">
import type { MusicGenerationReceipt } from '@advjs/audio'
import type { AdvMusicGenerationFormat, AdvMusicMetadata } from '@advjs/types'
import type {
  EditorMusicJobsReviewedPlan,
  EditorMusicJobsSnapshot,
} from '../../../../packages/advjs/shared/editor-audio'
import type { StudioAudioMetadata } from './AudioAssetForm.vue'
import { createMusicMetadata, musicPlaybackDefaults } from '@advjs/audio'
import { computed, inject, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useManagedVoiceSession } from '../../composables/useManagedVoiceSession'
import { createHostedMusicGenerationTransport, studioMusicGenerationTransportKey } from '../../utils/musicGeneration'
import SButton from '../ui/SButton.vue'
import SInput from '../ui/SInput.vue'
import SSelect from '../ui/SSelect.vue'
import AudioMusicFields from './AudioMusicFields.vue'

const props = defineProps<{ active: boolean, busy: boolean, revision?: string }>()
const emit = defineEmits<{
  importGenerated: [data: StudioAudioMetadata, file: File, expectedRevision: string]
}>()

const { t } = useI18n()
const injectedTransport = inject(studioMusicGenerationTransportKey, undefined)
const session = injectedTransport ? undefined : useManagedVoiceSession()

const transport = computed(() => {
  if (injectedTransport)
    return injectedTransport
  const client = session?.client.value
  if (!client || !('httpOptions' in client))
    return undefined
  return createHostedMusicGenerationTransport((client as { httpOptions: Parameters<typeof createHostedMusicGenerationTransport>[0] }).httpOptions)
})

const fields = useTemplateRef<{ read: () => AdvMusicMetadata }>('fields')
const snapshot = shallowRef<EditorMusicJobsSnapshot>()
const reviewed = shallowRef<EditorMusicJobsReviewedPlan>()
const providerId = shallowRef('')
const modelId = shallowRef('')
const format = shallowRef<AdvMusicGenerationFormat>('mp3')
const license = shallowRef('generated-by-author')
const allowUnknownCost = shallowRef(false)
const pending = shallowRef(false)
const status = shallowRef('')
const error = shallowRef('')

const providers = computed(() => snapshot.value?.providers ?? [])
const activeProvider = computed(() => providers.value.find(item => item.id === providerId.value) ?? providers.value[0])
const models = computed(() => activeProvider.value?.models ?? [])
const activeModel = computed(() => models.value.find(item => item.id === modelId.value) ?? models.value[0])
const formatOptions = computed(() => (activeModel.value?.formats ?? ['mp3', 'wav']).map(value => ({ value, label: value.toUpperCase() })))
const needsUnknownCostAck = computed(() => Boolean(activeModel.value && activeModel.value.estimatedCost === null))
const estimatedLabel = computed(() => {
  const cost = activeModel.value?.estimatedCost
  if (!cost)
    return t('musicWorkflow.ai.unknownCost')
  return `${cost.currency} ${(cost.amountMicros / 1_000_000).toFixed(4)}`
})

async function refresh() {
  if (!transport.value) {
    snapshot.value = undefined
    return
  }
  try {
    const next = await transport.value.read()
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

watch(transport, () => {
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

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

async function importReceipt(receipt: MusicGenerationReceipt, briefMeta: AdvMusicMetadata) {
  if (!transport.value)
    return
  const bytes = await transport.value.downloadMedia(receipt)
  if (bytes.byteLength !== receipt.bytes || await sha256Hex(bytes) !== receipt.sha256)
    throw new Error('MUSIC_AUDIO_CHANGED')
  const ext = receipt.mimeType === 'audio/wav' ? 'wav' : 'mp3'
  const file = new File([bytes], `${receipt.assetId}.${ext}`, { type: receipt.mimeType })
  const defaults = musicPlaybackDefaults(briefMeta.usage)
  const music = createMusicMetadata({
    usage: briefMeta.usage,
    source: {
      type: 'provider-ai',
      tool: activeProvider.value?.label ?? receipt.providerId,
      providerId: receipt.providerId,
      model: receipt.model,
      jobId: receipt.jobId,
      receiptId: receipt.receiptId,
      ...(receipt.interactionId ? { interactionId: receipt.interactionId } : {}),
    },
    ...(briefMeta.brief ? { brief: briefMeta.brief } : {}),
    ...(briefMeta.rights ? { rights: briefMeta.rights } : {}),
  })
  emit('importGenerated', {
    title: briefMeta.brief?.summary.trim().slice(0, 80) || receipt.assetId,
    alt: '',
    kind: 'bgm',
    labels: [],
    license: briefMeta.rights?.license || '',
    loop: defaults.loop,
    bundle: 'chapter',
    music,
  }, file, props.revision ?? '')
}

async function planGeneration() {
  if (!transport.value || !activeProvider.value || !activeModel.value || !fields.value)
    return
  let meta: AdvMusicMetadata
  try {
    meta = fields.value.read()
  }
  catch {
    error.value = t('musicWorkflow.invalid')
    return
  }
  if (!meta.brief?.summary?.trim()) {
    error.value = t('musicWorkflow.ai.briefRequired')
    return
  }
  pending.value = true
  error.value = ''
  status.value = ''
  try {
    reviewed.value = await transport.value.plan({
      providerId: activeProvider.value.id,
      model: activeModel.value.id,
      usage: meta.usage,
      format: format.value,
      brief: meta.brief,
      ...(meta.rights ? { rights: meta.rights } : {}),
      budget: {
        maxTracks: 1,
        allowUnknownCost: needsUnknownCostAck.value ? allowUnknownCost.value : false,
        ...(activeModel.value.estimatedCost
          ? { maxCost: { ...activeModel.value.estimatedCost } }
          : {}),
      },
    })
    status.value = reviewed.value.cacheHit
      ? t('musicWorkflow.ai.cacheHit')
      : t('musicWorkflow.ai.reviewedReady')
  }
  catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
  }
  finally {
    pending.value = false
  }
}

async function confirmAndRun() {
  if (!transport.value || !reviewed.value || !fields.value)
    return
  let meta: AdvMusicMetadata
  try {
    meta = fields.value.read()
  }
  catch {
    error.value = t('musicWorkflow.invalid')
    return
  }
  pending.value = true
  error.value = ''
  status.value = t('musicWorkflow.ai.running')
  try {
    const currentPlan = reviewed.value
    const job = await transport.value.enqueue({ planId: currentPlan.plan.id, planHash: currentPlan.planHash })
    reviewed.value = undefined
    const finished = await transport.value.command({ jobId: job.id, action: 'run' })
    await refresh()
    if (finished.status === 'committed') {
      const { receipts } = await transport.value.receipts(finished.id)
      const receipt = receipts.find(item => item.receiptId === finished.receiptId) ?? receipts[0]
      if (receipt)
        await importReceipt(receipt, meta)
      status.value = t('musicWorkflow.ai.committedPending')
    }
    else if (finished.status === 'unknown') {
      status.value = t('musicWorkflow.ai.unknownWarning')
    }
    else {
      status.value = `${finished.status}`
    }
  }
  catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
    await refresh()
  }
  finally {
    pending.value = false
  }
}

async function jobAction(jobId: string, action: 'cancel' | 'poll' | 'resume') {
  if (!transport.value)
    return
  pending.value = true
  error.value = ''
  try {
    const next = await transport.value.command({ jobId, action })
    await refresh()
    if (next.status === 'committed') {
      const meta = fields.value?.read?.()
      const { receipts } = await transport.value.receipts(next.id)
      const receipt = receipts.find(item => item.receiptId === next.receiptId) ?? receipts[0]
      if (receipt && meta)
        await importReceipt(receipt, meta)
      status.value = t('musicWorkflow.ai.committedPending')
    }
    else if (next.status === 'unknown') {
      status.value = t('musicWorkflow.ai.unknownWarning')
    }
    else {
      status.value = next.status
    }
  }
  catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
  }
  finally {
    pending.value = false
  }
}
</script>

<template>
  <details class="music-gen" data-testid="studio-music-gen">
    <summary>{{ t('musicWorkflow.ai.title') }}</summary>
    <div class="music-gen__body">
      <p v-if="!transport || !snapshot?.configured" class="music-gen__hint" role="status">
        {{ t('musicWorkflow.ai.unconfigured') }}
      </p>
      <template v-else>
        <AudioMusicFields ref="fields" :busy="busy || pending || !active" :license="license" />
        <label>{{ t('audioWorkspace.license') }}
          <SInput v-model="license" size="lg" :aria-label="t('audioWorkspace.license')" :disabled="busy || pending || !active" />
        </label>
        <div class="music-gen__grid">
          <label>{{ t('musicWorkflow.ai.provider') }}
            <SSelect
              v-model="providerId"
              size="lg"
              :options="providers.map(p => ({ value: p.id, label: p.label }))"
              :disabled="busy || pending || !active"
            />
          </label>
          <label>{{ t('musicWorkflow.ai.model') }}
            <SSelect
              v-model="modelId"
              size="lg"
              :options="models.map(m => ({ value: m.id, label: m.id }))"
              :disabled="busy || pending || !active"
            />
          </label>
          <label>{{ t('musicWorkflow.ai.format') }}
            <SSelect
              v-model="format"
              size="lg"
              :options="formatOptions"
              :disabled="busy || pending || !active"
            />
          </label>
        </div>
        <p class="music-gen__hint">
          {{ t('musicWorkflow.ai.estimatedCost', { cost: estimatedLabel }) }}
        </p>
        <label v-if="needsUnknownCostAck" class="music-gen__check">
          <input v-model="allowUnknownCost" type="checkbox" :disabled="busy || pending || !active">
          <span>{{ t('musicWorkflow.ai.ackUnknownCost') }}</span>
        </label>
        <div class="music-gen__actions">
          <SButton size="lg" variant="outline" :disabled="busy || pending || !active" data-testid="studio-music-gen-plan" @click="planGeneration">
            {{ t('musicWorkflow.ai.plan') }}
          </SButton>
          <SButton v-if="reviewed" size="lg" :disabled="busy || pending || !active" data-testid="studio-music-gen-confirm" @click="confirmAndRun">
            {{ t('musicWorkflow.ai.confirm') }}
          </SButton>
          <SButton size="lg" variant="ghost" :disabled="pending" @click="refresh">
            {{ t('musicWorkflow.ai.refresh') }}
          </SButton>
        </div>
        <p v-if="reviewed" class="music-gen__hint" data-testid="studio-music-gen-review">
          {{ t('musicWorkflow.ai.reviewCode', { hash: reviewed.planHash.slice(0, 12) }) }}
        </p>
        <ul v-if="snapshot.jobs.length" class="music-gen__jobs">
          <li v-for="job in snapshot.jobs" :key="job.id" class="music-gen__job" :data-job-id="job.id">
            <strong>{{ job.model }}</strong> · <span>{{ job.status }}</span>
            <p v-if="job.status === 'unknown'" class="music-gen__error" role="alert">
              {{ t('musicWorkflow.ai.unknownWarning') }}
            </p>
            <div class="music-gen__actions">
              <SButton v-if="job.status === 'running' || job.status === 'unknown'" size="lg" variant="outline" :disabled="pending" @click="jobAction(job.id, 'poll')">
                {{ t('musicWorkflow.ai.poll') }}
              </SButton>
              <SButton v-if="job.status === 'queued' || job.status === 'generated'" size="lg" variant="outline" :disabled="pending" @click="jobAction(job.id, 'resume')">
                {{ t('musicWorkflow.ai.resume') }}
              </SButton>
              <SButton v-if="job.status === 'queued' || job.status === 'running'" size="lg" variant="ghost" :disabled="pending" @click="jobAction(job.id, 'cancel')">
                {{ t('musicWorkflow.ai.cancel') }}
              </SButton>
            </div>
          </li>
        </ul>
      </template>
      <p v-if="status" role="status" class="music-gen__hint">
        {{ status }}
      </p>
      <p v-if="error" role="alert" class="music-gen__error">
        {{ error }}
      </p>
    </div>
  </details>
</template>

<style scoped>
.music-gen {
  min-width: 0;
  border: 1px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-md);
  padding: var(--adv-space-md);
}
.music-gen summary {
  display: flex;
  align-items: center;
  min-height: 44px;
  cursor: pointer;
  font-weight: 600;
}
.music-gen__body {
  display: grid;
  gap: var(--adv-space-md);
  margin-top: var(--adv-space-md);
}
.music-gen__grid {
  display: grid;
  gap: var(--adv-space-sm);
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
}
.music-gen label {
  display: grid;
  gap: var(--adv-space-xs);
}
.music-gen__check {
  display: flex !important;
  align-items: center;
  gap: var(--adv-space-sm);
  min-height: 44px;
}
.music-gen__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--adv-space-sm);
}
.music-gen__hint {
  margin: 0;
  color: var(--adv-text-secondary);
  line-height: 1.5;
}
.music-gen__error {
  margin: 0;
  color: var(--adv-danger, #dc2626);
  line-height: 1.5;
}
.music-gen__jobs {
  display: grid;
  gap: var(--adv-space-sm);
  margin: 0;
  padding: 0;
  list-style: none;
}
.music-gen__job {
  display: grid;
  gap: var(--adv-space-xs);
  padding: var(--adv-space-sm);
  border: 1px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-sm);
}
</style>
