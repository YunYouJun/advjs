<script setup lang="ts">
import AdvThemeScope from '../components/internals/AdvThemeScope.vue'
import { useAdvContext } from '../composables'
import { useExtrasI18n } from '../composables/useExtrasI18n'

const { $adv } = useAdvContext()
const { t } = useExtrasI18n()
</script>

<template>
  <AdvThemeScope as="div" class="adv-extras-page" :theme="$adv.themeConfig.value">
    <RouterLink class="adv-extras-page__back" to="/start">
      {{ t('extras.back') }}
    </RouterLink>
    <AdvExtras />
  </AdvThemeScope>
</template>

<route lang="yaml">
meta:
  layout: fullscreen
</route>

<style scoped lang="scss">
@use '../styles/extras-page.scss' as subpage;

.adv-extras-page {
  @include subpage.page(--adv-theme-extras-background, height);
}

.adv-extras-page__back {
  @include subpage.back-link(--adv-theme-extras-accent, --adv-theme-extras-accent);
}
</style>
