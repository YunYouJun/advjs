<script setup lang="ts">
import type { RuntimeNode } from '@advjs/types'
import type { ProjectFlowViewNode } from '../../../utils/project-flow-view'
import type { StoryQuickEditTarget } from '../../../utils/story-quick-edit'
import { compileProject, parseRuntimeTarget } from '@advjs/core'
import AGUIInput from '@advjs/gui/client/components/input/AGUIInput.vue'
import AGUIButton from '@advjs/gui/components/button/AGUIButton.vue'
import AGUIToolbar from '@advjs/gui/components/toolbar/AGUIToolbar.vue'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { patchStoryQuickEditLine, readStoryQuickEditTarget } from '../../../utils/story-quick-edit'

const props = defineProps<{ node?: ProjectFlowViewNode, zh: boolean, writeBlocked?: boolean }>()
const emit = defineEmits<{ close: [], savingChange: [saving: boolean] }>()
const project = useProjectStore()
const file = useFileStore()
const drafts = useProjectDrafts()
const target = shallowRef<StoryQuickEditTarget>()
const expected = shallowRef('')
const textValue = ref('')
const labelValue = ref('')
const destinationValue = ref('')
const error = shallowRef('')
const status = shallowRef('')
const saving = shallowRef(false)
let loadGeneration = 0
let activeSaveId = 0
let unmounted = false

const source = computed(() => props.node?.source)
const conflict = computed(() => Boolean(source.value && expected.value !== project.project?.files[source.value.path]))
const unsaved = computed(() => Boolean(source.value && source.value.path === file.openedFilePath && file.isDirty))
const dirty = computed(() => {
  if (!target.value)
    return false
  if (target.value.kind === 'choice')
    return labelValue.value !== target.value.label || destinationValue.value !== target.value.target
  return textValue.value !== target.value.text
})
const writable = computed(() => Boolean(
  project.workspace?.writeFiles
  && target.value
  && dirty.value
  && !unsaved.value
  && !drafts.dirty
  && !conflict.value
  && !saving.value
  && !props.writeBlocked,
))

function setSaving(next: boolean) {
  if (saving.value !== next) {
    saving.value = next
    emit('savingChange', next)
  }
}

function readNodeOptions(node?: RuntimeNode): Array<Record<string, any>> {
  if (!node || node.kind !== 'choices')
    return []
  const raw = Array.isArray(node.data?.options)
    ? node.data.options
    : Array.isArray(node.data?.choices)
      ? node.data.choices
      : []
  return raw.filter((item): item is Record<string, any> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
}

function load() {
  const currentSource = source.value
  loadGeneration++
  target.value = undefined
  error.value = ''
  status.value = ''
  if (!currentSource)
    return
  const content = project.project?.files[currentSource.path]
  if (content === undefined || !currentSource.path.endsWith('.adv.md')) {
    error.value = props.zh ? '仅支持微调原生 .adv.md 章节源码。' : 'Quick edit only supports native .adv.md chapter files.'
    return
  }
  const parsed = readStoryQuickEditTarget(content, currentSource.line)
  if (!parsed) {
    error.value = props.zh
      ? '该行不属于可直接微调的正文或选项，请点击节点标题打开源码编辑。'
      : 'This line cannot be quick-edited; open the source file to edit it.'
    return
  }
  expected.value = content
  target.value = parsed
  if (parsed.kind === 'choice') {
    labelValue.value = parsed.label
    destinationValue.value = parsed.target
  }
  else {
    textValue.value = parsed.text
  }
}

watch(() => [props.node?.id, props.node?.source?.path, props.node?.source?.line, project.workspace], load, { immediate: true })
onBeforeUnmount(() => {
  unmounted = true
  loadGeneration++
  setSaving(false)
})

async function save() {
  if (!writable.value || !props.node || !source.value || !target.value || !project.project || !project.workspace)
    return
  const saveId = ++activeSaveId
  const saveLoadGen = loadGeneration
  const targetWorkspace = project.workspace
  const targetModel = project.project
  const currentNode = props.node
  const path = source.value.path
  const currentTarget = target.value
  const currentExpected = expected.value
  const submittedLabel = labelValue.value
  const submittedTarget = destinationValue.value
  const submittedText = textValue.value
  const beforeProgramNode = currentNode.address
    ? targetModel.compilation.project.program?.chapters[currentNode.address.chapterId]?.nodes[currentNode.address.nodeId]
    : undefined
  const beforeOptionIndex = currentTarget.kind === 'choice' && currentNode.choiceId
    ? readNodeOptions(beforeProgramNode).findIndex(opt => opt.id === currentNode.choiceId)
    : -1

  setSaving(true)
  error.value = ''
  status.value = ''
  try {
    const nextContent = patchStoryQuickEditLine(
      currentExpected,
      currentTarget,
      currentTarget.kind === 'choice'
        ? { label: submittedLabel, target: submittedTarget }
        : { text: submittedText },
      { chapterId: currentNode.chapterId },
    )
    const freshFiles = targetWorkspace.readDocuments
      ? (await targetWorkspace.readDocuments()).files
      : targetModel.files
    if (freshFiles[path] !== currentExpected)
      throw new Error('ADV_QUICK_EDIT_CONFLICT: Source file changed externally. Reload before saving.')
    const check = await compileProject(
      { files: { ...freshFiles, [path]: nextContent } },
      { allowEmptyAssetManifest: true },
    )
    const errors = check.diagnostics.filter(item => item.severity === 'error')
    if (errors.length > 0)
      throw new Error(`ADV_QUICK_EDIT_COMPILE_ERROR: ${errors[0]!.message}`)
    if (!check.project.program)
      throw new Error('ADV_QUICK_EDIT_COMPILE_ERROR: Candidate did not produce an executable program.')

    const afterNode = currentNode.address
      ? check.project.program.chapters[currentNode.address.chapterId]?.nodes[currentNode.address.nodeId]
      : undefined
    if (beforeProgramNode) {
      if (!afterNode || afterNode.kind !== beforeProgramNode.kind)
        throw new Error('ADV_QUICK_EDIT_IDENTITY_CHANGED: Resulting Markdown changed this node kind or removed it.')
      const beforeLineId = beforeProgramNode.data?.lineId
      const afterLineId = afterNode.data?.lineId
      if (beforeLineId !== undefined && afterLineId !== beforeLineId)
        throw new Error('ADV_QUICK_EDIT_IDENTITY_CHANGED: Resulting Markdown changed or dropped this line identity.')
    }
    if (currentTarget.kind === 'choice') {
      const parsedTarget = parseRuntimeTarget(submittedTarget, currentNode.chapterId)
      if (!parsedTarget.ok)
        throw new Error(`ADV_QUICK_EDIT_INVALID_CHOICE: ${parsedTarget.message}`)
      const options = readNodeOptions(afterNode)
      const matched = currentNode.choiceId
        ? (options.find(opt => opt.id === currentNode.choiceId) ?? (beforeOptionIndex >= 0 ? options[beforeOptionIndex] : undefined))
        : options.find(opt => (opt.label ?? opt.text) === submittedLabel)
      const resolved = matched?.target as { chapterId?: string, nodeId?: string } | undefined
      const labelMatches = matched && (matched.label ?? matched.text) === submittedLabel
      const targetMatches = resolved
        && resolved.chapterId === parsedTarget.target.chapterId
        && (parsedTarget.target.nodeId !== undefined
          ? resolved.nodeId === parsedTarget.target.nodeId
          : Boolean(resolved.nodeId))
      if (!labelMatches || !targetMatches)
        throw new Error('ADV_QUICK_EDIT_INVALID_CHOICE: Resulting Markdown no longer compiles this exact choice with its target.')
    }

    if (
      unmounted
      || saveLoadGen !== loadGeneration
      || project.workspace !== targetWorkspace
      || project.project !== targetModel
      || props.writeBlocked
    ) {
      return
    }
    if (file.isDirty || drafts.dirty)
      throw new Error('ADV_QUICK_EDIT_DRAFT_DIRTY: Save or discard unsaved local drafts before saving.')

    const updated = await project.writeProjectFiles([{ path, expected: currentExpected, content: nextContent }], targetWorkspace)
    // Always sync an open Monaco buffer for the written file even if the selected node changed mid-save.
    if (updated && project.workspace === targetWorkspace && file.openedFilePath === path)
      await file.handleExternalChange(path, updated.files[path] ?? nextContent)
    if (!updated || unmounted || saveLoadGen !== loadGeneration || project.workspace !== targetWorkspace)
      return
    load()
    status.value = props.zh ? '已保存并重新投影。' : 'Saved and reprojected.'
  }
  catch (cause) {
    if (!unmounted && saveLoadGen === loadGeneration)
      error.value = cause instanceof Error ? cause.message : String(cause)
  }
  finally {
    if (saveId === activeSaveId)
      setSaving(false)
  }
}
</script>

<template>
  <section v-if="source" class="flow-quick-edit" :aria-label="zh ? '快速微调' : 'Quick edit'" :aria-busy="saving">
    <AGUIToolbar :items="[]" :label="zh ? '快速微调' : 'Quick edit'">
      <template #before-toolbar>
        <span class="source-path" :title="`${source.path}:${source.line}`">{{ source.path }}:{{ source.line }}</span>
      </template>
      <template #after-toolbar>
        <AGUIButton :disabled="!writable" data-testid="flow-quick-edit-save" @click="save">
          {{ zh ? '保存' : 'Save' }}
        </AGUIButton>
        <AGUIButton :disabled="saving" @click="load">
          {{ zh ? '重新读取' : 'Reload' }}
        </AGUIButton>
        <AGUIButton :disabled="saving" @click="emit('close')">
          {{ zh ? '关闭' : 'Close' }}
        </AGUIButton>
      </template>
    </AGUIToolbar>
    <div class="quick-edit-body">
      <p v-if="error" class="quick-edit-error" role="alert" data-testid="flow-quick-edit-error">
        {{ error }}
      </p>
      <p v-if="conflict" class="quick-edit-error" role="alert">
        {{ zh ? '源文件已变化，请重新读取后再保存。' : 'Source changed externally; reload before saving.' }}
      </p>
      <p v-if="unsaved" role="status">
        {{ zh ? '请先保存或放弃该文件的源码草稿。' : 'Save or discard the source draft first.' }}
      </p>
      <template v-if="target?.kind === 'choice'">
        <label class="quick-edit-field">
          <span>{{ zh ? '选项文案' : 'Choice label' }}</span>
          <AGUIInput v-model="labelValue" :disabled="saving" data-testid="flow-quick-edit-label" />
        </label>
        <label class="quick-edit-field">
          <span>{{ zh ? '跳转目标' : 'Target address' }}</span>
          <AGUIInput v-model="destinationValue" :disabled="saving" data-testid="flow-quick-edit-target" />
        </label>
      </template>
      <label v-else-if="target?.kind === 'line'" class="quick-edit-field">
        <span>{{ zh ? '单行文本' : 'Line text' }}</span>
        <AGUIInput v-model="textValue" :disabled="saving" data-testid="flow-quick-edit-text" />
      </label>
      <p v-if="status" role="status" data-testid="flow-quick-edit-status">
        {{ status }}
      </p>
    </div>
  </section>
</template>

<style scoped>
.flow-quick-edit {
  flex: 0 0 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--agui-c-divider);
  background: var(--agui-c-bg-panel);
  font-size: 12px;
}
.source-path {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.quick-edit-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px 8px 8px;
}
.quick-edit-field {
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: var(--agui-c-text-2);
}
.quick-edit-body p {
  margin: 0;
  overflow-wrap: anywhere;
  color: var(--agui-c-text-2);
}
.quick-edit-body .quick-edit-error {
  color: var(--agui-c-danger-text);
}
</style>
