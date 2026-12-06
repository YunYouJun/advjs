import { reactive } from 'vue'

export type StudioToastColor = 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'medium'

export interface StudioToastButton {
  text: string
  role?: 'cancel' | string
  handler?: () => void | boolean | Promise<void | boolean>
}

export interface StudioToastOptions {
  message: string
  duration?: number
  position?: 'top' | 'bottom'
  color?: StudioToastColor
  buttons?: StudioToastButton[]
}

export interface StudioToastItem extends Required<Pick<StudioToastOptions, 'message' | 'duration' | 'position' | 'color'>> {
  id: number
  buttons: StudioToastButton[]
}

export interface StudioAlertInput {
  name: string
  type?: 'text' | 'url' | 'textarea' | 'number' | 'password' | 'email'
  placeholder?: string
  value?: string | number
  label?: string
}

export interface StudioAlertButton {
  text: string
  role?: 'cancel' | 'destructive' | 'confirm' | string
  cssClass?: string
  handler?: (values: Record<string, string>) => void | boolean | Promise<void | boolean>
}

export interface StudioAlertOptions {
  header?: string
  subHeader?: string
  message?: string
  inputs?: StudioAlertInput[]
  buttons?: Array<string | StudioAlertButton>
  backdropDismiss?: boolean
}

export interface StudioActionSheetButton<T = unknown> {
  text: string
  role?: 'cancel' | 'destructive' | string
  icon?: string
  data?: T
  handler?: () => void | boolean | Promise<void | boolean>
}

export interface StudioActionSheetOptions<T = unknown> {
  header?: string
  subHeader?: string
  buttons: StudioActionSheetButton<T>[]
  backdropDismiss?: boolean
}

export interface StudioOverlayResult<T = unknown> {
  role?: string
  data?: T
}

interface ActiveAlert {
  id: number
  header: string
  subHeader: string
  message: string
  inputs: StudioAlertInput[]
  values: Record<string, string>
  buttons: StudioAlertButton[]
  backdropDismiss: boolean
  resolve: (result: StudioOverlayResult<Record<string, string>>) => void
}

interface ActiveActionSheet {
  id: number
  header: string
  subHeader: string
  buttons: StudioActionSheetButton[]
  backdropDismiss: boolean
  resolve: (result: StudioOverlayResult<any>) => void
}

let nextOverlayId = 1
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>()

export const studioOverlayState = reactive<{
  toasts: StudioToastItem[]
  alert: ActiveAlert | null
  actionSheet: ActiveActionSheet | null
}>({
  toasts: [],
  alert: null,
  actionSheet: null,
})

export function dismissToast(id: number): void {
  const timer = toastTimers.get(id)
  if (timer) {
    clearTimeout(timer)
    toastTimers.delete(id)
  }
  const index = studioOverlayState.toasts.findIndex(item => item.id === id)
  if (index >= 0)
    studioOverlayState.toasts.splice(index, 1)
}

export function showToast(options: StudioToastOptions | string): number {
  const normalized: StudioToastOptions = typeof options === 'string' ? { message: options } : options
  const id = nextOverlayId++
  const duration = normalized.duration ?? 2200
  const item: StudioToastItem = {
    id,
    message: normalized.message,
    duration,
    position: normalized.position ?? 'bottom',
    color: normalized.color ?? 'default',
    buttons: normalized.buttons ?? [],
  }
  studioOverlayState.toasts.push(item)
  if (duration > 0) {
    const timer = setTimeout(dismissToast, duration, id)
    toastTimers.set(id, timer)
  }
  return id
}

function normalizeAlertButton(button: string | StudioAlertButton): StudioAlertButton {
  return typeof button === 'string' ? { text: button } : button
}

export function showAlert(options: StudioAlertOptions): Promise<StudioOverlayResult<Record<string, string>>> {
  if (studioOverlayState.alert) {
    studioOverlayState.alert.resolve({ role: 'cancel' })
    studioOverlayState.alert = null
  }
  const inputs = options.inputs ?? []
  const values: Record<string, string> = {}
  for (const input of inputs)
    values[input.name] = input.value !== undefined ? String(input.value) : ''

  const buttons = (options.buttons && options.buttons.length > 0)
    ? options.buttons.map(normalizeAlertButton)
    : [{ text: 'OK', role: 'confirm' }]

  return new Promise((resolve) => {
    studioOverlayState.alert = {
      id: nextOverlayId++,
      header: options.header ?? '',
      subHeader: options.subHeader ?? '',
      message: options.message ?? '',
      inputs,
      values,
      buttons,
      backdropDismiss: options.backdropDismiss ?? true,
      resolve,
    }
  })
}

export async function resolveActiveAlert(button?: StudioAlertButton): Promise<void> {
  const active = studioOverlayState.alert
  if (!active)
    return
  const valuesCopy = { ...active.values }
  if (button?.handler) {
    const result = await button.handler(valuesCopy)
    if (result === false)
      return
  }
  if (studioOverlayState.alert === active)
    studioOverlayState.alert = null
  active.resolve({
    role: button?.role ?? 'confirm',
    data: valuesCopy,
  })
}

export function showActionSheet<T = unknown>(options: StudioActionSheetOptions<T>): Promise<StudioOverlayResult<T>> {
  if (studioOverlayState.actionSheet) {
    studioOverlayState.actionSheet.resolve({ role: 'cancel' })
    studioOverlayState.actionSheet = null
  }
  return new Promise((resolve) => {
    studioOverlayState.actionSheet = {
      id: nextOverlayId++,
      header: options.header ?? '',
      subHeader: options.subHeader ?? '',
      buttons: options.buttons,
      backdropDismiss: options.backdropDismiss ?? true,
      resolve,
    }
  })
}

export async function resolveActiveActionSheet(button?: StudioActionSheetButton): Promise<void> {
  const active = studioOverlayState.actionSheet
  if (!active)
    return
  if (button?.handler) {
    const result = await button.handler()
    if (result === false)
      return
  }
  if (studioOverlayState.actionSheet === active)
    studioOverlayState.actionSheet = null
  active.resolve({
    role: button?.role ?? (button ? 'selected' : 'cancel'),
    data: button?.data,
  })
}

export function resetStudioOverlays(): void {
  for (const timer of toastTimers.values())
    clearTimeout(timer)
  toastTimers.clear()
  studioOverlayState.toasts.splice(0, studioOverlayState.toasts.length)
  if (studioOverlayState.alert) {
    studioOverlayState.alert.resolve({ role: 'cancel' })
    studioOverlayState.alert = null
  }
  if (studioOverlayState.actionSheet) {
    studioOverlayState.actionSheet.resolve({ role: 'cancel' })
    studioOverlayState.actionSheet = null
  }
}
