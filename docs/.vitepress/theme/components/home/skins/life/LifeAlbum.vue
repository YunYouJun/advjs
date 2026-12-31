<script setup lang="ts">
import { createAdvRuntime } from '@advjs/runtime'
import { ref } from 'vue'
import { useHomeEnglish } from '../../../../composables/home'
import { usePlayer } from '../../../../composables/player'
import { useAlbum } from './album'

const en = useHomeEnglish()
const { vintage, style } = useAlbum()
const { state, program, story } = usePlayer()
const selected = ref<number>()
const memory = ref('')
const ages = [6, 12, 18]

// Re-enter only the selected memory in a separate runtime. No changes to the live save or history.
async function recall(age: number) {
  selected.value = age
  const replay = createAdvRuntime({ program: program.value, initialVariables: story.value.variables })
  await replay.start()
  await replay.go({ chapterId: 'sketch', nodeId: `age${age}` })
  if (selected.value === age)
    memory.value = String(replay.current?.data?.text ?? '')
}
</script>

<template>
  <article :style="style">
    <p>{{ en ? 'Revisit a year you reached without changing your story.' : '走过的年份会留在相册里。翻看旧照片，不会改写现在。' }}</p>
    <div class="actions">
      <button
        v-for="age in ages" :key="age" type="button" :aria-pressed="selected === age"
        :disabled="!state.visited.includes(`sketch#age${age}`)" @click="recall(age)"
      >
        {{ en ? `Age ${age}` : `${age} 岁` }}
      </button>
    </div>
    <p v-if="memory" class="memory">
      {{ memory }}
    </p>
    <div class="actions">
      <button type="button" :aria-pressed="vintage" @click="vintage = !vintage">
        {{ en ? 'Sepia cover and stage' : '泛黄相纸 · 封面与舞台' }}
      </button>
    </div>
  </article>
</template>

<style scoped>
.memory {
  padding: 18px;
  background: var(--adv-c-bg, #f3efe6);
  color: var(--adv-c-text, #1e2421);
  font-family: var(--h-story);
}
</style>
