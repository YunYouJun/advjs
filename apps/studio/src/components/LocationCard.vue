<script setup lang="ts">
import type { LocationInfo } from '../composables/useProjectContent'
import { computed } from 'vue'
import { studioIcons } from './ui/icons'
import SCard from './ui/SCard.vue'
import SIcon from './ui/SIcon.vue'

const props = defineProps<{
  location: LocationInfo
}>()

defineEmits<{
  click: [location: LocationInfo]
}>()

const typeIcon = computed(() => {
  switch (props.location.type) {
    case 'indoor': return studioIcons.business
    case 'outdoor': return studioIcons.leaf
    case 'virtual': return studioIcons.prism
    default: return studioIcons.location
  }
})
</script>

<template>
  <SCard class="location-card" padding="md" interactive @click="$emit('click', location)">
    <div class="location-card__header">
      <h3 class="location-card__title">
        <SIcon :icon="typeIcon" class="location-card__icon" />
        <span>{{ location.name }}</span>
      </h3>
    </div>
    <div class="location-card__content">
      <p v-if="location.description" class="location-card__desc">
        {{ location.description }}
      </p>
      <p v-else class="location-card__file">
        {{ location.file }}
      </p>
      <div v-if="location.tags?.length" class="location-card__tags">
        <span v-for="tag in location.tags.slice(0, 3)" :key="tag" class="location-card__tag">
          {{ tag }}
        </span>
      </div>
      <div v-if="location.linkedScenes?.length" class="location-card__meta">
        {{ $t('locations.linkedScenesCount', { count: location.linkedScenes.length }) }}
      </div>
    </div>
  </SCard>
</template>

<style scoped>
.location-card {
  margin: 0;
  overflow: hidden;
}

.location-card__header {
  margin-bottom: var(--adv-space-sm);
}

.location-card__title {
  display: flex;
  align-items: center;
  gap: var(--adv-space-sm);
  margin: 0;
  font-size: var(--adv-font-body);
  font-weight: 600;
  color: var(--adv-text-primary);
}

.location-card__icon {
  flex-shrink: 0;
  color: var(--adv-success);
}

.location-card__desc {
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-secondary);
  line-height: 1.5;
  margin: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.location-card__file {
  font-size: var(--adv-font-caption);
  color: var(--adv-text-tertiary);
  margin: 0;
}

.location-card__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: var(--adv-space-xs);
}

.location-card__tag {
  font-size: var(--adv-font-caption);
  line-height: 1;
  padding: 2px 7px;
  border-radius: var(--adv-radius-full);
  background: var(--adv-success-light);
  color: var(--adv-success-text);
  white-space: nowrap;
}

.location-card__meta {
  font-size: var(--adv-font-caption);
  color: var(--adv-text-tertiary);
  margin-top: var(--adv-space-xs);
}
</style>
