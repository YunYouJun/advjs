<script lang="ts" setup>
import { useI18n } from 'vue-i18n'
import { useGameStore } from '../../stores'

const gameStore = useGameStore()
const { t } = useI18n()
</script>

<template>
  <Transition name="fade">
    <div
      v-if="gameStore.isLoading"
      w="full"
      class="text-white bg-black/80 size-full"
      flex="~"
      justify="center"
      items="center"
      z="99999"
      role="status"
      :aria-label="t('save.loading')"
    >
      <div i-svg-spinners:blocks-shuffle-2 class="text-8xl" aria-hidden="true" />
    </div>
  </Transition>
</template>
