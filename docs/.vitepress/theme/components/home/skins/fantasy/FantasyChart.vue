<script setup lang="ts">
import { ref } from 'vue'
import { compileProject } from '../../../../../../../packages/core/src/project/compile'
import { useHomeEnglish } from '../../../../composables/home'

const en = useHomeEnglish()
const files = import.meta.glob('../../../../../../../demo/shared-stories/stories/beyond-the-map/**/*', { eager: true, import: 'default', query: '?raw' }) as Record<string, string>
const target = ref('far-bank#lost')
const diagnostics = ref<string[]>()
const busy = ref(false)

async function check() {
  busy.value = true
  try {
    const draft = Object.fromEntries(Object.entries(files).map(([path, text]) => [
      path.split('beyond-the-map/')[1],
      text.replace('](far-bank#cross)', `](${target.value})`),
    ]))
    const result = await compileProject({ id: 'ferry-map', files: draft }, { staticAnalysis: true })
    diagnostics.value = result.diagnostics.map(d => `${d.code} · ${d.path}:${d.line ?? '?'}\n${d.message}`)
  }
  catch {
    diagnostics.value = [en.value ? 'Check failed. Try again.' : '检查失败，请重试。']
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <p>{{ en ? 'The ferryman lost a destination. Check a copy of the map, then restore the crossing.' : '摆渡人的地图缺了一角。先检查这份副本，再把铜币航线接回对岸。' }}</p>
  <code>[付一枚铜币过河]({{ target }})</code>
  <div class="actions">
    <button type="button" :disabled="busy" @click="check">
      {{ en ? 'Check route' : '检查航线' }}
    </button>
    <button type="button" :disabled="busy" @click="target = 'far-bank#cross'; check()">
      {{ en ? 'Repair and check' : '修复并复查' }}
    </button>
  </div>
  <div role="status">
    <p v-for="issue in diagnostics" :key="issue" class="issue">
      {{ issue }}
    </p>
    <p v-if="diagnostics?.length === 0">
      {{ en ? 'Route clear. The ferry can leave.' : '检查通过。渡船可以出发了。' }}
    </p>
  </div>
</template>

<style scoped>
.issue {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--vp-c-danger-1);
  font-size: 13px;
}
</style>
