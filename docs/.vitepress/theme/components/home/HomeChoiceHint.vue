<script setup lang="ts">
import type { PlayerChoice } from '../../composables/player'
import { useHomeCopy } from '../../composables/home'
import { usePlayer } from '../../composables/player'

defineProps<{ choice: PlayerChoice }>()
const { xrayActive } = usePlayer()
const t = useHomeCopy()
</script>

<template>
  <span v-if="xrayActive" class="h-insight">
    <span v-if="choice.when">when {{ choice.when }} {{ choice.locked ? '×' : '✓' }} · </span>
    {{ choice.open ? t.ui.nextStop : choice.target }}
    <span v-for="effect in choice.effects" :key="effect"> · {{ effect }}</span>
  </span>
  <span v-else-if="choice.locked" class="locked">{{ t.script.locked }}</span>
</template>

<style scoped>
.h-insight,
.locked {
  display: block;
  width: fit-content;
  max-width: 100%;
  font-size: 11px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
</style>
