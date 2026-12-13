<!--
  Short link redirect page.

  Route: `/s/:code`

  Resolves a short code via the CloudBase `shortlink` function
  and redirects to the target URL. Shows a spinner while loading
  and a graceful error if the link is not found.
-->
<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SButton from '../components/ui/SButton.vue'
import SContent from '../components/ui/SContent.vue'
import SPage from '../components/ui/SPage.vue'
import SSpinner from '../components/ui/SSpinner.vue'
import { useShortLink } from '../composables/useShortLink'

const route = useRoute()
const router = useRouter()
const { resolveShortLink } = useShortLink()

const isLoading = ref(true)
const notFound = ref(false)

let cloudApp: any = null
try {
  const { useCloudbase } = await import('../composables/useCloudbase')
  cloudApp = useCloudbase().app
}
catch {
  // CloudBase not configured
}

onMounted(async () => {
  const code = route.params.code as string
  if (!code || !cloudApp) {
    notFound.value = true
    isLoading.value = false
    return
  }

  const targetUrl = await resolveShortLink(cloudApp, code)
  if (targetUrl) {
    window.location.href = targetUrl
  }
  else {
    notFound.value = true
    isLoading.value = false
  }
})
</script>

<template>
  <SPage>
    <SContent class="shortlink-page">
      <div v-if="isLoading" class="shortlink-page__loading">
        <SSpinner />
        <p>Redirecting…</p>
      </div>
      <div v-else-if="notFound" class="shortlink-page__error">
        <div class="shortlink-page__icon">
          🔗
        </div>
        <h2>Link not found</h2>
        <p>This short link may have expired or does not exist.</p>
        <SButton variant="outline" @click="router.push('/')">
          Go to Studio
        </SButton>
      </div>
    </SContent>
  </SPage>
</template>

<style scoped>
.shortlink-page__loading,
.shortlink-page__error {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 48px 24px;
  gap: 12px;
  min-height: 50vh;
  color: var(--adv-text-secondary, #64748b);
}

.shortlink-page__icon {
  font-size: var(--adv-font-display-xl);
  opacity: 0.4;
}

.shortlink-page__error h2 {
  margin: 0;
  font-size: var(--adv-font-title);
  color: var(--adv-text-primary, #1a1a2e);
}

.shortlink-page__error p {
  max-width: 320px;
  line-height: 1.6;
  font-size: var(--adv-font-body-sm);
  margin: 0;
}
</style>
