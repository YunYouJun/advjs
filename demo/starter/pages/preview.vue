<script setup lang="ts">
import { useAdvContext, useGameStore } from '@advjs/client'
import { onBeforeUnmount, onMounted, ref } from 'vue'

const { $adv } = useAdvContext()
const game = useGameStore()
const status = ref<'loading' | 'ready' | 'error'>('loading')
let mounted = true
onBeforeUnmount(() => {
  mounted = false
  game.setPreviewMode(false)
})

async function play() {
  status.value = 'loading'
  try {
    await $adv.init({ persistence: false, isolated: true, isCurrent: () => mounted })
    if (!mounted)
      return
    await $adv.runtime.start()
    if (mounted)
      status.value = 'ready'
  }
  catch (error) {
    console.error(error)
    status.value = 'error'
  }
}

onMounted(play)
</script>

<template>
  <AdvGame v-if="status === 'ready'" :warn-before-unload="false">
    <template #end>
      <div class="preview-message">
        <button type="button" @click="play">
          重新试玩
        </button>
      </div>
    </template>
  </AdvGame>
  <div v-else class="preview-message" role="status">
    <button v-if="status === 'error'" type="button" @click="play">
      试玩加载失败，点击重试
    </button>
    <span v-else>正在打开来信…</span>
  </div>
</template>

<style scoped>
.preview-message {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: grid;
  place-items: center;
  color: var(--adv-dialog-color, white);
  background: rgb(0 0 0 / 72%);
}

button {
  border: 1px solid currentColor;
  border-radius: 0.4em;
  padding: 0.65em 1.3em;
  cursor: pointer;
}
</style>

<route lang="yaml">
meta:
  layout: adv
</route>
