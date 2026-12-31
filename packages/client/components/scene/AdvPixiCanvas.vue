<script lang="ts" setup>
import { useAdvContext } from '@advjs/client'
import { nextTick, onBeforeUnmount, ref, useTemplateRef } from 'vue'

const { $adv } = useAdvContext()
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const generation = ref(0)

// Pixi destroys the WebGL context with its renderer. Let Vue replace the
// element before another preview starts, even if two refreshes overlap.
async function acquireCanvas() {
  const request = ++generation.value
  await nextTick()
  if (request === generation.value && $adv.acquirePixiCanvas === acquireCanvas)
    return canvas.value ?? undefined
}

$adv.acquirePixiCanvas = acquireCanvas
onBeforeUnmount(() => {
  if ($adv.acquirePixiCanvas !== acquireCanvas)
    return
  $adv.acquirePixiCanvas = undefined
  $adv.pixiGame?.destroy()
  $adv.pixiGame = undefined
})
</script>

<template>
  <canvas id="advjs-pixi-canvas" :key="generation" ref="canvas" data-adv-managed class="h-full w-full absolute" />
</template>
