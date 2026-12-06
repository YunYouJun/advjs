<script setup lang="ts">
import { useRouter } from 'vue-router'
import { studioIcons } from './icons'
import SIcon from './SIcon.vue'

const props = withDefaults(defineProps<{
  defaultHref?: string
  text?: string
}>(), {
  defaultHref: '/tabs/workspace',
  text: '',
})

const router = useRouter()

function goBack() {
  if (window.history.length > 1 && window.history.state?.back) {
    router?.back()
  }
  else {
    void router?.push(props.defaultHref)
  }
}
</script>

<template>
  <button
    type="button"
    class="s-back-button"
    :aria-label="text || 'Back'"
    @click="goBack"
  >
    <SIcon :icon="studioIcons.arrowBack" class="s-back-button__icon" />
    <span v-if="text" class="s-back-button__text">{{ text }}</span>
  </button>
</template>

<style scoped>
.s-back-button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 36px;
  min-height: 36px;
  padding: 6px 8px;
  border: none;
  border-radius: var(--adv-radius-sm);
  background: transparent;
  color: var(--adv-primary);
  font-family: inherit;
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: background var(--adv-duration-fast) var(--adv-ease-default);
}

.s-back-button:hover {
  background: var(--adv-surface-elevated);
}

.s-back-button:active {
  transform: scale(0.96);
}

.s-back-button__icon {
  font-size: 20px;
}

.s-back-button__text {
  white-space: nowrap;
}
</style>
