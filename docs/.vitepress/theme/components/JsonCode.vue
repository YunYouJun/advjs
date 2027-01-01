<script setup lang="ts">
import { computed } from 'vue'
import { formatJsonTokens } from '../utils/json-tokens'

const props = withDefaults(defineProps<{
  value: unknown
  space?: number
}>(), {
  space: 2,
})

const lines = computed(() => formatJsonTokens(props.value, props.space))
</script>

<template>
  <pre class="adv-json-code"><code><span v-for="(line, i) in lines" :key="i" class="adv-json-line"><span v-for="(tok, j) in line" :key="j" :class="tok.kind && `t-${tok.kind}`">{{ tok.text }}</span><template v-if="i < lines.length - 1">{{ '\n' }}</template></span></code></pre>
</template>

<style scoped>
.adv-json-code {
  --json-punct: #5a687c;
  --json-key: #0550ae;
  --json-str: #0f6d5c;
  --json-num: #b45309;
  --json-bool: #7c3aed;
  --json-null: #5a687c;
  margin: 0;
  padding: 16px 18px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  color: var(--vp-c-text-1);
  background: var(--vp-code-block-bg);
  font: 13.5px/1.65 var(--vp-font-family-mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.dark .adv-json-code {
  --json-punct: #8b9ec4;
  --json-key: #7cc4ff;
  --json-str: #8ee3c8;
  --json-num: #ffc46b;
  --json-bool: #c4b5fd;
  --json-null: #94a3b8;
}

.adv-json-code code {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
}

.t-muted {
  color: var(--json-punct);
}

.t-key {
  color: var(--json-key);
}

.t-str {
  color: var(--json-str);
}

.t-num {
  color: var(--json-num);
}

.t-bool {
  color: var(--json-bool);
}

.t-null {
  color: var(--json-null);
  font-style: italic;
}
</style>
