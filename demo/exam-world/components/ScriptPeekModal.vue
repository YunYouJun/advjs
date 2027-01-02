<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { scriptSnippets } from '../data/script-snippets'

const open = defineModel<boolean>('open', { default: false })

const activeId = ref(scriptSnippets[0].id)
const copied = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | undefined

const activeSnippet = computed(() =>
  scriptSnippets.find(item => item.id === activeId.value) ?? scriptSnippets[0],
)

function closeModal() {
  open.value = false
}

function handleKeydown(event: KeyboardEvent) {
  if (open.value && event.key === 'Escape') {
    event.preventDefault()
    closeModal()
  }
}

async function copyCode() {
  try {
    await navigator.clipboard.writeText(activeSnippet.value.code)
    copied.value = true
    if (copyTimer)
      clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      copied.value = false
    }, 1800)
  }
  catch {
    copied.value = false
  }
}

watch(activeId, () => {
  copied.value = false
})

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
  if (copyTimer)
    clearTimeout(copyTimer)
})
</script>

<template>
  <div v-if="open" class="peek-backdrop" role="dialog" aria-modal="true" aria-labelledby="peek-title" @click.self="closeModal">
    <div class="peek-card">
      <header class="peek-head">
        <div>
          <span class="peek-kicker">Powered by ADV.JS</span>
          <h2 id="peek-title">
            偷看 .adv.md 剧本源码
          </h2>
        </div>
        <button type="button" class="peek-close" aria-label="关闭剧本预览" @click="closeModal">
          关闭
        </button>
      </header>

      <div class="peek-tabs" role="tablist" aria-label="剧本章节">
        <button
          v-for="item in scriptSnippets"
          :key="item.id"
          type="button"
          role="tab"
          class="peek-tab"
          :class="{ 'is-active': item.id === activeId }"
          :aria-selected="item.id === activeId"
          @click="activeId = item.id"
        >
          {{ item.label }}
        </button>
      </div>

      <p class="peek-meta">
        <code>{{ activeSnippet.file }}</code> — {{ activeSnippet.summary }}
      </p>

      <pre class="peek-code"><code>{{ activeSnippet.code }}</code></pre>

      <footer class="peek-foot">
        <a href="https://studio.advjs.org" target="_blank" rel="noopener noreferrer" class="peek-link">
          在 Studio 中创作
        </a>
        <a href="https://advjs.org" target="_blank" rel="noopener noreferrer" class="peek-link">
          了解 ADV.JS（advjs.org）
        </a>
        <a href="https://github.com/YunYouJun/advjs" target="_blank" rel="noopener noreferrer" class="peek-link">
          GitHub 源码
        </a>
        <button type="button" class="peek-copy" @click="copyCode">
          {{ copied ? '已复制片段' : '复制代码' }}
        </button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.peek-backdrop {
  position: fixed;
  inset: 0;
  z-index: 220;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: clamp(0.75rem, 3vw, 2rem);
  background: rgb(15 23 42 / 68%);
  backdrop-filter: blur(4px);
}

.peek-card {
  display: flex;
  flex-direction: column;
  width: min(100%, 48rem);
  max-height: min(92vh, 46rem);
  box-sizing: border-box;
  padding: clamp(1rem, 2.5vw, 1.5rem);
  border: 2px solid #1e2430;
  border-radius: 6px;
  background: #fdfbf4;
  color: #1e2430;
  box-shadow: 0 24px 48px rgb(15 23 42 / 34%);
  font-family: var(--adv-font-serif, 'Songti SC', serif);
}

.peek-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
}

.peek-kicker {
  display: inline-block;
  padding: 0.1rem 0.45rem;
  background: #b91c1c;
  color: #ffffff;
  font-family: monospace;
  font-size: 0.78rem;
  font-weight: 700;
}

.peek-head h2 {
  margin: 0.35rem 0 0;
  font-size: clamp(1.15rem, 2.4vw, 1.45rem);
}

.peek-close {
  min-height: 44px;
  padding: 0.45rem 0.9rem;
  border: 1.5px solid #1e2430;
  border-radius: 4px;
  background: #fffdf7;
  color: #1e2430;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.peek-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
  margin-top: 0.9rem;
}

.peek-tab {
  min-height: 44px;
  padding: 0.4rem 0.8rem;
  border: 1.5px solid #cbd5e1;
  border-radius: 4px;
  background: #f1e9d8;
  color: #1e2430;
  font: inherit;
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
}

.peek-tab.is-active {
  border-color: #b91c1c;
  background: #b91c1c;
  color: #ffffff;
}

.peek-meta {
  margin: 0.7rem 0 0.55rem;
  font-size: 0.88rem;
  line-height: 1.45;
  color: #475569;
}

.peek-meta code {
  padding: 0.08rem 0.3rem;
  border-radius: 3px;
  background: #f1e9d8;
  color: #1e2430;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.84em;
}

.peek-code {
  flex: 1;
  min-height: 12rem;
  margin: 0;
  padding: 0.9rem 1rem;
  overflow: auto;
  border: 1.5px solid #1e2430;
  border-radius: 4px;
  background: #1e2430;
  color: #f8fafc;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.85rem;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
}

.peek-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 0.65rem;
  margin-top: 0.85rem;
}

.peek-link {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 0.6rem;
  color: #1d4ed8;
  font-size: 0.9rem;
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: 0.2em;
}

.peek-copy {
  min-height: 44px;
  padding: 0.45rem 1rem;
  border: 1.5px solid #1e2430;
  border-radius: 4px;
  background: #fffdf7;
  color: #1e2430;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.peek-close:focus-visible,
.peek-tab:focus-visible,
.peek-link:focus-visible,
.peek-copy:focus-visible {
  outline: 2.5px solid #1d4ed8;
  outline-offset: 2px;
}
</style>
