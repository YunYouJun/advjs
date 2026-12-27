<script setup lang="ts">
import type { SceneInfo } from '../composables/useProjectContent'
import { computed, onUnmounted, ref, watch } from 'vue'
import { useProjectContent } from '../composables/useProjectContent'
import { loadStudioAssetCatalog } from '../utils/projectAssets'
import { studioIcons } from './ui/icons'
import SButton from './ui/SButton.vue'
import SCard from './ui/SCard.vue'
import SIcon from './ui/SIcon.vue'

const props = defineProps<{
  scene: SceneInfo
  isPublishing?: boolean
  privateFiles?: boolean
}>()

defineEmits<{
  click: [scene: SceneInfo]
  publish: [scene: SceneInfo]
  preview: [scene: SceneInfo]
}>()

const thumbnailUrl = ref<string | null>(null)
let disposeCatalog: (() => void) | undefined

const isRemoteUrl = computed(() => {
  const src = props.scene.src
  if (!src)
    return false
  return src.startsWith('http://') || src.startsWith('https://') || src.startsWith('data:') || src.startsWith('blob:')
})

const displayUrl = computed(() => {
  if (isRemoteUrl.value)
    return props.scene.src!
  return thumbnailUrl.value
})

// Load local image as blob URL when src is a relative path
watch(() => [props.scene.src, props.scene.assetId] as const, async ([src, assetId]) => {
  // Revoke previous blob URL
  if (thumbnailUrl.value) {
    URL.revokeObjectURL(thumbnailUrl.value)
    thumbnailUrl.value = null
  }
  disposeCatalog?.()
  disposeCatalog = undefined

  const { getFs } = useProjectContent()
  const fs = getFs()
  if (assetId && fs) {
    try {
      const catalog = await loadStudioAssetCatalog(fs)
      if (catalog) {
        thumbnailUrl.value = (await catalog.resolve(assetId)).src
        disposeCatalog = () => catalog.dispose()
        return
      }
    }
    catch { /* fall through to legacy src */ }
  }

  if (!src || isRemoteUrl.value)
    return

  if (!fs)
    return

  try {
    // Try relative to project root, or relative to adv/scenes/
    const paths = [src, `adv/scenes/${src}`]
    for (const path of paths) {
      try {
        thumbnailUrl.value = await fs.readBlobUrl(path)
        return
      }
      catch { /* try next */ }
    }
  }
  catch { /* ignore */ }
}, { immediate: true })

onUnmounted(() => {
  disposeCatalog?.()
  if (thumbnailUrl.value)
    URL.revokeObjectURL(thumbnailUrl.value)
})
</script>

<template>
  <SCard class="scene-card" padding="sm" interactive @click="$emit('click', scene)">
    <!-- Thumbnail -->
    <div v-if="displayUrl" class="scene-card__thumb">
      <img :src="displayUrl" alt="" class="scene-card__img" loading="lazy">
    </div>

    <SButton
      v-if="scene.assetId && !privateFiles"
      class="scene-card__publish"
      variant="primary"
      size="sm"
      :disabled="isPublishing"
      :aria-label="$t('assetStorage.publish')"
      @click.stop="$emit('publish', scene)"
    >
      <SIcon :icon="studioIcons.cloudUpload" />
    </SButton>

    <div class="scene-card__body">
      <h3 class="scene-card__title">
        <SIcon :icon="studioIcons.image" class="scene-card__icon" />
        <span>{{ scene.name }}</span>
      </h3>
      <p v-if="scene.description" class="scene-card__desc">
        {{ scene.description }}
      </p>
      <p v-else class="scene-card__file">
        {{ scene.file }}
      </p>
      <div v-if="privateFiles && scene.assetId && scene.type !== 'model'" class="scene-card__actions">
        <SButton variant="secondary" :disabled="isPublishing" @click.stop="$emit('publish', scene)">
          <SIcon :icon="studioIcons.cloudUpload" />
          {{ $t('assetStorage.upload') }}
        </SButton>
        <SButton variant="ghost" :disabled="isPublishing" @click.stop="$emit('preview', scene)">
          <SIcon :icon="studioIcons.eye" />
          {{ $t('assetStorage.preview') }}
        </SButton>
      </div>
      <div v-if="scene.tags?.length" class="scene-card__tags">
        <span v-for="tag in scene.tags.slice(0, 3)" :key="tag" class="scene-card__tag">
          {{ tag }}
        </span>
      </div>
    </div>
  </SCard>
</template>

<style scoped>
.scene-card.s-card {
  position: relative;
  margin: 0;
  padding: 0;
  overflow: hidden;
}

.scene-card__publish {
  position: absolute;
  z-index: 2;
  top: 8px;
  right: 8px;
  border-radius: var(--adv-radius-full);
  padding: 0 8px;
}

.scene-card__thumb {
  width: 100%;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: var(--adv-surface-elevated);
}

.scene-card__thumb--placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  border-bottom: 1px solid var(--adv-border-subtle);
}

.scene-card__img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.scene-card__body {
  padding: var(--adv-space-md);
}

.scene-card__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--adv-space-xs);
  margin-top: var(--adv-space-sm);
}

.scene-card__actions .s-button {
  min-height: 44px;
}

.scene-card__title {
  display: flex;
  align-items: center;
  gap: var(--adv-space-sm);
  margin: 0 0 var(--adv-space-xs);
  font-size: var(--adv-font-body);
  font-weight: 600;
  color: var(--adv-text-primary);
}

.scene-card__icon {
  flex-shrink: 0;
  color: var(--adv-info);
}

.scene-card__desc {
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-secondary);
  line-height: 1.5;
  margin: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.scene-card__file {
  font-size: var(--adv-font-caption);
  color: var(--adv-text-tertiary);
  margin: 0;
}

.scene-card__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: var(--adv-space-xs);
}

.scene-card__tag {
  font-size: var(--adv-font-caption);
  line-height: 1;
  padding: 2px 7px;
  border-radius: var(--adv-radius-full);
  background: rgba(var(--adv-primary-rgb), 0.08);
  color: var(--adv-primary);
  white-space: nowrap;
}
</style>
