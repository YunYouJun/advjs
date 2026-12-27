<script setup lang="ts">
import type { ProjectBgmCue } from '@advjs/core'
import AGUIDetails from '@advjs/gui/client/components/AGUIDetails.vue'
import AGUIButton from '@advjs/gui/client/components/button/AGUIButton.vue'

defineProps<{ title: string, cues: ProjectBgmCue[], busy: boolean }>()
const emit = defineEmits<{ locate: [source: NonNullable<ProjectBgmCue['source']>] }>()

function location(cue: ProjectBgmCue) {
  return cue.source?.line ? `${cue.source.path}:${cue.source.line}` : `${cue.source?.path ?? cue.chapterId}#${cue.nodeId}`
}
</script>

<template>
  <AGUIDetails v-if="cues.length" :title="`${title} · ${cues.length} 处`">
    <div v-for="(cue, index) in cues" :key="`${cue.chapterId}#${cue.nodeId}:${index}`" class="ae-bgm-cue">
      <div class="ae-bgm-location">
        <span>{{ cue.chapterTitle }}</span>
        <span class="ae-resource-caption" :title="location(cue)">{{ location(cue) }}</span>
      </div>
      <AGUIButton variant="text" size="mini" :aria-label="`定位源码 ${location(cue)}`" :disabled="busy || !cue.source" @click="cue.source && emit('locate', cue.source)">
        定位源码
      </AGUIButton>
    </div>
  </AGUIDetails>
  <span v-else class="ae-resource-caption">剧情未引用</span>
</template>

<style scoped>
.ae-bgm-cue {
  display: flex;
  align-items: center;
  gap: var(--agui-control-gap);
}
.ae-bgm-location {
  display: grid;
  flex: 1;
  min-width: 0;
}
.ae-bgm-location span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
