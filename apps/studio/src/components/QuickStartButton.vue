<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { showToast } from '../composables/useStudioOverlay'
import { useStudioStore } from '../stores/useStudioStore'
import { quickStartTemplate } from '../utils/projectTemplate'
import { SIcon } from './ui'

const { t } = useI18n()
const router = useRouter()
const studioStore = useStudioStore()
const isCreating = ref(false)

async function handleQuickStart() {
  if (isCreating.value)
    return
  isCreating.value = true

  try {
    const projectId = `quickstart-${Date.now()}`
    const projectName = t('projects.quickStart')

    // Create MemoryFsAdapter and bulk-load template files
    const { MemoryFsAdapter } = await import('../utils/fs/MemoryFsAdapter')
    const memFs = new MemoryFsAdapter(projectId)
    await memFs.init()

    const files = quickStartTemplate.files(projectName)
    memFs.bulkLoad(files)
    await memFs.persist()

    // Switch to the new project (no dirHandle → createFsForProject will use MemoryFsAdapter)
    await studioStore.switchProject({
      projectId,
      name: projectName,
      source: 'local',
      description: t('projects.quickStartDesc'),
      lastOpened: Date.now(),
    })

    showToast({
      message: t('projects.quickStartReady'),
      duration: 2000,
      position: 'top',
      color: 'success',
    })

    // Navigate to World page so user can start chatting with characters
    router.push('/tabs/world')
  }
  catch {
    showToast({
      message: t('projects.quickStartFailed'),
      duration: 2500,
      position: 'top',
      color: 'danger',
    })
  }
  finally {
    isCreating.value = false
  }
}
</script>

<template>
  <button
    class="quick-start-btn"
    :disabled="isCreating"
    @click="handleQuickStart"
  >
    <span class="quick-start-btn__icon">
      <SIcon icon="rocket" />
    </span>
    <span class="quick-start-btn__text">
      <strong>{{ isCreating ? t('projects.quickStartCreating') : t('projects.quickStart') }}</strong>
      <span>{{ t('projects.quickStartDesc') }}</span>
    </span>
    <span v-if="isCreating" class="quick-start-btn__spinner" />
  </button>
</template>

<style scoped>
.quick-start-btn {
  display: flex;
  align-items: center;
  gap: var(--adv-space-md);
  width: 100%;
  padding: var(--adv-space-lg);
  border-radius: var(--adv-radius-lg);
  border: 2px solid var(--adv-primary);
  background: var(--adv-primary-light);
  cursor: pointer;
  text-align: left;
  transition:
    transform var(--adv-duration-fast) var(--adv-ease-default),
    box-shadow var(--adv-duration-fast) var(--adv-ease-default),
    background var(--adv-duration-fast) var(--adv-ease-default);
  -webkit-tap-highlight-color: transparent;
  position: relative;
  overflow: hidden;
}

.quick-start-btn:not(:disabled):active {
  transform: scale(0.98);
}

.quick-start-btn:not(:disabled):hover {
  background: rgba(var(--adv-primary-rgb), 0.14);
  box-shadow: 0 4px 12px rgba(var(--adv-primary-rgb), 0.2);
}

.quick-start-btn:disabled {
  opacity: 0.7;
  cursor: wait;
}

.quick-start-btn__icon {
  width: 48px;
  height: 48px;
  border-radius: var(--adv-radius-md);
  background: var(--adv-primary);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: #fff;
  font-size: var(--adv-font-lg);
}

.quick-start-btn__text {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-width: 0;
}

.quick-start-btn__text strong {
  font-size: var(--adv-font-body);
  font-weight: 700;
  color: var(--adv-primary);
}

.quick-start-btn__text span {
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-secondary);
}

.quick-start-btn__spinner {
  width: 20px;
  height: 20px;
  border: 2px solid rgba(var(--adv-primary-rgb), 0.2);
  border-top-color: var(--adv-primary);
  border-radius: 50%;
  animation: qs-spin 0.8s linear infinite;
  flex-shrink: 0;
}

@keyframes qs-spin {
  to {
    transform: rotate(360deg);
  }
}

:root.dark .quick-start-btn {
  background: rgba(var(--adv-primary-rgb), 0.15);
}

:root.dark .quick-start-btn:not(:disabled):hover {
  background: rgba(var(--adv-primary-rgb), 0.22);
}
</style>
