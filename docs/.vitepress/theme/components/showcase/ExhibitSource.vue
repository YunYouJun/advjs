<script setup lang="ts">
import type { ExhibitView } from '../../composables/exhibit'
import { computed, onMounted, ref, watch } from 'vue'
import { runtimeAddressKey } from '../../../../../packages/core/src/runtime/headless'
import palette from '../../../../../packages/parser/syntaxes/adv.palette.json'
import { data } from './stories.data'

const props = defineProps<{ view: ExhibitView }>()
const sources = computed(() => data[props.view.script.program.id])
const cursor = computed(() => props.view.script.nodes[runtimeAddressKey(props.view.state.cursor)])
const speech = computed(() => props.view.script.nodes[props.view.lineKey])
const selected = ref<string>()
const file = computed(() => selected.value ?? speech.value?.file ?? cursor.value?.file ?? Object.keys(sources.value)[0])
const highlighted = computed(() => new Set([speech.value, cursor.value].flatMap(node => node?.file === file.value ? node.lines : [])))
const colors: Record<string, string> = { ...palette.palettes.dark, heading: '#fff', muted: '#95abd0', key: '#b9cfeb', str: '#ead6a8', num: '#ffc46b' }

const code = ref<HTMLElement>()
function reveal() {
  const first = code.value?.querySelector<HTMLElement>('.lit')
  if (code.value)
    code.value.scrollTop = first ? first.offsetTop - 45 : 0
}

onMounted(reveal)
watch([file, highlighted], reveal, { flush: 'post' })
</script>

<template>
  <div class="source">
    <div class="files" role="group" aria-label="AdvScript">
      <button v-for="path in Object.keys(sources).sort()" :key="path" type="button" :aria-pressed="file === path" :title="path" @click="selected = path">
        {{ path.split('/').at(-1) }}
      </button>
    </div>
    <div ref="code" class="code" tabindex="0" :aria-label="file">
      <div v-for="(tokens, i) in sources[file]" :key="i" class="row" :class="{ lit: highlighted.has(i + 1) }" :aria-current="highlighted.has(i + 1) ? 'step' : undefined">
        <span aria-hidden="true" class="num">{{ i + 1 }}</span>
        <span><span v-for="(token, j) in tokens" :key="j" :style="{ color: colors[token.role ?? ''] }">{{ token.text }}</span></span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.source {
  font: 13px/1.75 var(--vp-font-family-mono);
  color: #e2e7f0;
  background: #121b2b;
}

.files {
  display: flex;
  flex-wrap: wrap;
  border-bottom: 1px solid #374253;
}

.files button {
  padding: 10px 14px;
  color: #b5c4d8;
}

.files button[aria-pressed='true'] {
  color: white;
  box-shadow: inset 0 -2px #ffc46b;
}

.code {
  position: relative;
  max-height: min(60vh, 480px);
  overflow: auto;
  padding-block: 14px;
}

.row {
  display: grid;
  grid-template-columns: 3.5em minmax(0, 1fr);
  padding-right: 12px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.num {
  color: #9facbc;
  text-align: right;
  padding-right: 1em;
  user-select: none;
}

.lit {
  background: #ffffff0e;
  box-shadow: inset 2px 0 #ffc46b;
}
</style>
