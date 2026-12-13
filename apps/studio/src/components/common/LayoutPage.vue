<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import SBackButton from '../ui/SBackButton.vue'
import SContent from '../ui/SContent.vue'
import SFooter from '../ui/SFooter.vue'
import SHeader from '../ui/SHeader.vue'
import SPage from '../ui/SPage.vue'
import SToolbar from '../ui/SToolbar.vue'

withDefaults(defineProps<{
  title?: string
  subtitle?: string
  defaultHref?: string
  showBackButton?: boolean
  fullscreen?: boolean
  scrollY?: boolean
}>(), {
  title: undefined,
  subtitle: undefined,
  defaultHref: undefined,
  showBackButton: false,
  fullscreen: true,
  scrollY: undefined,
})

const { t } = useI18n()
const contentRef = ref<InstanceType<typeof SContent> | null>(null)

defineExpose({
  contentRef,
})
</script>

<template>
  <SPage>
    <SHeader>
      <SToolbar>
        <template v-if="showBackButton || $slots.start" #start>
          <slot name="start">
            <SBackButton v-if="showBackButton" :text="t('common.back')" :default-href="defaultHref" />
          </slot>
        </template>

        <div class="layout-page-title">
          <div class="layout-page-title__main">
            <slot name="title">
              {{ title }}
            </slot>
          </div>
          <div v-if="subtitle || $slots.subtitle" class="layout-page-subtitle">
            <slot name="subtitle">
              {{ subtitle }}
            </slot>
          </div>
        </div>

        <template v-if="$slots.end" #end>
          <slot name="end" />
        </template>
      </SToolbar>
      <slot name="header-extra" />
    </SHeader>

    <SContent ref="contentRef" :fullscreen="fullscreen" :scroll-y="scrollY !== false">
      <slot />
    </SContent>

    <SFooter v-if="$slots.footer">
      <slot name="footer" />
    </SFooter>
  </SPage>
</template>

<style scoped>
.layout-page-title {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.layout-page-title__main {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.layout-page-subtitle {
  font-size: var(--adv-font-caption);
  font-weight: normal;
  color: var(--adv-text-tertiary);
  line-height: 1.2;
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
