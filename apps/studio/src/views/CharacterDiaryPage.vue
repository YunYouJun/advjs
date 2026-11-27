<script setup lang="ts">
import {
  alertController,
} from '@ionic/vue'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import LayoutPage from '../components/common/LayoutPage.vue'
import DiaryEntryContent from '../components/DiaryEntryContent.vue'
import { useProjectContent } from '../composables/useProjectContent'
import { useCharacterDiaryStore } from '../stores/useCharacterDiaryStore'

const { t } = useI18n()
const route = useRoute()
const diaryStore = useCharacterDiaryStore()
const { characters } = useProjectContent()

const characterId = computed(() => route.params.characterId as string)
const characterName = computed(() => characters.value.find(c => c.id === characterId.value)?.name || characterId.value)
const diaryEntries = computed(() => [...diaryStore.getDiaries(characterId.value)].reverse())

async function confirmDelete(diaryId: string) {
  const alert = await alertController.create({
    header: t('common.confirm'),
    message: t('world.diaryDeleteConfirm'),
    buttons: [
      { text: t('common.cancel'), role: 'cancel' },
      {
        text: t('common.delete'),
        role: 'destructive',
        handler: () => diaryStore.deleteDiary(characterId.value, diaryId),
      },
    ],
  })
  await alert.present()
}
</script>

<template>
  <LayoutPage :title="t('characters.diaryTitle', { name: characterName })" show-back-button :default-href="`/tabs/world/info/${characterId}`">
    <!-- Diary list -->
    <div v-if="diaryEntries.length > 0" class="diary-list">
      <div
        v-for="entry in diaryEntries"
        :key="entry.id"
        class="diary-item"
      >
        <div class="diary-item__header">
          <span class="diary-item__date">
            📅 {{ entry.date }}
          </span>
          <span class="diary-item__period">
            {{ t(`world.period_${entry.period}`, entry.period) }}
          </span>
          <span v-if="entry.mood" class="diary-item__mood">
            {{ entry.mood }}
          </span>
          <button type="button" class="diary-item__delete" @click="confirmDelete(entry.id)">
            ×
          </button>
        </div>
        <div class="diary-item__content">
          <DiaryEntryContent :content="entry.content" :max-length="200" />
        </div>
      </div>
    </div>

    <!-- Empty state -->
    <div v-else class="diary-empty">
      <div class="diary-empty__icon">
        📓
      </div>
      <p class="diary-empty__title">
        {{ t('characters.diaryEmpty') }}
      </p>
      <p class="diary-empty__hint">
        {{ t('characters.diaryEmptyHint') }}
      </p>
    </div>
  </LayoutPage>
</template>

<style scoped>
.diary-list {
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-sm, 8px);
  padding: var(--adv-space-md, 16px);
}

.diary-item {
  background: var(--adv-surface-card);
  border: 1px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-lg, 16px);
  padding: var(--adv-space-md, 16px);
  box-shadow: var(--adv-shadow-subtle);
}

.diary-item__header {
  display: flex;
  align-items: center;
  gap: var(--adv-space-sm, 8px);
  margin-bottom: var(--adv-space-sm, 8px);
}

.diary-item__date {
  font-size: var(--adv-font-body-sm, 13px);
  font-weight: 600;
  color: var(--adv-text-primary);
}

.diary-item__period {
  font-size: var(--adv-font-caption, 11px);
  color: var(--adv-text-tertiary);
}

.diary-item__mood {
  font-size: var(--adv-font-caption, 11px);
  color: var(--adv-primary);
  background: var(--adv-primary-light);
  padding: 1px 8px;
  border-radius: var(--adv-radius-full);
}

.diary-item__delete {
  margin-left: auto;
  border: none;
  background: none;
  color: var(--adv-text-tertiary);
  cursor: pointer;
  font-size: var(--adv-font-subtitle);
  line-height: 1;
  padding: 0 4px;
}

.diary-item__delete:hover {
  color: var(--adv-danger);
}

.diary-item__content {
  font-size: var(--adv-font-body-sm, 13px);
  color: var(--adv-text-secondary);
  line-height: 1.7;
}

/* Empty state */
.diary-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--adv-space-xl, 48px) var(--adv-space-md, 16px);
  text-align: center;
  gap: var(--adv-space-sm, 8px);
}

.diary-empty__icon {
  font-size: var(--adv-font-display-xl);
  opacity: 0.6;
}

.diary-empty__title {
  font-size: var(--adv-font-body, 15px);
  color: var(--adv-text-primary);
  margin: 0;
  font-weight: 600;
}

.diary-empty__hint {
  font-size: var(--adv-font-body-sm, 13px);
  color: var(--adv-text-tertiary);
  margin: 0;
  max-width: 280px;
}
</style>
