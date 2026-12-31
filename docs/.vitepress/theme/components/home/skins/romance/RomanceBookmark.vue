<script setup lang="ts">
import AdvGlossaryContent from '@advjs/client/components/ui/AdvGlossaryContent'
import { glossaryReferences } from '@advjs/client/utils/glossary'
import { usePlayer } from '../../../../composables/player'

const { program } = usePlayer()
const line = Object.values(program.value.chapters.library.nodes).find(node => node.data?.glossary)
const text = String(line?.data?.text ?? '')
const [term] = glossaryReferences(line?.data?.glossary, text)
</script>

<template>
  <article v-if="term" class="bookmark">
    <p>{{ text.replace(term.label, '') }}</p>
    <AdvGlossaryContent :content="term.definitionContent" :text="term.definition" />
    <small>林夏 · 18:00</small>
  </article>
</template>

<style scoped>
.bookmark {
  padding: 16px 20px;
  font-family: var(--h-story);
  background: #fff1d1;
  color: #58382d;
  border-left: 4px solid #cf6469;
}
.bookmark :deep(strong) {
  color: #9c3744;
}
.bookmark :deep(em) {
  display: block;
  font-style: italic;
  margin-block: 10px;
}
</style>
