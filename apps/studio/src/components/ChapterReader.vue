<script setup lang="ts">
import type { AdvAst } from '@advjs/types'
import { parseAst } from '@advjs/parser'
import { onMounted, ref } from 'vue'
import { studioIcons } from './ui/icons'
import SChip from './ui/SChip.vue'
import SIcon from './ui/SIcon.vue'

type Child = AdvAst.Child

const props = defineProps<{
  content: string
}>()

const nodes = ref<Child[]>([])
const parseError = ref('')

onMounted(async () => {
  try {
    const ast = await parseAst(props.content)
    nodes.value = ast.children
  }
  catch (e) {
    parseError.value = String(e)
  }
})

function getDialogText(node: Child): string {
  if (node.type === 'dialog' && 'children' in node) {
    return (node.children as Array<{ type: string, value?: string }>)
      .filter(c => c.type === 'text')
      .map(c => c.value || '')
      .join('')
  }
  return ''
}

function getNarrationText(node: Child): string {
  if (node.type === 'narration' && 'children' in node)
    return (node.children as string[]).join('\n')
  return ''
}
</script>

<template>
  <div class="chapter-reader">
    <div v-if="parseError" class="chapter-reader__error">
      Parse error: {{ parseError }}
    </div>

    <template v-for="(node, index) in nodes" :key="index">
      <!-- Narration (blockquote) -->
      <p
        v-if="node.type === 'narration'"
        class="chapter-reader__narration"
      >
        {{ getNarrationText(node) }}
      </p>

      <!-- Dialog -->
      <div v-else-if="node.type === 'dialog' && 'character' in node" class="chapter-reader__dialog">
        <SChip variant="primary" class="chapter-reader__character-chip">
          <SIcon :icon="studioIcons.person" />
          <span>{{ (node as any).character.name }}</span>
        </SChip>
        <span class="chapter-reader__dialog-text">
          {{ getDialogText(node) }}
        </span>
      </div>

      <!-- Paragraph with possible nested dialogs -->
      <template v-else-if="node.type === 'paragraph' && 'children' in node">
        <template v-for="(child, ci) in (node as any).children" :key="`p-${index}-${ci}`">
          <div v-if="child.type === 'dialog'" class="chapter-reader__dialog">
            <SChip variant="primary" class="chapter-reader__character-chip">
              <SIcon :icon="studioIcons.person" />
              <span>{{ child.character.name }}</span>
            </SChip>
            <span class="chapter-reader__dialog-text">
              {{ child.children?.filter((c: any) => c.type === 'text').map((c: any) => c.value).join('') }}
            </span>
          </div>
          <p
            v-else-if="child.type === 'text'"
            class="chapter-reader__text-note"
          >
            {{ child.value }}
          </p>
        </template>
      </template>

      <!-- Scene info -->
      <SChip
        v-else-if="node.type === 'scene'"
        variant="neutral"
        class="chapter-reader__scene-chip"
      >
        {{ (node as any).place }} · {{ (node as any).time }} · {{ (node as any).inOrOut }}
      </SChip>

      <!-- Choices -->
      <div v-else-if="node.type === 'choices'" class="chapter-reader__choices">
        <SChip
          v-for="(choice, ci) in (node as any).choices"
          :key="ci"
          variant="gold"
          class="chapter-reader__choice-chip"
        >
          {{ choice.text }}
        </SChip>
      </div>

      <!-- Code blocks -->
      <p
        v-else-if="node.type === 'code'"
        class="chapter-reader__code"
      >
        [code block]
      </p>
    </template>

    <div v-if="nodes.length === 0 && !parseError" class="chapter-reader__empty">
      No content to display
    </div>
  </div>
</template>

<style scoped>
.chapter-reader {
  padding: var(--adv-space-sm) 0;
}

.chapter-reader__error {
  padding: var(--adv-space-md);
  color: var(--adv-danger);
}

.chapter-reader__narration {
  display: block;
  margin: 0;
  padding: var(--adv-space-sm) var(--adv-space-md);
  font-style: italic;
  color: var(--adv-text-secondary);
}

.chapter-reader__dialog {
  display: flex;
  align-items: flex-start;
  gap: var(--adv-space-sm);
  padding: var(--adv-space-xs) var(--adv-space-md);
}

.chapter-reader__dialog-text {
  flex: 1;
  min-width: 0;
  font-size: var(--adv-font-body);
  line-height: 1.5;
  color: var(--adv-text-primary);
  white-space: pre-wrap;
  word-break: break-word;
}

.chapter-reader__character-chip {
  min-width: fit-content;
  flex-shrink: 0;
}

.chapter-reader__text-note {
  display: block;
  margin: 0;
  padding: var(--adv-space-xs) var(--adv-space-md);
  color: var(--adv-text-secondary);
}

.chapter-reader__scene-chip {
  margin: var(--adv-space-sm) var(--adv-space-md);
  background: var(--adv-info-light);
  color: var(--adv-info);
}

.chapter-reader__choices {
  display: flex;
  flex-wrap: wrap;
  padding: var(--adv-space-sm) var(--adv-space-md);
}

.chapter-reader__choice-chip {
  margin: var(--adv-space-xs);
}

.chapter-reader__code {
  display: block;
  margin: 0;
  padding: var(--adv-space-sm) var(--adv-space-md);
  font-family: var(--adv-font-mono);
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-tertiary);
}

.chapter-reader__empty {
  padding: var(--adv-space-lg);
  text-align: center;
  color: var(--adv-text-tertiary);
}
</style>
