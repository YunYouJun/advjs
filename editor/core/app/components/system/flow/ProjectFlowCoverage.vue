<script setup lang="ts">
import type { AdvProjectCompileResult } from '@advjs/types'
import type { ProjectFlowGraph, ProjectFlowSource } from '../../../utils/project-flow'
import type { CoverageInput, CoverageMark, CoverageMessage, CoverageReport } from '../../../utils/story-coverage'
import { runtimeAddressKey } from '@advjs/core/runtime'
import AGUIDetails from '@advjs/gui/components/AGUIDetails.vue'
import AGUIButton from '@advjs/gui/components/button/AGUIButton.vue'
import { computed, onBeforeUnmount, shallowRef, toRaw, watch } from 'vue'
import { coverageIndex, coverageLabel } from '../../../utils/story-coverage'

const props = defineProps<{ compilation: AdvProjectCompileResult, graph?: ProjectFlowGraph, zh: boolean, busy: boolean }>()
const emit = defineEmits<{
  open: [source: ProjectFlowSource]
  toggle: []
  highlight: [index?: ReadonlyMap<string, CoverageMark>]
}>()
const worker = shallowRef<Worker>()
const report = shallowRef<CoverageReport>()
const error = shallowRef('')
const expanded = shallowRef(false)
const program = computed(() => props.compilation.project.program)
const plugins = computed(() => Object.keys(program.value?.requiredPlugins ?? {}))
const marks = computed(() => report.value && coverageIndex(report.value))
const page = shallowRef(0)
const pageSize = 24
const missed = computed(() => Array.from(marks.value ?? []).filter(([, mark]) => mark !== 'hit'))
// A choices node has a single compiler location. The projected graph also knows the
// individual option lines, even when the chapter spans multiple Markdown files.
const sources = computed(() => {
  const result = new Map<string, ProjectFlowSource>()
  for (const { address, choiceId, source } of props.graph?.nodes ?? []) {
    if (address && source && choiceId)
      result.set(`${runtimeAddressKey(address)}/${choiceId}`, source)
  }
  return result
})
const rows = computed(() => missed.value.slice(page.value * pageSize, (page.value + 1) * pageSize).map(([key, mark]) => {
  const source = sources.value.get(key) ?? props.compilation.sourceMap.nodes?.[key]
  return { key, mark, source: source && { path: source.path, line: source.line ?? 1, column: source.column ?? 1 } }
}))

function stop() {
  worker.value?.terminate()
  worker.value = undefined
}

function reset() {
  stop()
  error.value = ''
  report.value = undefined
  page.value = 0
}

function explore() {
  reset()
  if (!program.value || plugins.value.length || props.busy)
    return
  try {
    const active = new Worker(new URL('../../../workers/story-coverage.ts', import.meta.url), { type: 'module' })
    worker.value = active
    active.onmessage = ({ data }: MessageEvent<CoverageMessage>) => {
      if (worker.value !== active)
        return
      stop()
      if ('error' in data)
        error.value = data.error
      else
        report.value = data.report
      emit('toggle')
    }
    function fail(message?: string) {
      if (worker.value !== active)
        return
      error.value = message || (props.zh ? '无法完成路线探索' : 'Could not complete route exploration')
      stop()
      emit('toggle')
    }
    active.onerror = (event) => {
      event.preventDefault()
      fail(event.message)
    }
    active.onmessageerror = () => fail()
    active.postMessage({
      program: toRaw(program.value),
      variables: toRaw(props.compilation.project.game.variables),
      locations: toRaw(props.compilation.sourceMap.nodes),
    } satisfies CoverageInput)
  }
  catch (cause) {
    stop()
    error.value = String(cause)
    emit('toggle')
  }
}

function toggle(event: Event) {
  expanded.value = (event.target as HTMLDetailsElement).open
  if (!expanded.value)
    stop()
  emit('toggle')
}

watch(() => props.compilation, reset)
watch([expanded, marks], () => emit('highlight', expanded.value ? marks.value : undefined))
onBeforeUnmount(() => {
  stop()
  emit('highlight', undefined)
})
</script>

<template>
  <AGUIDetails class="flow-coverage" :title="zh ? '实测覆盖率' : 'Playthrough coverage'" icon="i-ri-route-line" @toggle="toggle">
    <div class="coverage-body">
      <p v-if="!program">
        {{ zh ? '修复编译错误后可探索路线。' : 'Fix compilation errors to explore routes.' }}
      </p>
      <p v-else-if="plugins.length">
        {{ zh ? '请在配置了这些插件的宿主中运行路线' : 'Run routes in a host with these plugins' }} · {{ plugins.join(', ') }}
      </p>
      <template v-else>
        <div class="coverage-row">
          <AGUIButton :disabled="!worker && busy" @click="worker ? stop() : explore()">
            {{ worker ? (zh ? '停止' : 'Stop') : (zh ? '探索路线' : 'Explore routes') }}
          </AGUIButton>
          <span v-if="worker" role="status">{{ zh ? '正在运行…' : 'Running…' }}</span>
          <span v-else-if="!report">{{ zh ? '已编译剧本 · 最多 32 条，每条 512 步' : 'Compiled story · up to 32 paths, 512 steps each' }}</span>
          <span v-else role="status">
            {{ zh ? '选项' : 'Choices' }} {{ report.choices.hit }}/{{ report.choices.total }} ·
            {{ zh ? '结局' : 'Endings' }} {{ report.ends.hit }}/{{ report.ends.total }} ·
            {{ zh ? '节点' : 'Nodes' }} {{ report.nodes.hit }}/{{ report.nodes.total }}
          </span>
        </div>
        <p v-if="error" role="alert">
          {{ error }}
        </p>
        <p v-if="report && (report.omitted || report.interrupted.length)" class="partial">
          {{ zh ? '探索未完成' : 'Partial exploration' }} ·
          {{ zh ? '中断' : 'Interrupted' }} {{ report.interrupted.length }} ·
          {{ zh ? '跳过分支' : 'Skipped branches' }} {{ report.omitted }}
        </p>
        <div v-if="missed.length > pageSize" class="coverage-row">
          <AGUIButton :disabled="page === 0" @click="page--">
            {{ zh ? '上一页' : 'Previous' }}
          </AGUIButton>
          {{ page + 1 }} / {{ Math.ceil(missed.length / pageSize) }}
          <AGUIButton :disabled="(page + 1) * pageSize >= missed.length" @click="page++">
            {{ zh ? '下一页' : 'Next' }}
          </AGUIButton>
        </div>
        <div v-for="row in rows" :key="row.key" class="coverage-row">
          <span>{{ coverageLabel(row.mark, zh) }}</span>
          <AGUIButton variant="text" :disabled="busy || !row.source" :title="row.key" @click="row.source && emit('open', row.source)">
            {{ row.key }}
          </AGUIButton>
        </div>
      </template>
    </div>
  </AGUIDetails>
</template>

<style scoped lang="scss">
.flow-coverage {
  flex: 0 0 auto;
  max-height: 35%;
  overflow: auto;
  border-top: 1px solid var(--agui-c-divider);
}
.coverage-body {
  color: var(--agui-c-text-2);
  font-size: var(--agui-font-size-body);
  overflow-wrap: anywhere;
  p {
    margin: 4px 0;
  }
}
.coverage-row {
  display: flex;
  gap: 4px 8px;
  align-items: center;
  flex-wrap: wrap;
  & > * {
    min-width: 0;
    max-width: 100%;
  }
  & > button {
    white-space: normal;
    height: auto;
    min-height: var(--agui-control-height);
  }
}
.partial {
  color: var(--agui-c-warning-text);
}
[role='alert'] {
  color: var(--agui-c-danger-text);
}
</style>
