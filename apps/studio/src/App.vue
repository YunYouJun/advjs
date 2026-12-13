<script setup lang="ts">
import { onMounted } from 'vue'
import { RouterView } from 'vue-router'
import ErrorBoundary from './components/ErrorBoundary.vue'
import OfflineBanner from './components/OfflineBanner.vue'
import OnboardingOverlay from './components/OnboardingOverlay.vue'
import TelemetryOptInPrompt from './components/TelemetryOptInPrompt.vue'
import StudioOverlayHost from './components/ui/StudioOverlayHost.vue'
import UpdatePrompt from './components/UpdatePrompt.vue'
import { useOnboardingTour } from './composables/useOnboardingTour'

const { autoStart } = useOnboardingTour()
onMounted(() => autoStart())
</script>

<template>
  <div class="studio-app">
    <OfflineBanner />
    <ErrorBoundary>
      <RouterView />
    </ErrorBoundary>
    <OnboardingOverlay />
    <UpdatePrompt />
    <TelemetryOptInPrompt />
    <StudioOverlayHost />
  </div>
</template>

<style scoped>
.studio-app {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--adv-surface-page);
  color: var(--adv-text-primary);
}
</style>
