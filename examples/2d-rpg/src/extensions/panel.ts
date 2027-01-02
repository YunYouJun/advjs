import type { HarborExtensionManager } from './manager'
import type { ExtensionRecord } from './types'
import {
  parseCustomExtensionJson,
  SAMPLE_CUSTOM_EXTENSION_JSON,
  validateCustomExtensionFile,
} from './custom-loader'
import { CAPABILITY_INFO } from './types'

export interface ExtensionPanelOptions {
  dialog: HTMLDialogElement
  manager: HarborExtensionManager
  reservedIds: ReadonlySet<string>
  onCustomRegister: (spec: Extract<ReturnType<typeof parseCustomExtensionJson>, { ok: true }>['spec']) => void
  onCustomRemove: (id: string) => void
  onFeedback?: (message: string) => void
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag)
  if (className)
    node.className = className
  if (text !== undefined)
    node.textContent = text
  return node
}

const PHASE_LABELS: Readonly<Record<string, string>> = {
  validate: '校验阶段',
  setup: '初始化阶段',
  update: '帧更新阶段',
  render: '渲染阶段',
  event: '事件阶段',
  dispose: '卸载阶段',
}

export function createExtensionPanel(options: ExtensionPanelOptions) {
  const { dialog, manager, reservedIds } = options
  const summaryEl = dialog.querySelector<HTMLElement>('#ext-summary')!
  const listEl = dialog.querySelector<HTMLElement>('#ext-list')!
  const textarea = dialog.querySelector<HTMLTextAreaElement>('#ext-json-input')!
  const fileInput = dialog.querySelector<HTMLInputElement>('#ext-file-input')!
  const statusEl = dialog.querySelector<HTMLElement>('#ext-import-status')!
  const sampleBtn = dialog.querySelector<HTMLButtonElement>('#ext-sample-btn')!
  const importBtn = dialog.querySelector<HTMLButtonElement>('#ext-import-btn')!
  const disableAllBtn = dialog.querySelector<HTMLButtonElement>('#ext-disable-all')!
  const closeBtn = dialog.querySelector<HTMLButtonElement>('#ext-close')!

  function setImportStatus(message: string, isError: boolean) {
    statusEl.textContent = message
    statusEl.hidden = !message
    statusEl.dataset.tone = isError ? 'error' : 'ok'
    statusEl.setAttribute('role', isError ? 'alert' : 'status')
  }

  function renderCard(record: ExtensionRecord): HTMLElement {
    const card = el('article', `ext-card is-${record.status}`)
    card.dataset.extensionId = record.manifest.id

    const top = el('div', 'ext-card-head')
    const info = el('div', 'ext-card-title-group')
    const titleRow = el('div', 'ext-title-row')
    titleRow.append(
      el('h3', 'ext-name', record.manifest.name),
      el('span', 'ext-version', `v${record.manifest.version}`),
      el('span', `ext-source is-${record.source}`, record.source === 'builtin' ? '内置' : '自定义 JSON'),
    )
    const statusText = record.status === 'error'
      ? '已自动禁用'
      : record.enabled
        ? '已启用'
        : '已停用'
    const statusBadge = el('span', `ext-status is-${record.status}`, statusText)
    info.append(titleRow, statusBadge)

    const toggleLabel = el('label', 'ext-switch')
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.checked = record.enabled
    checkbox.setAttribute('aria-label', `启用 ${record.manifest.name}`)
    checkbox.addEventListener('change', () => {
      if (checkbox.checked)
        manager.setEnabled(record.manifest.id, true)
      else
        manager.setEnabled(record.manifest.id, false)
    })
    toggleLabel.append(checkbox, el('span', undefined, record.enabled ? '开' : '关'))

    top.append(info, toggleLabel)

    const desc = el('p', 'ext-desc', record.manifest.description)

    const caps = el('ul', 'ext-caps')
    caps.setAttribute('aria-label', `${record.manifest.name} 声明的权限`)
    if (!record.manifest.capabilities.length) {
      caps.append(el('li', 'ext-cap', '无额外权限'))
    }
    else {
      for (const cap of record.manifest.capabilities) {
        const meta = CAPABILITY_INFO[cap]
        const chip = el('li', 'ext-cap', meta.label)
        chip.title = meta.description
        caps.append(chip)
      }
    }

    card.append(top, desc, caps)

    if (record.error) {
      const box = el('div', 'ext-error-box')
      box.setAttribute('role', 'alert')
      const phase = PHASE_LABELS[record.error.phase] ?? record.error.phase
      box.append(
        el('strong', undefined, `${phase}发生异常，已自动隔离停用：`),
        el('span', undefined, record.error.message),
      )
      const retry = el('button', 'ext-inline-btn', '重试启用')
      retry.type = 'button'
      retry.addEventListener('click', () => {
        manager.retry(record.manifest.id)
      })
      box.append(retry)
      card.append(box)
    }

    if (record.removable) {
      const foot = el('div', 'ext-card-foot')
      const idText = el('span', 'ext-id', `ID: ${record.manifest.id}`)
      const removeBtn = el('button', 'ext-inline-btn ext-remove-btn', '卸载')
      removeBtn.type = 'button'
      removeBtn.setAttribute('aria-label', `卸载 ${record.manifest.name}`)
      removeBtn.addEventListener('click', () => {
        manager.unregister(record.manifest.id)
        options.onCustomRemove(record.manifest.id)
        options.onFeedback?.(`已卸载扩展「${record.manifest.name}」`)
      })
      foot.append(idText, removeBtn)
      card.append(foot)
    }

    return card
  }

  function render() {
    const records = manager.getRecords()
    const enabledCount = records.filter(record => record.enabled).length
    const errorCount = records.filter(record => record.status === 'error').length
    summaryEl.textContent = errorCount > 0
      ? `已安装 ${records.length} 项 · 启用 ${enabledCount} 项 · 异常 ${errorCount} 项（不影响剧情存档）`
      : `已安装 ${records.length} 项 · 启用 ${enabledCount} 项 · 独立偏好保存，不影响剧情存档`

    listEl.replaceChildren(...records.map(renderCard))
    disableAllBtn.disabled = enabledCount === 0
  }

  function registerFromRaw(raw: string) {
    const existingIds = new Set<string>(reservedIds)
    for (const record of manager.getRecords())
      existingIds.add(record.manifest.id)

    const result = parseCustomExtensionJson(raw, existingIds)
    if (!result.ok) {
      setImportStatus(result.error, true)
      return
    }
    try {
      manager.register(result.extension, {
        source: 'custom-json',
        removable: true,
        initialEnabled: result.spec.manifest.defaultEnabled,
      })
      options.onCustomRegister(result.spec)
      setImportStatus(`已安全注册「${result.spec.manifest.name}」(${result.spec.manifest.id})。`, false)
      textarea.value = ''
    }
    catch (error) {
      setImportStatus(error instanceof Error ? error.message : String(error), true)
    }
  }

  const onSample = () => {
    textarea.value = SAMPLE_CUSTOM_EXTENSION_JSON
    setImportStatus('已填入示例扩展 JSON，可修改后点击「校验并注册」。', false)
  }

  const onImport = () => {
    registerFromRaw(textarea.value)
  }

  const onFileChange = async () => {
    const file = fileInput.files?.[0]
    fileInput.value = ''
    if (!file)
      return
    const rejected = validateCustomExtensionFile(file.name)
    if (rejected) {
      setImportStatus(rejected.error, true)
      return
    }
    try {
      const content = await file.text()
      textarea.value = content
      registerFromRaw(content)
    }
    catch {
      setImportStatus('无法读取所选文件，请检查文件权限后重试。', true)
    }
  }

  const onDisableAll = () => {
    manager.disableAll()
    setImportStatus('已停用全部扩展，剧情进度与存档未受影响。', false)
  }

  const onClose = () => {
    dialog.close()
  }

  sampleBtn.addEventListener('click', onSample)
  importBtn.addEventListener('click', onImport)
  fileInput.addEventListener('change', onFileChange)
  disableAllBtn.addEventListener('click', onDisableAll)
  closeBtn.addEventListener('click', onClose)

  const unsubscribe = manager.subscribe(() => {
    if (dialog.open)
      render()
  })

  function open() {
    setImportStatus('', false)
    render()
    if (!dialog.open)
      dialog.showModal()
    closeBtn.focus({ preventScroll: true })
  }

  function dispose() {
    unsubscribe()
    sampleBtn.removeEventListener('click', onSample)
    importBtn.removeEventListener('click', onImport)
    fileInput.removeEventListener('change', onFileChange)
    disableAllBtn.removeEventListener('click', onDisableAll)
    closeBtn.removeEventListener('click', onClose)
  }

  return { open, render, dispose }
}
