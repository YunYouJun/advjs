<script setup lang="ts">
import AGUIButton from '@advjs/gui/components/button/AGUIButton.vue'
import { computed, ref, watch } from 'vue'
import { useAssetGenerationReview } from '../../composables/useAssetGenerationReview'

withDefaults(defineProps<{ visible?: boolean }>(), { visible: true })

const { locale } = useEditorLocale()
const zh = computed(() => locale.value === 'zh-CN')
const review = useAssetGenerationReview()
const confirmReplace = ref(false)

const selected = computed(() => review.selectedEntry.value)
const task = computed(() => selected.value?.task)
const hasValidationErrors = computed(() => Boolean(selected.value?.validationErrors.length))
const existingAsset = computed(() => review.existingManifestAsset.value)

watch(() => selected.value?.task.id, () => {
  confirmReplace.value = false
})

const hasBlockingJob = computed(() => {
  const t = task.value
  if (!t || hasValidationErrors.value)
    return false
  return t.status === 'running' || t.status === 'unknown' || t.chargeState === 'reserved' || t.chargeState === 'unknown' || t.reservedCostMicros !== undefined
})
const canReviewCandidates = computed(() => {
  const t = task.value
  if (!t || hasValidationErrors.value || hasBlockingJob.value)
    return false
  return !['accepted', 'registered', 'cancelled'].includes(t.status)
})
const canRegister = computed(() => {
  const t = task.value
  if (!t || hasValidationErrors.value)
    return false
  return t.status === 'accepted' && Array.isArray(t.candidates) && t.candidates.some(c => c.status === 'accepted')
})
const canCancel = computed(() => {
  const t = task.value
  if (!t || hasValidationErrors.value)
    return false
  return ['planned', 'running', 'unknown', 'failed', 'generated', 'reviewed'].includes(t.status)
})

async function handleRegister() {
  const ok = await review.registerAccepted({ replaceExisting: existingAsset.value ? confirmReplace.value : false })
  if (ok)
    confirmReplace.value = false
}

function statusIcon(status: string): string {
  switch (status) {
    case 'registered':
    case 'accepted':
      return 'i-ri-checkbox-circle-line'
    case 'failed':
    case 'rejected':
    case 'cancelled':
      return 'i-ri-close-circle-line'
    case 'running':
    case 'unknown':
    case 'reviewed':
      return 'i-ri-alert-line'
    default:
      return 'i-ri-time-line'
  }
}

function statusClass(status: string): string {
  if (status === 'registered' || status === 'accepted')
    return 'is-ok'
  if (status === 'failed' || status === 'rejected' || status === 'cancelled')
    return 'is-error'
  if (status === 'running' || status === 'unknown' || status === 'reviewed')
    return 'is-warning'
  return ''
}
</script>

<template>
  <section class="asset-review" data-testid="asset-generation-review-panel" :aria-label="zh ? 'AI 资产候选审阅' : 'AI asset candidate review'">
    <div v-if="!review.tasks.value.length" class="asset-review-empty">
      <span class="i-ri-checkbox-multiple-line empty-icon" aria-hidden="true" />
      <p>
        {{ zh
          ? '当前项目尚无 AI 资产生成任务。使用 adv assets plan 或 MCP adv_asset_plan_* 创建任务后，可在此对比候选图并显式确认入库。'
          : 'No AI asset generation tasks found. Create a task via adv assets plan or MCP adv_asset_plan_* to compare candidates and register them here.' }}
      </p>
    </div>

    <div v-else class="asset-review-layout">
      <aside class="task-rail" :aria-label="zh ? '生成任务列表' : 'Generation tasks'">
        <button
          v-for="item in review.tasks.value"
          :key="item.task.id"
          type="button"
          class="task-row"
          :class="{ 'is-selected': selected?.task.id === item.task.id }"
          :aria-pressed="selected?.task.id === item.task.id"
          @click="review.selectedTaskId.value = item.task.id"
        >
          <div class="task-row-top">
            <span class="task-asset-id">{{ item.task.assetId }}</span>
            <span class="task-badge" :class="statusClass(item.task.status)">
              <span :class="statusIcon(item.task.status)" aria-hidden="true" />
              {{ item.task.status }}
            </span>
          </div>
          <div class="task-row-meta">
            <span>{{ item.task.kind }}</span>
            <span>{{ item.task.candidates.length }} {{ zh ? '候选' : 'cand.' }}</span>
            <span v-if="item.task.chargeState">{{ item.task.chargeState }}</span>
          </div>
        </button>
      </aside>

      <div v-if="task && hasValidationErrors" class="task-detail" data-testid="invalid-task-detail">
        <header class="task-header">
          <div class="task-header-main">
            <h3 class="task-title">
              {{ task.assetId }}
            </h3>
            <span class="task-badge is-error">
              <span class="i-ri-error-warning-line" aria-hidden="true" />
              {{ zh ? '无效任务' : 'invalid' }}
            </span>
          </div>
        </header>
        <p class="task-error" role="alert">
          <span class="i-ri-alert-line" aria-hidden="true" />
          {{ selected?.validationErrors.join(' · ') }}
        </p>
        <p class="task-prompt">
          {{ selected?.path }}
        </p>
      </div>

      <div v-else-if="task" class="task-detail">
        <header class="task-header">
          <div class="task-header-main">
            <h3 class="task-title">
              {{ task.assetId }}
            </h3>
            <span class="task-badge" :class="statusClass(task.status)">
              <span :class="statusIcon(task.status)" aria-hidden="true" />
              {{ task.status }}
            </span>
            <span class="task-meta-chip">{{ task.kind }}</span>
            <span v-if="task.target" class="task-meta-chip">{{ task.target.width }}×{{ task.target.height }}</span>
            <span v-if="task.chargeState" class="task-meta-chip">{{ task.chargeState }}</span>
          </div>

          <div class="task-header-actions">
            <AGUIButton
              v-if="canRegister"
              theme="primary"
              icon="i-ri-save-line"
              :disabled="Boolean(existingAsset && !confirmReplace)"
              :loading="review.busy.value"
              @click="handleRegister"
            >
              {{ existingAsset
                ? (zh ? '确认替换并入库' : 'Replace & register')
                : (zh ? '确认入库到清单' : 'Register to manifest') }}
            </AGUIButton>
            <AGUIButton
              v-if="canCancel"
              icon="i-ri-close-line"
              :disabled="review.busy.value"
              @click="review.cancelTask()"
            >
              {{ zh ? '取消任务' : 'Cancel' }}
            </AGUIButton>
          </div>
        </header>

        <div v-if="canRegister && existingAsset" class="task-warning" role="status" data-testid="asset-collision-warning">
          <span class="i-ri-alert-line" aria-hidden="true" />
          <label class="collision-confirm">
            <input v-model="confirmReplace" type="checkbox">
            <span>
              {{ zh
                ? `清单中已存在同 ID 素材（${existingAsset.path}）。确认替换已有素材？`
                : `Asset ID already exists (${existingAsset.path}). Confirm replacing the existing entry?` }}
            </span>
          </label>
        </div>

        <p v-if="review.error.value" class="task-error" role="alert">
          <span class="i-ri-error-warning-line" aria-hidden="true" />
          {{ review.error.value }}
        </p>

        <p v-if="hasBlockingJob" class="task-warning" role="status">
          <span class="i-ri-alert-line" aria-hidden="true" />
          {{ zh ? '任务仍有进行中或待对账费用，结算前暂不可采纳或拒绝候选。' : 'Task has an active or unresolved charge; candidates cannot be reviewed until settled.' }}
        </p>

        <p class="task-prompt">
          {{ task.prompt }}
        </p>

        <div v-if="task.registration" class="task-registration">
          <span class="i-ri-checkbox-circle-line" aria-hidden="true" />
          <span>{{ zh ? '已入库：' : 'Registered: ' }}{{ task.registration.manifestPath }} · {{ task.registration.receiptPath }}</span>
        </div>

        <div v-if="task.candidates.length" class="candidate-grid">
          <article
            v-for="candidate in task.candidates"
            :key="candidate.id"
            class="candidate-card"
            :class="{ 'is-accepted': candidate.status === 'accepted', 'is-rejected': candidate.status === 'rejected' }"
          >
            <div class="candidate-thumb">
              <img
                v-if="review.previewUrls.value[candidate.id]"
                :src="review.previewUrls.value[candidate.id]"
                :alt="`${task.assetId} ${candidate.id}`"
              >
              <span v-else class="i-ri-image-line thumb-placeholder" aria-hidden="true" />
            </div>

            <div class="candidate-info">
              <div class="candidate-info-top">
                <span class="candidate-id">{{ candidate.id }}</span>
                <span class="task-badge" :class="statusClass(candidate.status)">
                  <span :class="statusIcon(candidate.status)" aria-hidden="true" />
                  {{ candidate.status }}
                </span>
              </div>
              <div class="candidate-meta">
                <span>{{ candidate.width }}×{{ candidate.height }}</span>
                <span>{{ candidate.sha256.slice(0, 8) }}</span>
                <span>{{ candidate.executor.model || candidate.executor.id }}</span>
              </div>
              <p v-if="candidate.rejectionReason" class="candidate-reason">
                {{ candidate.rejectionReason }}
              </p>
              <div v-if="canReviewCandidates && candidate.status === 'generated'" class="candidate-actions">
                <AGUIButton
                  icon="i-ri-check-line"
                  :disabled="review.busy.value"
                  @click="review.acceptCandidate(candidate.id)"
                >
                  {{ zh ? '采纳' : 'Accept' }}
                </AGUIButton>
                <AGUIButton
                  icon="i-ri-close-line"
                  :disabled="review.busy.value"
                  @click="review.rejectCandidate(candidate.id)"
                >
                  {{ zh ? '拒绝' : 'Reject' }}
                </AGUIButton>
              </div>
            </div>
          </article>
        </div>

        <p v-else class="task-empty-candidates">
          {{ zh ? '该任务尚未产生候选图。' : 'No candidate images generated for this task yet.' }}
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.asset-review {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  color: var(--agui-c-text-1);
  background: var(--agui-c-bg-panel);
  font-size: 12px;
}
.asset-review-empty {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  color: var(--agui-c-text-2);
  line-height: 1.5;
}
.empty-icon {
  flex: none;
  width: 16px;
  height: 16px;
}
.asset-review-layout {
  display: grid;
  grid-template-columns: minmax(180px, 240px) minmax(0, 1fr);
  flex: 1;
  min-height: 0;
}
@media (max-width: 600px) {
  .asset-review-layout {
    grid-template-columns: minmax(0, 1fr);
  }
}
.task-rail {
  display: flex;
  flex-direction: column;
  overflow: auto;
  border-right: 1px solid var(--agui-c-divider);
  background: var(--agui-c-bg-soft);
}
.task-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  border: 0;
  border-bottom: 1px solid var(--agui-c-divider-light);
  text-align: left;
  color: var(--agui-c-text-1);
  background: transparent;
  cursor: pointer;
}
.task-row:hover {
  background: var(--agui-c-item-hover);
}
.task-row.is-selected {
  background: var(--agui-c-selection);
  color: var(--agui-c-selection-text);
}
.task-row:focus-visible {
  outline: 2px solid var(--agui-c-focus);
  outline-offset: -2px;
}
.task-row-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.task-asset-id {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.task-row-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11px;
  color: var(--agui-c-text-2);
}
.task-detail {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  overflow: auto;
  padding: 8px 10px;
}
.task-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 10px;
}
.task-header-main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.task-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}
.task-header-actions {
  display: flex;
  gap: 6px;
}
.task-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 11px;
  color: var(--agui-c-text-2);
  background: var(--agui-c-control);
}
.task-badge.is-ok {
  color: var(--agui-c-success-text);
}
.task-badge.is-warning {
  color: var(--agui-c-warning-text);
}
.task-badge.is-error {
  color: var(--agui-c-danger-text);
}
.task-meta-chip {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  color: var(--agui-c-text-2);
  background: var(--agui-c-bg-soft);
  border: 1px solid var(--agui-c-divider-light);
}
.task-error,
.task-warning,
.task-registration {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 4px 8px;
  border-radius: 5px;
  font-size: 11px;
}
.task-error {
  color: var(--agui-c-danger-text);
  background: var(--agui-c-danger-soft);
}
.task-warning {
  color: var(--agui-c-warning-text);
  background: var(--agui-c-bg-soft);
  border: 1px solid var(--agui-c-divider);
}
.task-registration {
  color: var(--agui-c-success-text);
  background: var(--agui-c-bg-soft);
  border: 1px solid var(--agui-c-divider);
}
.collision-confirm {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}
.task-prompt {
  margin: 0;
  color: var(--agui-c-text-2);
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.candidate-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 8px;
}
.candidate-card {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--agui-c-border);
  border-radius: 8px;
  overflow: hidden;
  background: var(--agui-c-bg-soft);
}
.candidate-card.is-accepted {
  border-color: var(--agui-c-success-text);
}
.candidate-card.is-rejected {
  opacity: 0.72;
}
.candidate-thumb {
  display: flex;
  align-items: center;
  justify-content: center;
  aspect-ratio: 16 / 9;
  background: var(--agui-c-bg);
  overflow: hidden;
}
.candidate-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.thumb-placeholder {
  width: 24px;
  height: 24px;
  color: var(--agui-c-text-3);
}
.candidate-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 8px;
}
.candidate-info-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.candidate-id {
  font-family: var(--agui-font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-weight: 600;
}
.candidate-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11px;
  color: var(--agui-c-text-2);
}
.candidate-reason {
  margin: 0;
  font-size: 11px;
  color: var(--agui-c-danger-text);
}
.candidate-actions {
  display: flex;
  gap: 6px;
  padding-top: 2px;
}
.task-empty-candidates {
  margin: 0;
  color: var(--agui-c-text-2);
}
</style>
