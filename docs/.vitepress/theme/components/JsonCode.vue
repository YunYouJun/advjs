<script setup lang="ts">
import { computed } from 'vue'
import { formatJsonTokens, topLevelJsonKey } from '../utils/json-tokens'

const props = withDefaults(defineProps<{
  value: unknown
  space?: number
  plain?: boolean
  highlightKeys?: ReadonlySet<string> | readonly string[]
}>(), {
  space: 2,
  plain: false,
})

const changedKeys = computed(() => {
  if (!props.highlightKeys)
    return undefined
  return props.highlightKeys instanceof Set ? props.highlightKeys : new Set(props.highlightKeys)
})

const lines = computed(() => {
  const indent = ' '.repeat(props.space)
  const keys = changedKeys.value
  return formatJsonTokens(props.value, props.space).map((tokens) => {
    const key = keys?.size ? topLevelJsonKey(tokens, indent) : undefined
    return { tokens, changed: !!key && keys!.has(key) }
  })
})
</script>

<template>
  <pre class="adv-json-code" :class="{ 'is-plain': plain }"><code><span v-for="(line, i) in lines" :key="i" class="adv-json-line" :class="{ 'is-changed': line.changed }"><span v-for="(tok, j) in line.tokens" :key="j" :class="tok.kind && `t-${tok.kind}`">{{ tok.text }}</span><template v-if="i < lines.length - 1">{{ '\n' }}</template></span></code></pre>
</template>

<style scoped>
.adv-json-code {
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

.adv-json-code.is-plain {
  padding: 0;
  border: 0;
  border-radius: 0;
  color: inherit;
  background: transparent;
}

.adv-json-code code {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
}

.adv-json-line {
  border-radius: 3px;
  transition: background-color 0.35s ease;
}

.adv-json-line.is-changed {
  padding-inline: 4px;
  margin-inline: -4px;
  background: var(--adv-json-changed-bg, rgba(255, 196, 107, 0.16));
}

.t-muted {
  color: var(--adv-json-punct, #5a687c);
}

.t-key {
  color: var(--adv-json-key, #0550ae);
}

.t-str {
  color: var(--adv-json-str, #0f6d5c);
}

.t-num {
  color: var(--adv-json-num, #b45309);
}

.t-bool {
  color: var(--adv-json-bool, #7c3aed);
}

.t-null {
  color: var(--adv-json-null, #5a687c);
  font-style: italic;
}
</style>
