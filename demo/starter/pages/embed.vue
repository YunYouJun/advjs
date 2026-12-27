<script setup lang="ts">
import { ref, useTemplateRef } from 'vue'

const phone = ref(false)
const field = useTemplateRef<HTMLTextAreaElement>('field')
const copyMessage = ref('')
// Respect subdirectory deployments. Never reflect query parameters into copied markup.
const url = new URL(location.href)
url.search = ''
url.hash = '/preview'
const src = url.href
const snippet = `<iframe src="${src.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}" title="窗边的来信 · ADV.JS 试玩" style="width:100%;height:clamp(400px,75dvh,760px);border:0" allowfullscreen></iframe>`

async function copy() {
  try {
    await navigator.clipboard.writeText(snippet)
    copyMessage.value = '已复制'
  }
  catch {
    field.value?.focus()
    field.value?.select()
    copyMessage.value = '已选中，请手动复制'
  }
}
</script>

<template>
  <main class="playtest">
    <div class="sheet">
      <header>
        <h1>
          <svg width="27" height="23" viewBox="0 0 27 23" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
            <rect x="1" y="3" width="25" height="17" rx="2" />
            <path d="M2 4l11.5 9L25 4M2 19l8-8m7 0 8 8" />
          </svg>
          窗边的来信
        </h1>
        <div class="sizes" role="group" aria-label="画面宽度">
          <button type="button" :aria-pressed="!phone" @click="phone = false">
            自适应
          </button>
          <button type="button" :aria-pressed="phone" @click="phone = true">
            手机
          </button>
        </div>
        <a :href="src" target="_blank" rel="noopener">独立试玩 <span aria-hidden="true">↗</span></a>
      </header>
      <div class="stage" :class="{ phone }">
        <iframe :src="src" title="窗边的来信 · ADV.JS 试玩" allowfullscreen />
      </div>
      <section aria-labelledby="embed-title">
        <div>
          <h2 id="embed-title">
            嵌入网页
          </h2>
          <p>点击画面或按空格推进，刷新后重新开始。试玩存档仅在当前画面内有效。</p>
        </div>
        <button type="button" class="copy" @click="copy">
          复制嵌入代码
        </button>
        <textarea ref="field" rows="2" aria-label="嵌入代码" spellcheck="false" :value="snippet" readonly @focus="field?.select()" />
        <output aria-live="polite">{{ copyMessage }}</output>
      </section>
    </div>
  </main>
</template>

<style scoped>
.playtest {
  position: fixed;
  inset: 0;
  overflow: auto;
  color-scheme: light;
  background: #f5f6f4;
  color: #202f3a;
  text-align: left;
  font:
    14px/1.55 system-ui,
    sans-serif;
  --accent: #235d79;
}

.sheet {
  width: min(1120px, 94%);
  margin: auto;
  padding-bottom: 2rem;
}

header,
h1,
.sizes {
  display: flex;
  align-items: center;
}

header {
  gap: 1.25rem;
  padding: 1.1rem 0;
}

h1 {
  gap: 0.65rem;
  margin: 0 auto 0 0;
  font: 650 clamp(18px, 2.1vw, 26px) / 1.2 serif;
  letter-spacing: 0.06em;
}

svg,
a {
  color: var(--accent);
}

a,
button {
  font-weight: 550;
  white-space: nowrap;
}

a:hover {
  text-decoration: underline;
}

.sizes {
  padding: 3px;
  background: #e5e9eb;
  border-radius: 7px;
}

button {
  cursor: pointer;
  padding: 0.42rem 0.85rem;
  border-radius: 5px;
}

button[aria-pressed='true'] {
  background: white;
  color: var(--accent);
  box-shadow: 0 1px 3px #152a3924;
}

.stage {
  background: #e0e5e6;
  overflow: hidden;
  border-radius: 8px;
}

iframe {
  display: block;
  width: 100%;
  height: clamp(400px, min(53vw, 74dvh), 640px);
  margin-inline: auto;
  border: 0;
}

.phone iframe {
  max-width: 390px;
  height: clamp(520px, 78dvh, 844px);
}

section {
  margin-top: 1.25rem;
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  gap: 0.75rem;
}

h2 {
  font-size: 17px;
  font-weight: 650;
}

p {
  color: #54646d;
}

.copy {
  color: white;
  background: var(--accent);
}

.copy:hover {
  background: #16465e;
}

textarea {
  grid-column: 1 / -1;
  width: 100%;
  box-sizing: border-box;
  min-height: 4.5rem;
  font: 13px/1.6 monospace;
  padding: 0.7rem;
  border-radius: 4px;
  color: #344951;
  background: #e8eded;
  resize: vertical;
}

@media (max-width: 620px) {
  .sheet {
    width: 100%;
  }

  header,
  section {
    padding: 0.85rem;
    gap: 0.6rem;
  }

  .stage {
    border-radius: 0;
  }

  iframe,
  .phone iframe {
    height: clamp(400px, 76dvh, 760px);
  }

  .sizes {
    display: none;
  }

  section {
    margin-top: 0;
  }

  p {
    margin-top: 0.35rem;
    font-size: 13px;
  }

  textarea {
    min-height: 7rem;
  }
}
</style>

<route lang="yaml">
meta:
  layout: false
</route>
