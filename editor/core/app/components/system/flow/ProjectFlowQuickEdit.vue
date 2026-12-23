<script setup lang="ts">
import type { ProjectFlowSource } from '../../../utils/project-flow'
import type { StoryQuickEditTarget } from '../../../utils/story-quick-edit'
import { compileProject } from '@advjs/core'
import AGUIInput from '@advjs/gui/client/components/input/AGUIInput.vue'
import AGUIButton from '@advjs/gui/components/button/AGUIButton.vue'
import AGUIToolbar from '@advjs/gui/components/toolbar/AGUIToolbar.vue'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { patchStoryQuickEditLine, readStoryQuickEditTarget } from '../../../utils/story-quick-edit'

const props = defineProps<{ source?: ProjectFlowSource, zh: boolean, busy: boolean }>()
const emit = defineEmits<{ close: [] }>()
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

const conflict = computed(() => Boolean(props.source && expected.value !== project.project?.files[props.source.path]))
const unsaved = computed(() => Boolean(props.source && props.source.path === file.openedFilePath && file.isDirty))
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
  && !props.busy,
))

function load() {
  const source = props.source
  loadGeneration++
  target.value = undefined
  error.value = ''
  status.value = ''
  if (!source)
    return
  const content = project.project?.files[source.path]
  if (content === undefined || !source.path.endsWith('.adv.md')) {
    error.value = props.zh ? '仅支持微调原生 .adv.md 章节源码。' : 'Quick edit only supports native .adv.md chapter files.'
    return
  }
  const parsed = readStoryQuickEditTarget(content, source.line)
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

watch(() => [props.source?.path, props.source?.line, project.workspace], load, { immediate: true })
onBeforeUnmount(() => {
  unmounted = true
  loadGeneration++
})

async function save() {
  if (!writable.value || !props.source || !target.value || !project.project || !project.workspace)
    return
  const saveId = ++activeSaveId
  const saveLoadGen = loadGeneration
  const targetWorkspace = project.workspace
  const targetModel = project.project
  const path = props.source.path
  const currentTarget = target.value
  const currentExpected = expected.value
  const submittedLabel = labelValue.value
  const submittedTarget = destinationValue.value
  const submittedText = textValue.value

  saving.value = true
  error.value = ''
  status.value = ''
  try {
    const nextContent = patchStoryQuickEditLine(
      currentExpected,
      currentTarget,
      currentTarget.kind === 'choice'
        ? { label: submittedLabel, target: submittedTarget }
        : { text: submittedText },
    )
    const freshFiles = targetWorkspace.readDocuments
      ? (await targetWorkspace.readDocuments()).files
      : targetModel.files
    if (freshFiles[path] !== currentExpected)
      throw new Error('ADV_QUICK_EDIT_CONFLICT: Source file changed externally. Reload before saving.')
    const check = await compileProject({ files: { ...freshFiles, [path]: nextContent } })
    const errors = check.diagnostics.filter(item => item.severity === 'error')
    if (errors.length > 0)
      throw new Error(`ADV_QUICK_EDIT_COMPILE_ERROR: ${errors[0]!.message}`)
    if (!check.project.program)
      throw new Error('ADV_QUICK_EDIT_COMPILE_ERROR: Candidate did not produce an executable program.')
    if (currentTarget.kind === 'choice') {
      const hasMatchingOption = Object.values(check.project.program.chapters).some(chapter =>
        Object.values(chapter.nodes).some(node =>
          node.kind === 'choices'
          && Array.isArray(node.data?.options)
          && node.data.options.some((opt: any) => opt?.label === submittedLabel && opt?.target),
        ),
      )
      if (!hasMatchingOption)
        throw new Error('ADV_QUICK_EDIT_INVALID_CHOICE: Resulting Markdown no longer compiles as a linked choice.')
    }
    if (unmounted || saveLoadGen !== loadGeneration || project.workspace !== targetWorkspace || project.project !== targetModel)
      return
    if (file.isDirty || drafts.dirty)
      throw new Error('ADV_QUICK_EDIT_DRAFT_DIRTY: Save or discard unsaved local drafts before saving.')
    const updated = await project.writeProjectFiles([{ path, expected: currentExpected, content: nextContent }], targetWorkspace)
    if (!updated || unmounted || saveLoadGen !== loadGeneration || project.workspace !== targetWorkspace)
      return
    if (file.openedFilePath === path)
      await file.handleExternalChange(path, updated.files[path] ?? nextContent)
    load()
    status.value = props.zh ? '已保存并重新投影。' : 'Saved and reprojected.'
  }
  catch (cause) {
    if (!unmounted && saveLoadGen === loadGeneration)
      error.value = cause instanceof Error ? cause.message : String(cause)
  }
  finally {
    // Always release saving flag for the active save, even after load() refreshes the target.
    if (saveId === activeSaveId)
      saving.value = false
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
