<script setup lang="ts">
import { ref } from 'vue'
import { studioIcons } from './ui/icons'
import SChip from './ui/SChip.vue'
import SIcon from './ui/SIcon.vue'
import SInput from './ui/SInput.vue'

defineProps<{
  placeholder?: string
}>()

const model = defineModel<string[]>({ default: () => [] })

const inputValue = ref('')

function addTag() {
  const tag = inputValue.value.trim()
  if (tag && !model.value.includes(tag)) {
    model.value = [...model.value, tag]
  }
  inputValue.value = ''
}

function removeTag(index: number) {
  model.value = model.value.filter((_, i) => i !== index)
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault()
    addTag()
  }
}
</script>

<template>
  <div class="tags-input">
    <div v-if="model.length > 0" class="tags-input__chips">
      <button
        v-for="(tag, index) in model"
        :key="tag"
        type="button"
        class="tags-input__chip-btn"
        @click="removeTag(index)"
      >
        <SChip variant="primary" class="tags-input__chip">
          <span>{{ tag }}</span>
          <SIcon :icon="studioIcons.closeCircleFilled" class="tags-input__chip-icon" />
        </SChip>
      </button>
    </div>
    <SInput
      v-model="inputValue"
      size="sm"
      :placeholder="placeholder || 'Add tag...'"
      class="tags-input__input"
      @keydown="handleKeydown"
      @focusout="addTag"
    />
  </div>
</template>

<style scoped>
.tags-input {
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-xs);
  width: 100%;
}

.tags-input__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.tags-input__chip-btn {
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  border-radius: var(--adv-radius-full);
}

.tags-input__chip {
  height: 28px;
  font-size: var(--adv-font-caption);
  margin: 0;
}

.tags-input__chip-icon {
  font-size: 14px;
}

.tags-input__input {
  width: 100%;
  font-size: var(--adv-font-body-sm);
}
</style>
