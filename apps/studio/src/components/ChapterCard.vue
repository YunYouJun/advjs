<script setup lang="ts">
import type { ChapterInfo } from '../composables/useProjectContent'
import { studioIcons } from './ui/icons'
import SButton from './ui/SButton.vue'
import SCard from './ui/SCard.vue'
import SIcon from './ui/SIcon.vue'

defineProps<{
  chapter: ChapterInfo
}>()

defineEmits<{
  edit: [file: string]
  play: [file: string]
}>()
</script>

<template>
  <SCard class="chapter-card" padding="md">
    <div class="chapter-card__header">
      <h3 class="chapter-card__title">
        <SIcon :icon="studioIcons.documentText" class="chapter-card__icon" />
        <span>{{ chapter.name }}</span>
      </h3>
    </div>
    <div class="chapter-card__content">
      <p v-if="chapter.preview" class="chapter-card__preview">
        {{ chapter.preview }}
      </p>
      <span v-else class="chapter-card__empty">
        ---
      </span>
      <div class="chapter-card__actions">
        <SButton size="sm" variant="outline" @click.stop="$emit('edit', chapter.file)">
          {{ $t('preview.edit') }}
        </SButton>
        <SButton size="sm" variant="primary" @click.stop="$emit('play', chapter.file)">
          <SIcon :icon="studioIcons.play" />
          {{ $t('preview.title') }}
        </SButton>
      </div>
    </div>
  </SCard>
</template>

<style scoped>
.chapter-card {
  margin: 0;
}

.chapter-card__header {
  margin-bottom: var(--adv-space-sm);
}

.chapter-card__title {
  display: flex;
  align-items: center;
  gap: var(--adv-space-sm);
  margin: 0;
  font-size: var(--adv-font-body);
  font-weight: 600;
  color: var(--adv-text-primary);
}

.chapter-card__icon {
  flex-shrink: 0;
  color: var(--adv-primary);
}

.chapter-card__preview {
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-secondary);
  line-height: 1.5;
  margin: 0 0 var(--adv-space-sm);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.chapter-card__empty {
  display: block;
  margin-bottom: var(--adv-space-sm);
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-tertiary);
}

.chapter-card__actions {
  display: flex;
  gap: var(--adv-space-xs);
  justify-content: flex-end;
}
</style>
