<script setup lang="ts">
import type { StudioProject } from '../stores/useStudioStore'
import type { StudioIconKey } from './ui'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useStudioStore } from '../stores/useStudioStore'
import { detectAdvProject, openProjectDirectory } from '../utils/fs'
import { toSlug } from '../utils/slug'
import { SButton, SIcon, SListHeader, SPopover } from './ui'

const { t } = useI18n()
const studioStore = useStudioStore()
const popoverOpen = ref(false)

const currentProject = computed(() => studioStore.currentProject)
const currentName = computed(() => currentProject.value?.name)

/** Other projects (exclude active one) shown in popover */
const otherProjects = computed(() =>
  studioStore.projects
    .filter(p => p.projectId !== currentProject.value?.projectId)
    .slice(0, 5),
)

const hasOtherProjects = computed(() => otherProjects.value.length > 0)

/** Relative time string for "last opened" */
function formatRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp
  const seconds = Math.floor(diff / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)

  if (days > 7)
    return new Date(timestamp).toLocaleDateString()
  if (days > 0)
    return `${days}d`
  if (hours > 0)
    return `${hours}h`
  if (minutes > 0)
    return `${minutes}m`
  return t('time.justNow')
}

/** Icon per source type */
function sourceIcon(source?: StudioProject['source']): StudioIconKey {
  switch (source) {
    case 'local': return 'folderOpen'
    case 'cos': return 'cloud'
    case 'url': return 'globe'
    default: return 'document'
  }
}

function selectProject(project: StudioProject) {
  studioStore.switchProject(project)
  popoverOpen.value = false
}

function backToHome() {
  studioStore.switchProject(null)
  popoverOpen.value = false
}

async function handleOpenLocal() {
  popoverOpen.value = false
  try {
    const dirHandle = await openProjectDirectory()
    const detection = await detectAdvProject(dirHandle)
    studioStore.switchProject({
      projectId: toSlug(detection.isValid ? detection.name : dirHandle.name) || dirHandle.name,
      name: detection.isValid ? detection.name : dirHandle.name,
      dirHandle,
      source: 'local',
      lastOpened: Date.now(),
    })
  }
  catch {
    // User cancelled
  }
}
</script>

<template>
  <div class="project-switcher">
    <SPopover v-model:open="popoverOpen" align="end">
      <template #trigger>
        <SButton
          variant="icon"
          size="sm"
          class="project-switcher__trigger"
          :title="t('workspace.switchProject')"
          :aria-label="t('workspace.switchProject')"
        >
          <SIcon icon="swapHorizontal" />
        </SButton>
      </template>

      <div class="project-switcher__list">
        <SListHeader class="project-switcher__header">
          {{ t('workspace.switchProject') }}
        </SListHeader>

        <!-- Current active project -->
        <div v-if="currentName" class="project-switcher__row project-switcher__active">
          <SIcon icon="checkmark" class="project-switcher__active-icon" />
          <div class="project-switcher__row-body">
            <strong class="project-switcher__active-name">{{ currentName }}</strong>
            <p v-if="currentProject?.source" class="project-switcher__meta">
              <SIcon :icon="sourceIcon(currentProject.source)" class="project-switcher__meta-icon" />
              {{ currentProject.source }}
            </p>
          </div>
          <span class="project-switcher__badge">
            {{ t('projects.active') }}
          </span>
        </div>

        <!-- Divider between active and other projects -->
        <div v-if="currentName && hasOtherProjects" class="project-switcher__divider" />

        <!-- Other projects -->
        <button
          v-for="project in otherProjects"
          :key="project.name + project.lastOpened"
          type="button"
          class="project-switcher__row project-switcher__item"
          @click="selectProject(project)"
        >
          <SIcon :icon="sourceIcon(project.source)" class="project-switcher__item-icon" />
          <div class="project-switcher__row-body">
            <span class="project-switcher__item-name">{{ project.name }}</span>
            <p v-if="project.lastOpened" class="project-switcher__time">
              <SIcon icon="time" class="project-switcher__meta-icon" />
              {{ formatRelativeTime(project.lastOpened) }}
            </p>
          </div>
        </button>

        <!-- Empty state: no other projects -->
        <div v-if="!hasOtherProjects && currentName" class="project-switcher__empty">
          <p>{{ t('projects.noOtherProjects', 'No other projects') }}</p>
        </div>

        <!-- Actions divider -->
        <div class="project-switcher__divider" />

        <!-- Open local project -->
        <button type="button" class="project-switcher__row project-switcher__action project-switcher__action--primary" @click="handleOpenLocal">
          <SIcon icon="folderOpen" />
          <span>{{ t('projects.openLocal') }}</span>
        </button>

        <!-- Back to home -->
        <button type="button" class="project-switcher__row project-switcher__action project-switcher__action--muted" @click="backToHome">
          <SIcon icon="home" />
          <span>{{ t('workspace.backToHome') }}</span>
        </button>
      </div>
    </SPopover>
  </div>
</template>

<style scoped>
.project-switcher {
  display: flex;
  align-items: center;
}

/* --- Trigger button --- */
.project-switcher__trigger {
  font-size: var(--adv-font-subtitle);
  transition: opacity var(--adv-duration-fast, 150ms) var(--adv-ease-default, ease);
}

.project-switcher__trigger:hover {
  opacity: 0.8;
}

/* --- Popover list --- */
.project-switcher__list {
  width: 268px;
  padding: var(--adv-space-xs, 4px) 0;
}

.project-switcher__header {
  padding: 6px 12px;
  font-size: var(--adv-font-caption, 11px);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--adv-text-tertiary);
}

.project-switcher__row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 12px;
  border: none;
  border-radius: var(--adv-radius-sm);
  background: transparent;
  color: var(--adv-text-primary);
  font: inherit;
  text-align: left;
  box-sizing: border-box;
}

.project-switcher__row-body {
  flex: 1;
  min-width: 0;
}

/* --- Active project highlight --- */
.project-switcher__active {
  background: var(--adv-primary-light);
}

.project-switcher__active-icon {
  color: var(--adv-primary);
  font-size: var(--adv-font-subtitle);
  flex-shrink: 0;
}

.project-switcher__active-name {
  display: block;
  color: var(--adv-primary);
  font-size: var(--adv-font-body-sm);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.project-switcher__badge {
  font-size: var(--adv-font-caption, 11px);
  font-weight: 600;
  color: var(--adv-primary);
  background: rgba(var(--adv-primary-rgb), 0.12);
  border-radius: var(--adv-radius-full, 9999px);
  padding: 2px 8px;
  line-height: 1.4;
  flex-shrink: 0;
}

/* --- Project items --- */
.project-switcher__item {
  cursor: pointer;
  transition: background-color var(--adv-duration-fast, 150ms) var(--adv-ease-default, ease);
}

.project-switcher__item:hover {
  background: var(--adv-surface-elevated);
}

.project-switcher__item-icon {
  font-size: var(--adv-font-subtitle);
  color: var(--adv-text-tertiary);
  flex-shrink: 0;
}

.project-switcher__item-name {
  display: block;
  font-size: var(--adv-font-body-sm);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* --- Meta info (source type, time) --- */
.project-switcher__meta,
.project-switcher__time {
  display: flex;
  align-items: center;
  gap: 3px;
  font-size: var(--adv-font-caption, 11px);
  color: var(--adv-text-tertiary);
  margin: 2px 0 0;
}

.project-switcher__meta-icon {
  font-size: var(--adv-font-body-sm);
}

/* --- Empty state --- */
.project-switcher__empty {
  padding: 12px;
  text-align: center;
}

.project-switcher__empty p {
  margin: 0;
  font-size: var(--adv-font-body-sm, 13px);
  font-style: italic;
  color: var(--adv-text-tertiary);
}

/* --- Divider --- */
.project-switcher__divider {
  height: 1px;
  background: var(--adv-border-subtle);
  margin: var(--adv-space-xs, 4px) var(--adv-space-sm, 8px);
}

/* --- Action items (open local, back home) --- */
.project-switcher__action {
  cursor: pointer;
  font-size: var(--adv-font-body-sm, 13px);
  transition: background-color var(--adv-duration-fast, 150ms) var(--adv-ease-default, ease);
}

.project-switcher__action:hover {
  background: var(--adv-surface-elevated);
}

.project-switcher__action--primary {
  color: var(--adv-primary);
  font-weight: 500;
}

.project-switcher__action--muted {
  color: var(--adv-text-secondary);
}

/* UX: ensure sufficient contrast in dark mode */
:root.dark .project-switcher__badge {
  background: rgba(var(--adv-primary-rgb), 0.2);
}
</style>
