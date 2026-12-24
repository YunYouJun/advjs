<script setup lang="ts">
import { useRoute } from 'vitepress'
import { computed } from 'vue'

const route = useRoute()
const english = computed(() => route.path.startsWith('/en/'))
// Keep even a malformed /en//… path on this site.
const counterpart = computed(() => route.path.replace(/^\/en\/+/, '/'))
</script>

<template>
  <main class="missing" :lang="english ? 'en' : 'zh-CN'">
    <p class="code">
      404
    </p>
    <h1>{{ english ? "This page isn't available in English" : '找不到这个页面' }}</h1>
    <nav v-if="english" aria-label="Alternative pages">
      <a class="primary" :href="counterpart" hreflang="zh-CN">Try the Chinese version</a>
      <a href="/en/">Home</a>
      <a href="/en/guide/">English guide</a>
    </nav>
    <nav v-else aria-label="其他页面">
      <a class="primary" href="/">回到首页</a>
      <a href="/guide/">阅读指南</a>
    </nav>
  </main>
</template>

<style scoped>
.missing {
  max-width: 40rem;
  margin: 0 auto;
  padding: 16vh 24px;
  text-align: center;
}

.code {
  font: 600 16px var(--vp-font-family-mono);
  letter-spacing: 0.16em;
  color: var(--vp-c-text-2);
}

h1 {
  margin: 16px 0 32px;
  font: 700 clamp(28px, 5vw, 40px) / 1.25 var(--adv-font-story);
  text-wrap: balance;
}

:lang(en) h1 {
  font-family: var(--adv-font-story-latin);
}

nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 12px 24px;
  color: var(--vp-c-brand-1);
  font-weight: 600;
}

.primary {
  padding: 10px 18px;
  border-radius: 8px;
  background: var(--vp-c-brand-1);
  color: var(--vp-c-bg);
}

a:hover {
  text-decoration: underline;
  text-underline-offset: 4px;
}
</style>
