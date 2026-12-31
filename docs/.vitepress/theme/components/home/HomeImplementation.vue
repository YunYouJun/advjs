<script setup lang="ts">
import { onMounted, ref } from 'vue'
import HomeSourceLoading from './HomeSourceLoading.vue'

const props = defineProps<{ path: string, load: () => Promise<string> }>()
const code = ref<string>()
const failed = ref(false)

async function read() {
  failed.value = false
  try {
    const [source, { highlightImplementation }] = await Promise.all([props.load(), import('./data/highlight-implementation')])
    code.value = await highlightImplementation(source, props.path)
  }
  catch (error) {
    console.warn('[home] highlight failed', error)
    failed.value = true
  }
}

// The explorer keys this view by path, so a late response cannot replace a newer file.
onMounted(read)
</script>

<template>
  <div class="implementation" role="region" :aria-busy="!failed && code === undefined">
    <!-- Shiki escapes the source text and supplies the token styles. -->
    <div v-if="code" v-html="code" />
    <HomeSourceLoading v-else :failed="failed" @retry="read" />
  </div>
</template>

<style scoped>
.implementation {
  min-width: 0;
  max-height: 70svh;
  padding: 12px 16px;
  overflow: auto;
  scrollbar-width: thin;
  font: 13px/22px var(--h-mono);
}

@media (min-width: 640px) {
  .implementation {
    min-height: 0;
    max-height: none;
  }
}

.implementation :deep(pre),
.implementation :deep(code) {
  margin: 0;
  padding: 0;
  font: inherit;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: inherit;
  background: transparent !important;
}
</style>
