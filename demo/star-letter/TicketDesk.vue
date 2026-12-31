<script setup lang="ts">
import type { Ticket } from './ticket'
import type { Slot } from './wallet'
import { shallowRef, useTemplateRef } from 'vue'
import { useLocale } from './locale'
import TravelDialog from './TravelDialog.vue'

const props = defineProps<{
  slots: Slot[]
  unsaved?: Ticket
  exportFile: (id: string) => Promise<{ raw: string, recovery: boolean }>
}>()
const emit = defineEmits<{
  load: [source: { raw: string } | { id: string }]
  close: []
}>()
const { locale, t } = useLocale()
const upload = useTemplateRef<HTMLInputElement>('upload')
const error = shallowRef('')

async function download(id?: string) {
  try {
    error.value = ''
    const { raw, recovery } = id ? await props.exportFile(id) : { raw: JSON.stringify(props.unsaved), recovery: false }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([raw], { type: 'application/json' }))
    link.download = `star-letter-${id ?? 'unsaved'}${recovery ? '-recovery' : ''}.json`
    link.click()
    if (recovery)
      error.value = '已导出原始备份，仅供修复，无法直接作为车票导入。'
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  catch {
    error.value = '无法导出这张车票，原档已保留。'
  }
}

async function readFile() {
  const file = upload.value?.files?.[0]
  if (!file)
    return
  try {
    emit('load', { raw: await file.text() })
  }
  catch {
    error.value = '无法打开文件，请重新选择。'
  }
}
</script>

<template>
  <TravelDialog :title="t('我的车票')" @close="emit('close')">
    <p>{{ t('导入或读取其他车票会另存为新进度，原件保留。') }}</p>
    <button v-if="unsaved" type="button" tabindex="0" class="primary" @click="download()">
      {{ t('导出未保存的进度') }}
    </button>
    <ul>
      <li v-for="slot in slots" :key="slot.id">
        <div>
          <strong>{{ t(slot.label) }}</strong>
          <small v-if="slot.active">{{ t('当前') }}</small>
          <time v-if="slot.updatedAt">{{ new Date(slot.updatedAt).toLocaleString(locale) }}</time>
        </div>
        <button type="button" tabindex="0" @click="download(slot.id)">
          {{ t(slot.unreadable ? '导出原始档' : '导出') }}
        </button>
        <button v-if="!slot.unreadable" type="button" tabindex="0" @click="emit('load', { id: slot.id })">
          {{ t('读取') }}
        </button>
      </li>
    </ul>
    <p v-if="error" role="alert">
      {{ t(error) }}
    </p>
    <input ref="upload" hidden type="file" accept="application/json,.json" :aria-label="t('备份文件')" @change="readFile">
    <button type="button" tabindex="0" class="primary" @click="upload?.click()">
      {{ t('导入车票') }}
    </button>
  </TravelDialog>
</template>

<style scoped>
li {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}
ul {
  margin: 0;
  padding: 0;
  margin-bottom: 16px;
}
li {
  padding: 12px 0;
  border-bottom: 1px solid #ffe1a340;
}
li div {
  min-width: 0;
  overflow-wrap: anywhere;
  flex: 1;
}
time {
  display: block;
  opacity: 0.8;
  font-size: 13px;
}
small {
  color: var(--adv-theme-gold);
  margin-left: 8px;
}
@media (width <= 450px) {
  li {
    flex-wrap: wrap;
  }
  li div {
    flex: 1 0 100%;
  }
  li button {
    flex: 1;
  }
}
</style>
