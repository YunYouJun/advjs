<script setup lang="ts">
import type { AdvCharacter } from '@advjs/types'
import type { MarketDuration, MarketGenre, MarketStyle } from '../../utils/marketTaxonomy'
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  deriveDuration,
  MARKET_DURATIONS,
  MARKET_GENRES,
  MARKET_STYLES,
} from '../../utils/marketTaxonomy'
import { studioIcons } from '../ui/icons'
import SButton from '../ui/SButton.vue'
import SContent from '../ui/SContent.vue'
import SHeader from '../ui/SHeader.vue'
import SIcon from '../ui/SIcon.vue'
import SInput from '../ui/SInput.vue'
import SModal from '../ui/SModal.vue'
import SSpinner from '../ui/SSpinner.vue'
import SToolbar from '../ui/SToolbar.vue'

const props = defineProps<{
  isOpen: boolean
  projectName: string
  description?: string
  chapterCount: number
  characters: AdvCharacter[]
  worldMd?: string
  isPublishing: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'publish', payload: {
    tags: string[]
    genre?: MarketGenre
    style?: MarketStyle
    duration: MarketDuration
  }): void
}>()

const { t } = useI18n()

const tags = ref<string[]>([])
const tagInput = ref('')
const genre = ref<MarketGenre | undefined>(undefined)
const style = ref<MarketStyle | undefined>(undefined)
const duration = ref<MarketDuration>('short')

// Reset the form each time the modal opens so a re-publish starts clean and
// duration reflects the current chapter count.
watch(() => props.isOpen, (open) => {
  if (open) {
    tags.value = []
    tagInput.value = ''
    genre.value = undefined
    style.value = undefined
    duration.value = deriveDuration(props.chapterCount)
  }
})

function addTag() {
  const raw = tagInput.value.trim().replace(/^#+/, '').slice(0, 16).trim()
  tagInput.value = ''
  if (!raw)
    return
  if (tags.value.some(t => t.toLowerCase() === raw.toLowerCase()))
    return
  if (tags.value.length >= 8)
    return
  tags.value.push(raw)
}

function removeTag(tag: string) {
  tags.value = tags.value.filter(t => t !== tag)
}

function toggleGenre(id: MarketGenre) {
  genre.value = genre.value === id ? undefined : id
}

function toggleStyle(id: MarketStyle) {
  style.value = style.value === id ? undefined : id
}

function handlePublish() {
  emit('publish', {
    tags: tags.value,
    genre: genre.value,
    style: style.value,
    duration: duration.value,
  })
}
</script>

<template>
  <SModal
    :open="isOpen"
    :title="t('marketplace.publishTitle')"
    size="md"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <SHeader bordered>
      <SToolbar :title="t('marketplace.publishTitle')">
        <template #end>
          <SButton variant="icon" size="sm" class="pub-close-btn" :aria-label="t('common.close')" @click="emit('close')">
            <SIcon :icon="studioIcons.close" />
          </SButton>
        </template>
      </SToolbar>
    </SHeader>

    <SContent padded>
      <div class="pub-form">
        <p class="pub-project">
          {{ projectName }}
        </p>

        <!-- Genre -->
        <section class="pub-section">
          <h4 class="pub-label">
            {{ t('marketplace.genreLabel') }}
          </h4>
          <div class="pub-chips">
            <button
              v-for="opt in MARKET_GENRES"
              :key="opt.id"
              type="button"
              class="pub-chip"
              :class="{ 'pub-chip--active': genre === opt.id }"
              :aria-pressed="genre === opt.id"
              @click="toggleGenre(opt.id)"
            >
              {{ opt.icon }} {{ t(opt.labelKey) }}
            </button>
          </div>
        </section>

        <!-- Style -->
        <section class="pub-section">
          <h4 class="pub-label">
            {{ t('marketplace.styleLabel') }}
          </h4>
          <div class="pub-chips">
            <button
              v-for="opt in MARKET_STYLES"
              :key="opt.id"
              type="button"
              class="pub-chip"
              :class="{ 'pub-chip--active': style === opt.id }"
              :aria-pressed="style === opt.id"
              @click="toggleStyle(opt.id)"
            >
              {{ opt.icon }} {{ t(opt.labelKey) }}
            </button>
          </div>
        </section>

        <!-- Duration -->
        <section class="pub-section">
          <h4 class="pub-label">
            {{ t('marketplace.durationLabel') }}
          </h4>
          <div class="pub-chips">
            <button
              v-for="opt in MARKET_DURATIONS"
              :key="opt.id"
              type="button"
              class="pub-chip"
              :class="{ 'pub-chip--active': duration === opt.id }"
              :aria-pressed="duration === opt.id"
              @click="duration = opt.id"
            >
              {{ opt.icon }} {{ t(opt.labelKey) }}
            </button>
          </div>
        </section>

        <!-- Free-form tags -->
        <section class="pub-section">
          <h4 class="pub-label">
            {{ t('marketplace.tagsLabel') }}
          </h4>
          <div v-if="tags.length" class="pub-chips">
            <button
              v-for="tag in tags"
              :key="tag"
              type="button"
              class="pub-chip pub-chip--tag"
              @click="removeTag(tag)"
            >
              <span>{{ tag }}</span>
              <SIcon :icon="studioIcons.close" />
            </button>
          </div>
          <SInput
            v-model="tagInput"
            class="pub-tag-input"
            size="sm"
            :placeholder="t('marketplace.tagPlaceholder')"
            @keyup.enter="addTag"
          />
        </section>

        <SButton
          variant="primary"
          size="lg"
          block
          class="pub-submit"
          :disabled="isPublishing"
          @click="handlePublish"
        >
          <SSpinner v-if="isPublishing" size="sm" />
          <span v-else>{{ t('marketplace.publish') }}</span>
        </SButton>
      </div>
    </SContent>
  </SModal>
</template>

<style scoped>
.pub-close-btn {
  font-size: var(--adv-font-subtitle);
  color: var(--adv-text-secondary);
}

.pub-form {
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-md);
}

.pub-project {
  font-size: var(--adv-font-subtitle);
  font-weight: 700;
  margin: 0;
  color: var(--adv-text-primary);
}

.pub-ai-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 10px 16px;
  border-radius: var(--adv-radius-md);
  border: 1.5px solid var(--adv-primary);
  background: transparent;
  color: var(--adv-primary);
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  cursor: pointer;
}

.pub-ai-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.pub-section {
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-xs);
}

.pub-label {
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  margin: 0;
  color: var(--adv-text-secondary);
}

.pub-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pub-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  padding: 5px 12px;
  border: 1px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-full);
  background: var(--adv-surface-elevated);
  color: var(--adv-text-secondary);
  font-family: inherit;
  font-size: var(--adv-font-body-sm);
  font-weight: 500;
  cursor: pointer;
  transition:
    background var(--adv-duration-fast) var(--adv-ease-default),
    border-color var(--adv-duration-fast) var(--adv-ease-default),
    color var(--adv-duration-fast) var(--adv-ease-default);
}

.pub-chip--active {
  border-color: var(--adv-primary);
  background: var(--adv-primary-light);
  color: var(--adv-primary);
  font-weight: 600;
}

.pub-chip--tag {
  background: var(--adv-surface-elevated);
  color: var(--adv-text-primary);
}

.pub-tag-input {
  width: 100%;
  font-size: var(--adv-font-body-sm);
}

.pub-submit {
  margin-top: var(--adv-space-sm);
  border-radius: var(--adv-radius-lg);
}
</style>
