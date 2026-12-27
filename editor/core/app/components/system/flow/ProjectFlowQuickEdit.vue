<script setup lang="ts">
import type { RuntimeChoice, RuntimeNode } from '@advjs/types'
import type { ProjectFlowViewNode } from '../../../utils/project-flow-view'
import type { StoryQuickEditTarget } from '../../../utils/story-quick-edit'
import { compileProject, parseRuntimeTarget } from '@advjs/core'
import AGUIInput from '@advjs/gui/client/components/input/AGUIInput.vue'
import AGUIButton from '@advjs/gui/components/button/AGUIButton.vue'
import AGUIForm from '@advjs/gui/components/form/AGUIForm.vue'
import AGUIFormItem from '@advjs/gui/components/form/AGUIFormItem.vue'
import AGUISelect from '@advjs/gui/components/select/AGUISelect.vue'
import AGUIToolbar from '@advjs/gui/components/toolbar/AGUIToolbar.vue'
import { computed, onBeforeUnmount, ref, shallowRef, useId, watch } from 'vue'
import { useFileStore } from '../../../stores/useFileStore'
import { useProjectDrafts } from '../../../stores/useProjectDrafts'
import { useProjectStore } from '../../../stores/useProjectStore'
import { patchStoryQuickEditLine, readStoryQuickEditTarget } from '../../../utils/story-quick-edit'

const props = defineProps<{ node?: ProjectFlowViewNode, zh: boolean, writeBlocked?: boolean, dialog?: boolean, playtestReason?: string }>()
const emit = defineEmits<{ close: [], savingChange: [saving: boolean], saved: [playtest: boolean] }>()
const fieldId = useId()
const project = useProjectStore()
const file = useFileStore()
const drafts = useProjectDrafts()
const target = shallowRef<StoryQuickEditTarget>()
const expected = shallowRef('')
const textValue = ref('')
const labelValue = ref('')
const destinationValue = ref('')
const manualTarget = ref(false)
const error = shallowRef('')
const status = shallowRef('')
const saving = shallowRef(false)
let loadGeneration = 0
let activeSaveId = 0
let unmounted = false

const source = computed(() => props.node?.source)
const conflict = computed(() => Boolean(target.value && source.value && expected.value !== project.project?.files[source.value.path]))
const unsaved = computed(() => file.isDirty || drafts.dirty || Boolean(file.externalConflict))
const readOnly = computed(() => !project.workspace?.writeFiles || project.project?.virtualFiles?.includes(source.value?.path ?? ''))
const lineLabel = computed(() => props.node?.runtimeKind === 'dialog'
  ? (props.zh ? '对白' : 'Dialogue')
  : (props.zh ? '旁白' : 'Narration'))
const destinations = computed(() => {
  const options: { value: string, label: string }[] = []
  if (target.value?.kind !== 'choice')
    return options
  if (!target.value.target)
    options.push({ value: ':next', label: props.zh ? '按顺序继续' : 'Continue in order' })
  for (const chapter of Object.values(project.project?.compilation.project.program?.chapters ?? {})) {
    const name = chapter.title || chapter.id
    options.push({ value: chapter.id, label: `${name} · ${props.zh ? '章节开头' : 'Start'} (${chapter.id})` })
    for (const id of chapter.order) {
      const node = chapter.nodes[id]
      if (!node || (node.kind !== 'anchor' && node.kind !== 'scene') || /^node-\d+$/u.test(id))
        continue
      const value = `${chapter.id === props.node?.chapterId ? '' : chapter.id}#${id}`
      options.push({ value, label: `${name} · ${node.data?.text || node.data?.place || id} (${value})` })
    }
  }
  return options
})
function toggleTargetMode() {
  manualTarget.value = !manualTarget.value
}
const targetOptions = computed(() => {
  const value = destinationValue.value
  if (!value || destinations.value.some(option => option.value === value))
    return destinations.value
  return [{ value, label: value }, ...destinations.value]
})
const dirty = computed(() => {
  if (!target.value)
    return false
  if (target.value.kind === 'choice')
    return labelValue.value !== target.value.label || destinationValue.value !== target.value.target
  return textValue.value !== target.value.text
})
const writable = computed(() => Boolean(
  !readOnly.value
  && target.value
  && dirty.value
  && !unsaved.value
  && !file.loading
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

function readChoice(node: RuntimeNode | undefined, id: string | undefined) {
  if (node?.kind === 'choices' && Array.isArray(node.data?.options))
    return (node.data.options as unknown as RuntimeChoice[]).find(option => option.id === id)
}

function load() {
  const currentSource = source.value
  loadGeneration++
  target.value = undefined
  error.value = ''
  status.value = ''
  manualTarget.value = false
  if (!currentSource)
    return
  const content = project.project?.files[currentSource.path]
  if (content === undefined || !currentSource.path.endsWith('.adv.md')) {
    error.value = props.zh ? '仅支持微调原生 .adv.md 章节源码。' : 'Quick edit only supports native .adv.md chapter files.'
    return
  }
  const parsed = readStoryQuickEditTarget(content, currentSource.line)
  const address = props.node?.address
  const compiled = address && project.project?.compilation.project.program?.chapters[address.chapterId]?.nodes[address.nodeId]
  if (!parsed || !compiled || (parsed.kind === 'choice'
    ? props.node?.kind !== 'choice' || readChoice(compiled, props.node.choiceId)?.label !== parsed.label
    : props.node?.kind !== 'story' || compiled.data?.text !== parsed.text)) {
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
watch([textValue, labelValue, destinationValue], () => {
  if (!target.value)
    return
  error.value = ''
  status.value = ''
}, { flush: 'sync' })
onBeforeUnmount(() => {
  unmounted = true
  loadGeneration++
  setSaving(false)
})

async function save(playtest = false) {
  if (!writable.value || (playtest && props.playtestReason) || !props.node || !source.value || !target.value || !project.project || !project.workspace)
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
    if (!beforeProgramNode || !afterNode || afterNode.kind !== beforeProgramNode.kind
      || beforeProgramNode.data?.lineId !== afterNode.data?.lineId || beforeProgramNode.data?.speakerId !== afterNode.data?.speakerId
      || (currentTarget.kind === 'line' && afterNode.data?.text !== submittedText)) {
      throw new Error('ADV_QUICK_EDIT_IDENTITY_CHANGED: Use source editing for structural or multi-line changes.')
    }
    if (currentTarget.kind === 'choice') {
      const parsed = submittedTarget ? parseRuntimeTarget(submittedTarget, currentNode.chapterId) : undefined
      const matched = readChoice(afterNode, currentNode.choiceId)
      const targetMatches = parsed
        ? parsed.ok && matched?.target?.chapterId === parsed.target.chapterId
        && matched.target.nodeId === (parsed.target.nodeId ?? check.project.program.chapters[parsed.target.chapterId]?.entry)
        : !matched?.target
      if (matched?.label !== submittedLabel || !targetMatches)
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
    if (unsaved.value || file.loading)
      throw new Error('ADV_QUICK_EDIT_DRAFT_DIRTY: Save or discard unsaved local drafts before saving.')

    const updated = await project.writeProjectFiles(
      [{ path, expected: currentExpected, content: nextContent }],
      targetWorkspace,
      playtest ? 'node' : 'entry',
    )
    // Always sync an open Monaco buffer for the written file even if the selected node changed mid-save.
    if (updated && project.workspace === targetWorkspace && file.openedFilePath === path)
      await file.handleExternalChange(path, updated.files[path] ?? nextContent)
    if (!updated || unmounted || saveLoadGen !== loadGeneration || project.workspace !== targetWorkspace)
      return
    if (props.dialog) {
      emit('saved', playtest)
    }
    else {
      load()
      status.value = props.zh ? '已保存，故事线已更新。' : 'Saved and refreshed.'
    }
  }
  catch (cause) {
    if (!unmounted && saveLoadGen === loadGeneration) {
      const message = cause instanceof Error ? cause.message : String(cause)
      error.value = props.zh ? editErrorMessage(message) : message
    }
  }
  finally {
    if (saveId === activeSaveId)
      setSaving(false)
  }
}

function editErrorMessage(message: string) {
  const [code] = message.split(':', 1)
  switch (code) {
    case 'ADV_QUICK_EDIT_CONFLICT':
      return '源文件已被修改。请复制当前内容，刷新故事线后重试。'
    case 'ADV_QUICK_EDIT_DRAFT_DIRTY':
      return '请先处理未保存的源码或表单草稿。'
    case 'ADV_QUICK_EDIT_EMPTY':
      return '正文不能为空。如需删除整行，请打开源码。'
    case 'ADV_QUICK_EDIT_MULTILINE':
    case 'ADV_QUICK_EDIT_INVALID_LINE':
    case 'ADV_QUICK_EDIT_IDENTITY_CHANGED':
      return '快速编辑只支持单行正文，修改结构或行标识请打开源码。'
    case 'ADV_QUICK_EDIT_INVALID_CHOICE':
      return '请检查选项文案和跳转地址。文案不能留空或包含方括号，已有跳转请保留有效目标。'
    case 'ADV_QUICK_EDIT_COMPILE_ERROR':
      return `未保存，请检查剧本。 ${message.slice(code.length + 1).trim()}`
    default:
      return message
  }
}
</script>

<template>
  <section v-if="source" class="flow-quick-edit" :class="{ 'in-dialog': dialog }" :aria-label="zh ? '快速微调' : 'Quick edit'" :aria-busy="saving">
    <AGUIToolbar v-if="!dialog" :items="[]" :label="zh ? '快速微调' : 'Quick edit'">
      <template #before-toolbar>
        <span class="source-path" :title="`${source.path}:${source.line}`">{{ source.path }}:{{ source.line }}</span>
      </template>
      <template #after-toolbar>
        <AGUIButton :disabled="!writable" data-testid="flow-quick-edit-save" @click="save()">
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
    <AGUIForm class="quick-edit-body">
      <p v-if="dialog" class="source-path" :title="source.path">
        {{ source.path }}:{{ target?.line ?? source.line }}
      </p>
      <p v-if="error" class="quick-edit-error" role="alert" data-testid="flow-quick-edit-error">
        {{ error }}
      </p>
      <p v-if="conflict" class="quick-edit-error" role="alert">
        {{ zh ? '源文件已变化，请保留你的修改，关闭后从最新故事线重新打开。' : 'Source changed. Keep a copy of your edits and reopen the updated node.' }}
      </p>
      <p v-if="readOnly" role="status">
        {{ zh ? '当前项目只读，无法保存修改。' : 'This project is read-only.' }}
      </p>
      <p v-else-if="unsaved" role="status">
        {{ zh ? '请先处理未保存的源码或表单草稿。' : 'Save or discard unsaved source or form drafts first.' }}
      </p>
      <template v-if="target?.kind === 'choice'">
        <AGUIFormItem :for="fieldId" :label="zh ? '选项文案' : 'Choice label'" label-align="top">
          <AGUIInput :id="fieldId" v-model="labelValue" :autofocus="dialog" :disabled="saving || readOnly" data-testid="flow-quick-edit-label" />
        </AGUIFormItem>
        <AGUIFormItem :for="`${fieldId}-target`" :label="zh ? '跳转目标' : 'Destination'" label-align="top">
          <div class="target-controls">
            <AGUIInput
              v-if="manualTarget"
              :id="`${fieldId}-target`" v-model="destinationValue"
              :placeholder="target.target ? '#anchor / chapter#anchor' : (zh ? '按顺序继续' : 'Continue in order')"
              :disabled="saving || readOnly" data-testid="flow-quick-edit-target"
            />
            <AGUISelect
              v-else
              :id="`${fieldId}-target`" :model-value="destinationValue || ':next'" :label="zh ? '跳转目标' : 'Destination'"
              :options="targetOptions" :disabled="saving || readOnly"
              @update:model-value="destinationValue = $event === ':next' ? '' : $event"
            />
            <AGUIButton :disabled="saving || readOnly" variant="text" @click="toggleTargetMode">
              {{ manualTarget ? (zh ? '选择位置' : 'Pick location') : (zh ? '输入地址' : 'Enter address') }}
            </AGUIButton>
          </div>
        </AGUIFormItem>
      </template>
      <AGUIFormItem v-else-if="target?.kind === 'line'" :for="fieldId" :label="lineLabel" label-align="top">
        <AGUIInput :id="fieldId" v-model="textValue" :autofocus="dialog" :disabled="saving || readOnly" data-testid="flow-quick-edit-text" />
      </AGUIFormItem>
      <p v-if="status" role="status" data-testid="flow-quick-edit-status">
        {{ status }}
      </p>
      <p v-if="dialog && playtestReason" role="status">
        {{ playtestReason }}
      </p>
      <footer v-if="dialog" class="quick-edit-actions">
        <AGUIButton variant="text" :disabled="saving" @click="emit('close')">
          {{ zh ? '取消' : 'Cancel' }}
        </AGUIButton>
        <AGUIButton :disabled="!writable" data-testid="flow-quick-edit-save" @click="save()">
          {{ zh ? '保存' : 'Save' }}
        </AGUIButton>
        <AGUIButton theme="primary" icon="i-ri-play-line" :disabled="!writable || !!playtestReason" :title="playtestReason" @click="save(true)">
          {{ zh ? '保存并试玩' : 'Save and playtest' }}
        </AGUIButton>
      </footer>
    </AGUIForm>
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
  padding: var(--agui-space-2);
}
.in-dialog {
  border-top: 0;
}
.in-dialog .quick-edit-body {
  padding: var(--agui-space-3);
  gap: var(--agui-space-3);
}
.target-controls {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--agui-control-gap);
}
.quick-edit-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--agui-space-1);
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
