<script setup lang="ts">
withDefaults(defineProps<{
  title?: string
  centered?: boolean
}>(), {
  title: '',
  centered: false,
})
</script>

<template>
  <div class="s-toolbar" :class="{ 's-toolbar--centered': centered }">
    <div v-if="$slots.start" class="s-toolbar__slot s-toolbar__slot--start">
      <slot name="start" />
    </div>
    <div class="s-toolbar__title">
      <slot>
        <span v-if="title" class="s-toolbar__title-text">{{ title }}</span>
      </slot>
    </div>
    <div v-if="$slots.end" class="s-toolbar__slot s-toolbar__slot--end">
      <slot name="end" />
    </div>
  </div>
</template>

<style scoped>
.s-toolbar {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--adv-space-xs);
  min-height: 48px;
  padding: 4px var(--adv-space-xs);
  box-sizing: border-box;
}

.s-toolbar__slot {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  z-index: 1;
}

.s-toolbar__title {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  padding: 0 var(--adv-space-xs);
  font-size: var(--adv-font-subtitle);
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--adv-text-primary);
}

.s-toolbar--centered .s-toolbar__title {
  justify-content: center;
  text-align: center;
}

.s-toolbar__title-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
