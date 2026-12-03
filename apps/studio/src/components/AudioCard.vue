<script setup lang="ts">
import type { AudioInfo } from '../composables/useProjectContent'
import { computed, onBeforeUnmount, onUnmounted, ref, watch } from 'vue'
import { useProjectContent } from '../composables/useProjectContent'
import { loadStudioAssetCatalog } from '../utils/projectAssets'
import { studioIcons } from './ui/icons'
import SButton from './ui/SButton.vue'
import SCard from './ui/SCard.vue'
import SIcon from './ui/SIcon.vue'

const props = withDefaults(defineProps<{
  audio: AudioInfo
  isPublishing?: boolean
  active?: boolean
}>(), { active: true })

defineEmits<{
  click: [audio: AudioInfo]
  publish: [audio: AudioInfo]
}>()

const audioEl = ref<HTMLAudioElement | null>(null)
const isPlaying = ref(false)
watch(() => props.active, (active) => {
  if (!active)
    audioEl.value?.pause()
})
onBeforeUnmount(() => audioEl.value?.pause())
const currentTime = ref(0)
const duration = ref(0)
const blobUrl = ref<string | null>(null)
let disposeCatalog: (() => void) | undefined

const formattedDuration = computed(() => {
  const d = props.audio.duration || duration.value
  if (!d)
    return ''
  const min = Math.floor(d / 60)
  const sec = Math.floor(d % 60)
  return `${min}:${sec.toString().padStart(2, '0')}`
})

// Load audio blob URL for local files
watch(() => [props.audio.src, props.audio.assetId] as const, async ([src, assetId]) => {
  if (blobUrl.value) {
    URL.revokeObjectURL(blobUrl.value)
    blobUrl.value = null
  }
  disposeCatalog?.()
  disposeCatalog = undefined

  const { getFs } = useProjectContent()
  const fs = getFs()
  if (assetId && fs) {
    try {
      const catalog = await loadStudioAssetCatalog(fs)
      if (catalog) {
        blobUrl.value = (await catalog.resolve(assetId)).src
        disposeCatalog = () => catalog.dispose()
        return
      }
    }
    catch { /* fall through to legacy src */ }
  }

  if (!src)
    return
  if (src.startsWith('http://') || src.startsWith('https://') || src.startsWith('data:') || src.startsWith('blob:')) {
    blobUrl.value = src
    return
  }

  if (!fs)
    return

  try {
    blobUrl.value = await fs.readBlobUrl(src)
  }
  catch {
    // Try with adv/audio/ prefix
    try {
      blobUrl.value = await fs.readBlobUrl(`adv/audio/${src}`)
    }
    catch { /* ignore */ }
  }
}, { immediate: true })

function togglePlay() {
  if (!audioEl.value || !blobUrl.value)
    return
  if (isPlaying.value) {
    audioEl.value.pause()
  }
  else {
    void audioEl.value.play().catch(() => {
      isPlaying.value = false
    })
  }
}

function onTimeUpdate() {
  if (audioEl.value)
    currentTime.value = audioEl.value.currentTime
}

function onLoadedMetadata() {
  if (audioEl.value)
    duration.value = audioEl.value.duration
}

function onEnded() {
  isPlaying.value = false
  currentTime.value = 0
}

function onSeek(event: Event) {
  const target = event.target as HTMLInputElement
  if (audioEl.value) {
    audioEl.value.currentTime = Number.parseFloat(target.value)
  }
}

onUnmounted(() => {
  disposeCatalog?.()
  if (blobUrl.value && !props.audio.src?.startsWith('http'))
    URL.revokeObjectURL(blobUrl.value)
})
</script>

<template>
  <SCard class="audio-card" padding="sm" interactive @click="$emit('click', audio)">
    <div class="audio-card__header">
      <div class="audio-card__play-area">
        <SButton
          v-if="blobUrl"
          variant="icon"
          size="md"
          class="audio-card__play-btn"
          :aria-label="isPlaying ? $t('audio.pause') : $t('audio.play')"
          @click.stop="togglePlay"
        >
          <SIcon :icon="isPlaying ? studioIcons.pause : studioIcons.play" />
        </SButton>
        <div v-else class="audio-card__icon-wrap">
          <SIcon :icon="studioIcons.musicalNote" class="audio-card__icon" />
        </div>
      </div>
      <div class="audio-card__info">
        <div class="audio-card__title">
          {{ audio.name }}
        </div>
        <p v-if="audio.description" class="audio-card__desc">
          {{ audio.description }}
        </p>
      </div>
      <span v-if="formattedDuration" class="audio-card__duration">
        {{ formattedDuration }}
      </span>
      <SButton
        v-if="audio.assetId"
        variant="icon"
        size="sm"
        :disabled="isPublishing"
        :aria-label="$t('assetStorage.publish')"
        @click.stop="$emit('publish', audio)"
      >
        <SIcon :icon="studioIcons.cloudUpload" />
      </SButton>
    </div>

    <!-- Progress bar -->
    <div v-if="isPlaying || currentTime > 0" class="audio-card__progress" @click.stop>
      <input
        type="range"
        class="audio-card__slider"
        :min="0"
        :max="duration || 0"
        :value="currentTime"
        step="0.1"
        @input="onSeek"
      >
    </div>

    <div v-if="audio.tags?.length || audio.linkedScenes?.length || audio.linkedChapters?.length" class="audio-card__content">
      <div class="audio-card__meta">
        <span v-for="tag in (audio.tags || []).slice(0, 3)" :key="tag" class="audio-card__tag">
          {{ tag }}
        </span>
        <span v-if="audio.linkedScenes?.length" class="audio-card__link">
          <SIcon :icon="studioIcons.film" /> {{ audio.linkedScenes.length }}
        </span>
        <span v-if="audio.linkedChapters?.length" class="audio-card__link">
          <SIcon :icon="studioIcons.book" /> {{ audio.linkedChapters.length }}
        </span>
      </div>
    </div>

    <!-- Hidden audio element -->
    <audio
      v-if="blobUrl"
      ref="audioEl"
      :src="blobUrl"
      preload="metadata"
      @play="isPlaying = true"
      @pause="isPlaying = false"
      @timeupdate="onTimeUpdate"
      @loadedmetadata="onLoadedMetadata"
      @ended="onEnded"
    />
  </SCard>
</template>

<style scoped>
.audio-card.s-card {
  margin: 0;
  padding: 0;
}

.audio-card__header {
  display: flex;
  align-items: center;
  gap: var(--adv-space-sm);
  padding: 12px;
}

.audio-card__play-area {
  flex-shrink: 0;
}

.audio-card__play-btn {
  width: 40px;
  height: 40px;
  border-radius: var(--adv-radius-full);
  color: var(--adv-primary);
  font-size: var(--adv-font-subtitle);
}

.audio-card__icon-wrap {
  width: 40px;
  height: 40px;
  border-radius: var(--adv-radius-md);
  background: var(--adv-primary-light);
  display: flex;
  align-items: center;
  justify-content: center;
}

.audio-card__icon {
  font-size: var(--adv-font-subtitle);
  color: var(--adv-primary);
}

.audio-card__info {
  flex: 1;
  min-width: 0;
}

.audio-card__title {
  font-size: var(--adv-font-body);
  font-weight: 600;
  color: var(--adv-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.audio-card__desc {
  font-size: var(--adv-font-caption);
  color: var(--adv-text-secondary);
  margin: 2px 0 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.audio-card__duration {
  font-size: var(--adv-font-caption);
  color: var(--adv-text-tertiary);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.audio-card__progress {
  padding: 0 12px 8px;
}

.audio-card__slider {
  width: 100%;
  height: 4px;
  appearance: none;
  background: var(--adv-border-subtle);
  border-radius: 2px;
  outline: none;
  cursor: pointer;
}

.audio-card__slider::-webkit-slider-thumb {
  appearance: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--adv-primary);
  cursor: pointer;
}

.audio-card__content {
  padding: 0 12px 12px;
}

.audio-card__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}

.audio-card__tag {
  font-size: var(--adv-font-caption);
  line-height: 1;
  padding: 2px 7px;
  border-radius: var(--adv-radius-full);
  background: rgba(var(--adv-primary-rgb), 0.08);
  color: var(--adv-primary);
  white-space: nowrap;
}

.audio-card__link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: var(--adv-font-caption);
  color: var(--adv-text-tertiary);
  white-space: nowrap;
}
</style>
