<script lang="ts" setup>
import { useHead } from '@unhead/vue'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useVrmStore } from '../stores/vrm'

useHead({ title: 'ADV.JS VRM 模型调试工具' })

const vrm = useVrmStore()
const canvas = ref<HTMLCanvasElement>()
onMounted(() => vrm.mount(canvas.value!))
onBeforeUnmount(() => vrm.dispose())
</script>

<template>
  <div class="vrm-editor">
    <UploadVrm />
    <div v-show="vrm.stage" class="workspace">
      <canvas ref="canvas" tabindex="0" aria-label="VRM" />
      <VrmUi v-if="vrm.stage" :key="vrm.stage.scene.uid" :stage="vrm.stage" />
    </div>
  </div>
</template>

<route lang="yaml">
meta:
  layout: home
</route>

<style scoped>
.vrm-editor {
  position: relative;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  height: 100%;
  text-align: left;
  color: var(--agui-c-text-1);
  background: var(--agui-c-bg);
  font-size: var(--agui-font-size-body);
}
.workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(235px, 27vw, 300px);
  min-height: 0;
}
canvas {
  min-width: 0;
  min-height: 0;
  width: 100%;
  height: 100%;
  display: block;
  touch-action: none;
}
canvas:focus-visible {
  outline: 2px solid var(--agui-c-focus);
  outline-offset: -2px;
}
@media (max-width: 620px) and (orientation: portrait) {
  .workspace {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(0, 1fr) min(45dvh, 324px);
  }
}
</style>
