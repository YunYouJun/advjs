<script setup lang="ts">
import AdvThemeScope from '../components/internals/AdvThemeScope.vue'
import { useAdvContext } from '../composables'
import { useExtrasI18n } from '../composables/useExtrasI18n'

const { $adv } = useAdvContext()
const { t } = useExtrasI18n()
</script>

<template>
  <AdvThemeScope as="div" class="adv-gallery-page" :theme="$adv.themeConfig.value">
    <RouterLink class="adv-gallery-page__back" to="/start">
      {{ t('gallery.back') }}
    </RouterLink>
    <AdvGallery />
  </AdvThemeScope>
</template>

<route lang="yaml">
meta:
  layout: fullscreen
</route>

<style scoped lang="scss">
@use '../styles/extras-page.scss' as subpage;

.adv-gallery-page {
  @include subpage.page(--adv-theme-gallery-background, min-height);
}

.adv-gallery-page__back {
  @include subpage.back-link(--adv-theme-gallery-accent, --adv-gallery-accent);
}
</style>
