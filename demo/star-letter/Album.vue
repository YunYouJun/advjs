<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { prints } from './album'
import { useLocale } from './locale'
import TravelDialog from './TravelDialog.vue'

const props = defineProps<{
  unlocked: readonly string[]
  illustrated: boolean
  preview: (id: string) => Promise<string | undefined>
}>()
const emit = defineEmits<{ close: [] }>()
const { t } = useLocale()
const selection = shallowRef<string>()
const url = shallowRef<string>()
const loading = shallowRef(false)
const current = computed(() => prints.find(item => item.id === selection.value))

async function view(id: string) {
  selection.value = id
  url.value = undefined
  if (!props.illustrated)
    return
  loading.value = true
  const src = await props.preview(id)
  if (id === selection.value) {
    url.value = src
    loading.value = false
  }
}
</script>

<template>
  <TravelDialog :title="t('旅程册')" style="--dialog-width: 42rem" @close="emit('close')">
    <p>
      <span>{{ t('集章进度') }}</span>
      <b>{{ unlocked.length }} / {{ prints.length }}</b>
    </p>
    <div class="stamps">
      <button
        v-for="(print, i) in prints"
        :key="print.id"
        type="button" tabindex="0" :disabled="!unlocked.includes(print.id)"
        :aria-pressed="selection === print.id" :class="{ primary: selection === print.id }" @click="view(print.id)"
      >
        <small>{{ i >= 6 ? '✦' : `0${i + 1}` }}</small>
        {{ unlocked.includes(print.id) ? t(print.title) : t('未收集') }}
      </button>
    </div>
    <div aria-live="polite" class="caption">
      <template v-if="current">
        <span v-if="loading">{{ t('插画载入中…') }}</span>
        <img v-else-if="url" :src="url" :alt="t(current.title)">
        <button v-else-if="illustrated" type="button" tabindex="0" @click="view(current.id)">
          {{ t('插画未载入 · 重试') }}
        </button>
        <p>{{ t(current.note) }}</p>
      </template>
      <span v-else>{{ t('读完每站故事和两种结局，收集属于你的印章。') }}</span>
    </div>
  </TravelDialog>
</template>

<style scoped>
.stamps {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.stamps button {
  display: flex;
  align-items: center;
  text-align: left;
  padding: 7px 10px;
  gap: 8px;
  line-height: 1.25;
}
small {
  font-variant-numeric: tabular-nums;
  font-size: 12px;
}
p {
  margin: 0 0 12px;
}
b {
  float: right;
  color: var(--adv-theme-gold);
}
.caption {
  margin: 16px 0 0;
  font-family: 'Songti SC', 'Noto Serif CJK SC', serif;
}
img {
  display: block;
  margin-bottom: 12px;
  width: 100%;
  max-height: 34svh;
  object-fit: contain;
}
@media (width <= 450px) {
  .stamps button {
    font-size: 14px;
    padding: 6px;
    gap: 4px;
  }
}
</style>
