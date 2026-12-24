import type { VrmStage } from '../setup'
import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import { setup } from '../setup'

export const useVrmStore = defineStore('vrm', () => {
  const stage = shallowRef<VrmStage>()
  const fileName = ref('')
  const loading = ref(false)
  const error = ref<'format' | 'load' | 'webgl'>()
  let viewport: ReturnType<typeof setup> | undefined

  function mount(canvas: HTMLCanvasElement) {
    error.value = undefined
    try {
      viewport = setup(canvas)
      void open()
    }
    catch {
      error.value = 'webgl'
    }
  }

  async function open(file?: File) {
    if (!viewport || loading.value)
      return
    if (file && !/\.vrm$/i.test(file.name)) {
      error.value = 'format'
      return
    }
    const current = viewport
    loading.value = true
    error.value = undefined
    try {
      const next = await current.open(file)
      if (current === viewport) {
        stage.value = next
        fileName.value = file?.name ?? ''
      }
    }
    catch {
      if (current === viewport)
        error.value = 'load'
    }
    finally {
      if (current === viewport)
        loading.value = false
    }
  }

  function dispose() {
    viewport?.dispose()
    viewport = undefined
    stage.value = undefined
    fileName.value = ''
    loading.value = false
  }

  return { stage, fileName, loading, error, mount, open, dispose }
})
