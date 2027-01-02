<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { studioIcons } from '../ui/icons'
import SIcon from '../ui/SIcon.vue'

type StageMode = 'script' | 'characters' | 'sync'

interface StoryBeat {
  speaker: string
  text: string
}

interface SceneSummary {
  name: string
  detail: string
}

const props = defineProps<{
  iosDownloadUrl: string | null
}>()

const { t, tm } = useI18n()

const activeMode = shallowRef<StageMode>('script')
const beatIndex = shallowRef(0)

const modes: Array<{ id: StageMode, labelKey: string }> = [
  { id: 'script', labelKey: 'landing.stageModes.script' },
  { id: 'characters', labelKey: 'landing.stageModes.characters' },
  { id: 'sync', labelKey: 'landing.stageModes.sync' },
]

const beats = computed<StoryBeat[]>(() => {
  const raw = tm('landing.script.beats')
  return Array.isArray(raw) ? raw as StoryBeat[] : []
})

const currentBeat = computed<StoryBeat>(() => {
  if (!beats.value.length)
    return { speaker: '', text: '' }
  return beats.value[beatIndex.value % beats.value.length] ?? beats.value[0]!
})

const linkedScenes = computed<SceneSummary[]>(() => {
  const raw = tm('landing.characters.scenes')
  return Array.isArray(raw) ? raw as SceneSummary[] : []
})

function selectMode(mode: StageMode) {
  activeMode.value = mode
}

function advanceBeat() {
  if (!beats.value.length)
    return
  beatIndex.value = (beatIndex.value + 1) % beats.value.length
}
</script>

<template>
  <section class="hero-stage">
    <div class="hero-stage__ambient" aria-hidden="true" />

    <div class="hero-stage__inner">
      <div class="hero-stage__copy">
        <h1 class="hero-stage__title">
          {{ t('landing.heroTitle') }}
        </h1>
        <p class="hero-stage__subtitle">
          {{ t('landing.heroSubtitle') }}
        </p>

        <div class="hero-stage__action">
          <a
            v-if="props.iosDownloadUrl"
            :href="props.iosDownloadUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="hero-stage__cta"
          >
            <SIcon :icon="studioIcons.apple" class="hero-stage__cta-icon" />
            <span>{{ t('landing.ctaDownload') }}</span>
          </a>
          <div v-else class="hero-stage__pending-wrap">
            <button
              type="button"
              class="hero-stage__cta hero-stage__cta--pending"
              aria-disabled="true"
              disabled
            >
              <SIcon :icon="studioIcons.apple" class="hero-stage__cta-icon" />
              <span>{{ t('landing.ctaComingSoon') }}</span>
            </button>
            <p class="hero-stage__hint">
              {{ t('landing.ctaComingSoonHint') }}
            </p>
          </div>
        </div>
      </div>

      <div class="hero-stage__workbench">
        <div
          class="stage-tabs"
          role="tablist"
          :aria-label="t('landing.stageTablistLabel')"
        >
          <button
            v-for="mode in modes"
            :key="mode.id"
            type="button"
            role="tab"
            class="stage-tabs__item"
            :class="{ 'stage-tabs__item--active': activeMode === mode.id }"
            :aria-selected="activeMode === mode.id"
            :data-stage-mode="mode.id"
            @click="selectMode(mode.id)"
          >
            {{ t(mode.labelKey) }}
          </button>
        </div>

        <div class="device-frame">
          <div v-if="activeMode === 'script'" class="stage-grid stage-grid--script">
            <div class="script-pane">
              <div class="script-pane__header">
                <SIcon :icon="studioIcons.documentText" class="script-pane__icon" />
                <span class="script-pane__filename">{{ t('landing.script.fileName') }}</span>
              </div>
              <div class="script-pane__body">
                <p class="script-line script-line--scene">
                  {{ t('landing.script.sceneLine') }}
                </p>
                <button
                  v-for="(beat, idx) in beats"
                  :key="idx"
                  type="button"
                  class="script-line script-line--dialogue"
                  :class="{ 'script-line--active': idx === beatIndex }"
                  @click="beatIndex = idx"
                >
                  <span class="script-line__speaker">{{ beat.speaker }}</span>
                  <span class="script-line__text">{{ beat.text }}</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              class="novel-preview"
              :aria-label="t('landing.script.tapHint')"
              @click="advanceBeat"
            >
              <div class="novel-preview__backdrop" aria-hidden="true">
                <div class="novel-preview__sun" />
                <div class="novel-preview__horizon" />
                <div class="novel-preview__lighthouse" />
                <div class="novel-preview__water" />
              </div>

              <div class="novel-preview__topbar">
                <span class="novel-preview__title">{{ t('landing.script.stageTitle') }}</span>
                <span class="novel-preview__step">{{ beatIndex + 1 }} / {{ beats.length }}</span>
              </div>

              <div class="novel-preview__dialog">
                <div class="novel-preview__speaker-row">
                  <span class="novel-preview__speaker">{{ currentBeat.speaker }}</span>
                  <span class="novel-preview__next">{{ t('landing.script.tapHint') }}</span>
                </div>
                <p class="novel-preview__text">
                  {{ currentBeat.text }}
                </p>
              </div>
            </button>
          </div>

          <div v-else-if="activeMode === 'characters'" class="stage-grid stage-grid--characters">
            <div class="archive-card">
              <div class="archive-card__head">
                <div class="archive-card__avatar" aria-hidden="true">
                  {{ t('landing.characters.name').slice(0, 1) }}
                </div>
                <div class="archive-card__identity">
                  <h2 class="archive-card__name">
                    {{ t('landing.characters.name') }}
                  </h2>
                  <p class="archive-card__role">
                    {{ t('landing.characters.role') }}
                  </p>
                </div>
              </div>
              <p class="archive-card__summary">
                {{ t('landing.characters.summary') }}
              </p>
              <dl class="archive-meta">
                <div class="archive-meta__row">
                  <dt class="archive-meta__label">
                    {{ t('landing.characters.traitLabel') }}
                  </dt>
                  <dd class="archive-meta__value">
                    {{ t('landing.characters.traitValue') }}
                  </dd>
                </div>
                <div class="archive-meta__row">
                  <dt class="archive-meta__label">
                    {{ t('landing.characters.locationLabel') }}
                  </dt>
                  <dd class="archive-meta__value">
                    {{ t('landing.characters.locationValue') }}
                  </dd>
                </div>
                <div class="archive-meta__row">
                  <dt class="archive-meta__label">
                    {{ t('landing.characters.relationLabel') }}
                  </dt>
                  <dd class="archive-meta__value">
                    {{ t('landing.characters.relationValue') }}
                  </dd>
                </div>
              </dl>
            </div>

            <div class="scene-list">
              <h2 class="scene-list__title">
                {{ t('landing.characters.sceneTitle') }}
              </h2>
              <ul class="scene-list__items">
                <li
                  v-for="scene in linkedScenes"
                  :key="scene.name"
                  class="scene-list__row"
                >
                  <span class="scene-list__name">{{ scene.name }}</span>
                  <span class="scene-list__detail">{{ scene.detail }}</span>
                </li>
              </ul>
            </div>
          </div>

          <div v-else class="sync-stage">
            <div class="sync-nodes">
              <div class="sync-node">
                <SIcon :icon="studioIcons.phonePortrait" class="sync-node__icon" />
                <h2 class="sync-node__title">
                  {{ t('landing.sync.mobileTitle') }}
                </h2>
                <p class="sync-node__desc">
                  {{ t('landing.sync.mobileDesc') }}
                </p>
              </div>

              <div class="sync-bridge" aria-hidden="true">
                <SIcon :icon="studioIcons.swapHorizontal" class="sync-bridge__icon" />
              </div>

              <div class="sync-node sync-node--primary">
                <SIcon :icon="studioIcons.cloudDone" class="sync-node__icon sync-node__icon--primary" />
                <h2 class="sync-node__title">
                  {{ t('landing.sync.cloudTitle') }}
                </h2>
                <p class="sync-node__desc">
                  {{ t('landing.sync.cloudDesc') }}
                </p>
              </div>

              <div class="sync-bridge" aria-hidden="true">
                <SIcon :icon="studioIcons.swapHorizontal" class="sync-bridge__icon" />
              </div>

              <div class="sync-node">
                <SIcon :icon="studioIcons.laptop" class="sync-node__icon" />
                <h2 class="sync-node__title">
                  {{ t('landing.sync.desktopTitle') }}
                </h2>
                <p class="sync-node__desc">
                  {{ t('landing.sync.desktopDesc') }}
                </p>
              </div>
            </div>
            <p class="sync-stage__note">
              {{ t('landing.sync.sharedNote') }}
            </p>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.hero-stage {
  position: relative;
  width: 100%;
  padding: 40px 24px 72px;
  overflow: hidden;
}

.hero-stage__ambient {
  position: absolute;
  inset: -120px 0 auto 0;
  height: 620px;
  pointer-events: none;
  background:
    radial-gradient(64% 68% at 50% 18%, rgba(var(--adv-primary-rgb), 0.22), transparent 72%),
    radial-gradient(36% 40% at 78% 12%, rgba(var(--adv-accent-rgb), 0.1), transparent 70%);
}

.hero-stage__inner {
  position: relative;
  max-width: 1120px;
  margin: 0 auto;
}

.hero-stage__copy {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  max-width: 820px;
  margin: 0 auto;
}

.hero-stage__title {
  margin: 0;
  font-size: clamp(2rem, 5vw, 3.85rem);
  font-weight: 800;
  line-height: 1.1;
  letter-spacing: -0.035em;
  color: var(--adv-text-primary);
  text-wrap: balance;
}

.hero-stage__subtitle {
  max-width: 58ch;
  margin: 18px 0 0;
  font-size: 16px;
  line-height: 1.65;
  color: var(--adv-text-secondary);
}

.hero-stage__action {
  margin-top: 28px;
}

.hero-stage__pending-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.hero-stage__cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 48px;
  padding: 0 26px;
  border: 0;
  border-radius: 14px;
  background: var(--adv-primary);
  color: var(--adv-on-primary);
  font-size: 15px;
  font-weight: 600;
  text-decoration: none;
  box-shadow: var(--adv-shadow-glow);
  cursor: pointer;
  transition:
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

.hero-stage__cta:hover {
  background: var(--adv-primary-shade);
  transform: translateY(-1px);
}

.hero-stage__cta--pending {
  background: var(--adv-surface-card);
  color: var(--adv-text-primary);
  border: 1px solid var(--adv-border-light);
  box-shadow: var(--adv-shadow-subtle);
  cursor: default;
}

.hero-stage__cta--pending:hover {
  background: var(--adv-surface-card);
  transform: none;
}

.hero-stage__cta-icon {
  font-size: 19px;
}

.hero-stage__hint {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--adv-text-secondary);
}

.hero-stage__workbench {
  margin-top: 32px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
}

.stage-tabs {
  display: inline-flex;
  align-items: center;
  padding: 4px;
  border-radius: 12px;
  background: var(--adv-surface-card);
  border: 1px solid var(--adv-border-subtle);
  box-shadow: var(--adv-shadow-subtle);
}

.stage-tabs__item {
  height: 36px;
  padding: 0 18px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--adv-text-secondary);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color 160ms cubic-bezier(0.22, 1, 0.36, 1),
    color 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.stage-tabs__item:hover {
  color: var(--adv-text-primary);
}

.stage-tabs__item--active {
  background: var(--adv-primary);
  color: var(--adv-on-primary);
}

.stage-tabs__item--active:hover {
  color: var(--adv-on-primary);
}

.device-frame {
  width: 100%;
  border-radius: 22px;
  background: var(--adv-surface-card);
  border: 1px solid var(--adv-border-subtle);
  box-shadow: var(--adv-shadow-elevated);
  overflow: hidden;
}

.stage-grid {
  display: grid;
  min-height: 360px;
}

.stage-grid--script {
  grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
}

.script-pane {
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--adv-border-subtle);
  min-width: 0;
}

.script-pane__header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--adv-border-subtle);
  color: var(--adv-text-secondary);
}

.script-pane__icon {
  font-size: 16px;
}

.script-pane__filename {
  font-size: 13px;
  font-weight: 600;
}

.script-pane__body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 20px;
}

.script-line {
  margin: 0;
  padding: 12px 14px;
  border-radius: 10px;
  font-size: 15px;
  line-height: 1.55;
  text-align: left;
}

.script-line--scene {
  color: var(--adv-primary);
  font-weight: 600;
  background: var(--adv-primary-light);
}

.script-line--dialogue {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  border: 1px solid transparent;
  background: transparent;
  color: var(--adv-text-secondary);
  cursor: pointer;
  transition:
    background-color 160ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 160ms cubic-bezier(0.22, 1, 0.36, 1),
    color 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.script-line--dialogue:hover {
  background: var(--adv-surface-elevated);
  color: var(--adv-text-primary);
}

.script-line--active {
  background: var(--adv-surface-elevated);
  border-color: var(--adv-border-light);
  color: var(--adv-text-primary);
}

.script-line__speaker {
  font-size: 13px;
  font-weight: 700;
  color: var(--adv-primary);
}

.script-line__text {
  font-size: 15px;
}

.novel-preview {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-height: 360px;
  width: 100%;
  padding: 18px 20px 20px;
  border: 0;
  text-align: left;
  cursor: pointer;
  color: #f8fafc;
  background: #0c1f3f;
  overflow: hidden;
}

.novel-preview__backdrop {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(180deg, #0b1e42 0%, #1d4ed8 38%, #60a5fa 57%, #132a52 57.6%, #091326 100%);
}

.novel-preview__sun {
  position: absolute;
  left: 52%;
  top: 41%;
  width: 148px;
  height: 148px;
  border-radius: 999px;
  transform: translate(-50%, -50%);
  background: radial-gradient(circle, #fef3c7 0%, #fbbf24 34%, rgba(251, 191, 36, 0) 72%);
  opacity: 0.92;
}

.novel-preview__horizon {
  position: absolute;
  left: 0;
  right: 0;
  top: 57%;
  height: 1px;
  background: rgba(254, 243, 199, 0.52);
}

.novel-preview__lighthouse {
  position: absolute;
  right: 14%;
  top: calc(57% - 76px);
  width: 22px;
  height: 76px;
  background: linear-gradient(180deg, #f8fafc 0%, #dbeafe 65%, #93c5fd 100%);
  clip-path: polygon(28% 0, 72% 0, 100% 100%, 0 100%);
  box-shadow: 0 -6px 24px rgba(251, 191, 36, 0.45);
  opacity: 0.95;
}

.novel-preview__water {
  position: absolute;
  left: 52%;
  top: 59.5%;
  width: 164px;
  height: 36px;
  transform: translateX(-50%);
  background: repeating-linear-gradient(180deg, rgba(254, 243, 199, 0.5) 0 2px, transparent 2px 9px);
  filter: blur(0.4px);
}

.novel-preview__topbar {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
  font-weight: 600;
  color: rgba(248, 250, 252, 0.92);
}

.novel-preview__step {
  font-variant-numeric: tabular-nums;
  opacity: 0.85;
}

.novel-preview__dialog {
  position: relative;
  padding: 18px 20px;
  border-radius: 14px;
  background: rgba(9, 19, 38, 0.84);
  border: 1px solid rgba(255, 255, 255, 0.18);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.novel-preview:hover .novel-preview__dialog {
  transform: translateY(-2px);
}

.novel-preview__speaker-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}

.novel-preview__speaker {
  font-size: 15px;
  font-weight: 700;
  color: #fbbf24;
}

.novel-preview__next {
  font-size: 13px;
  color: rgba(226, 232, 240, 0.8);
}

.novel-preview__text {
  margin: 0;
  font-size: 15px;
  line-height: 1.65;
  color: #f8fafc;
}

.stage-grid--characters {
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
}

.archive-card {
  padding: 28px;
  border-right: 1px solid var(--adv-border-subtle);
}

.archive-card__head {
  display: flex;
  align-items: center;
  gap: 16px;
}

.archive-card__avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  border-radius: 16px;
  background: var(--adv-gradient-primary);
  color: #ffffff;
  font-size: 22px;
  font-weight: 700;
  flex-shrink: 0;
}

.archive-card__name {
  margin: 0;
  font-size: 19px;
  font-weight: 700;
  color: var(--adv-text-primary);
}

.archive-card__role {
  margin: 2px 0 0;
  font-size: 13px;
  color: var(--adv-text-secondary);
}

.archive-card__summary {
  margin: 18px 0 0;
  font-size: 15px;
  line-height: 1.65;
  color: var(--adv-text-primary);
}

.archive-meta {
  margin: 22px 0 0;
  display: flex;
  flex-direction: column;
}

.archive-meta__row {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 0;
  border-top: 1px solid var(--adv-border-subtle);
}

.archive-meta__label {
  font-size: 13px;
  color: var(--adv-text-secondary);
}

.archive-meta__value {
  margin: 0;
  font-size: 15px;
  font-weight: 500;
  color: var(--adv-text-primary);
  text-align: right;
}

.scene-list {
  padding: 28px;
}

.scene-list__title {
  margin: 0 0 16px;
  font-size: 19px;
  font-weight: 700;
  color: var(--adv-text-primary);
}

.scene-list__items {
  list-style: none;
  margin: 0;
  padding: 0;
}

.scene-list__row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 16px 0;
  border-top: 1px solid var(--adv-border-subtle);
}

.scene-list__name {
  font-size: 15px;
  font-weight: 600;
  color: var(--adv-text-primary);
}

.scene-list__detail {
  font-size: 13px;
  color: var(--adv-text-secondary);
}

.sync-stage {
  padding: 40px 28px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 28px;
  min-height: 360px;
}

.sync-nodes {
  width: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: stretch;
  gap: 16px;
}

.sync-node {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 28px 20px;
  border-radius: 16px;
  background: var(--adv-surface-elevated);
}

.sync-node--primary {
  background: var(--adv-primary-light);
}

.sync-node__icon {
  font-size: 28px;
  color: var(--adv-text-primary);
  margin-bottom: 12px;
}

.sync-node__icon--primary {
  color: var(--adv-primary);
}

.sync-node__title {
  margin: 0;
  font-size: 19px;
  font-weight: 700;
  color: var(--adv-text-primary);
}

.sync-node__desc {
  margin: 8px 0 0;
  font-size: 15px;
  line-height: 1.55;
  color: var(--adv-text-secondary);
  text-wrap: balance;
}

.sync-bridge {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--adv-primary);
}

.sync-bridge__icon {
  font-size: 22px;
}

.sync-stage__note {
  margin: 0;
  max-width: 60ch;
  text-align: center;
  font-size: 15px;
  line-height: 1.6;
  color: var(--adv-text-secondary);
}

@media (max-width: 860px) {
  .hero-stage {
    padding: 36px 16px 56px;
  }

  .stage-grid--script,
  .stage-grid--characters {
    grid-template-columns: 1fr;
  }

  .script-pane,
  .archive-card {
    border-right: 0;
    border-bottom: 1px solid var(--adv-border-subtle);
  }

  .sync-nodes {
    grid-template-columns: 1fr;
    gap: 12px;
  }

  .sync-bridge {
    transform: rotate(90deg);
  }

  .novel-preview {
    min-height: 290px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .hero-stage__cta,
  .stage-tabs__item,
  .script-line--dialogue,
  .novel-preview__dialog {
    transition: none;
  }
}
</style>
