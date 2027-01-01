<script setup lang="ts">
import { useHomeCopy } from '../../composables/home'

withDefaults(defineProps<{
  failed: boolean
  active?: boolean
  loadingText?: string
  retryText?: string
}>(), { active: true })
defineEmits<{ retry: [] }>()
const t = useHomeCopy()
</script>

<template>
  <div class="loading" :class="{ 'is-paused': !active }" role="status">
    <button v-if="failed" type="button" class="h-link" @click="$emit('retry')">
      {{ retryText ?? t.script.retrySource }}
    </button>
    <span v-else>{{ loadingText ?? t.script.loadingSource }}</span>
  </div>
</template>

<style scoped>
.loading {
  min-height: 240px;
  padding: 18px;
  color: var(--h-mist-2);
  font: 13px var(--h-mono);
}

@media (prefers-reduced-motion: no-preference) {
  .loading span::before {
    content: '';
    display: inline-block;
    width: 12px;
    height: 12px;
    margin-right: 8px;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    vertical-align: middle;
    animation: spin 0.8s linear infinite;
  }

  .loading.is-paused span::before {
    animation-play-state: paused;
  }
}

@keyframes spin {
  to {
    transform: rotate(1turn);
  }
}
</style>
