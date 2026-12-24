<script lang="ts" setup>
import AGUIDetails from '@advjs/gui/client/components/AGUIDetails.vue'

withDefaults(defineProps<{
  inPanel?: boolean
  title?: string
}>(), {
  title: 'Untitled',
  inPanel: true,
})
</script>

<template>
  <div class="agui-demo-block">
    <AGUIDetails v-if="inPanel" open :title="title">
      <slot />
    </AGUIDetails>
    <slot v-else />
  </div>
</template>

<style lang="scss">
.agui-demo-block {
  position: relative;
  width: 100%;
  margin: 20px 0;
  padding: var(--agui-space-2);
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--agui-c-bg-panel);
  color: var(--agui-c-text-1);
  font-family: var(--agui-font-family-ui);
  scrollbar-color: var(--agui-c-scrollbar) var(--agui-c-bg-soft);

  .agui-summary,
  .agui-hr {
    margin: 0;
  }

  .agui-hr {
    border-color: var(--agui-c-divider);
  }
}

@media (min-width: 640px) {
  .vp-doc .agui-demo-block:has(+ .language-vue, + .vp-code-block-title > .language-vue) {
    margin-bottom: 0;
    border-radius: 8px 8px 0 0;

    + .language-vue,
    + .vp-code-block-title .vp-code-block-title-bar {
      margin-top: 0;
      border-top: 0;
      border-top-left-radius: 0;
      border-top-right-radius: 0;
    }
  }
}
</style>
