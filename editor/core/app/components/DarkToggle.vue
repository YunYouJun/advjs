<script setup lang="ts">
import AGUIIconButton from '@advjs/gui/components/button/AGUIIconButton.vue'

const color = useColorMode()

useHead({
  meta: [{
    id: 'theme-color',
    name: 'theme-color',
    content: () => color.value === 'dark' ? '#222222' : '#ffffff',
  }],
})

const label = computed(() => color.value === 'dark' ? 'Switch to light mode' : 'Switch to dark mode')
const icon = computed(() => color.value === 'dark' ? 'i-carbon-moon' : 'i-carbon-sun')

function toggleDark() {
  color.preference = color.value === 'dark' ? 'light' : 'dark'
}
</script>

<template>
  <AGUIIconButton
    :title="label"
    :icon="icon"
    @click="toggleDark"
  />
</template>
