<script setup lang="ts">
import { inject, nextTick } from 'vue'
import { playKey } from '../../composables/hero'
import { prefersReducedMotion, useHomeCopy } from '../../composables/home'

const emit = defineEmits<{ embed: [] }>()
const t = useHomeCopy()
const play = inject(playKey)!
const routes = ['workflow', 'play', 'compose']

async function visit(event: MouseEvent, id: string) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return
  event.preventDefault()
  if (id === 'play')
    return play()
  if (id === 'compose')
    emit('embed')
  await nextTick()
  const target = document.getElementById(id === 'compose' ? 'modular-tab-embed' : id)
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'instant' : 'smooth' })
}
</script>

<template>
  <nav class="start vp-raw" :aria-label="t.start.label">
    <ol>
      <li v-for="(id, i) in routes" :key="id">
        <a :href="`#${id}`" @click="visit($event, id)">
          <span class="h-hud">0{{ i + 1 }}</span>
          <strong>{{ t.start.routes[i].title }}</strong>
          <span class="sub">{{ t.start.routes[i].sub }}</span>
          <span class="arrow" aria-hidden="true">→</span>
        </a>
      </li>
    </ol>
  </nav>
</template>

<style scoped>
.start {
  max-width: calc(var(--h-max) + var(--h-gutter) * 2);
  margin: 20px auto 0;
  padding-inline: var(--h-gutter);
}
ol {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  padding: 0;
  margin: 0;
  list-style: none;
  border-block: 1px solid var(--vp-c-divider);
}
li + li {
  border-left: 1px solid var(--vp-c-divider);
}
a {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 62px;
  padding: 12px 16px;
  white-space: nowrap;
  font: 13px var(--h-system);
  color: var(--vp-c-text-2);
}
strong {
  font-size: 15px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}
.sub {
  overflow: hidden;
  text-overflow: ellipsis;
}
.h-hud {
  color: var(--vp-c-brand-1);
}
.arrow {
  margin-left: auto;
  color: var(--vp-c-text-3);
  transition: transform 200ms var(--h-ease);
}
a:hover {
  background: var(--vp-c-default-soft);
}
a:hover :is(.arrow, .h-hud) {
  color: var(--vp-c-text-1);
}
a:hover .arrow {
  transform: translateX(3px);
}
@media (max-width: 959px) {
  .sub {
    display: none;
  }
  a {
    height: 50px;
    padding-inline: 8px;
    gap: 6px;
    white-space: normal;
  }
}
@media (max-width: 639px) {
  .start {
    margin-top: 16px;
  }
  ol {
    grid-template-columns: 1fr;
  }
  li + li {
    border-left: 0;
    border-top: 1px solid var(--vp-c-divider);
  }
  a {
    height: auto;
    min-height: 48px;
  }
}
@media (prefers-reduced-motion: reduce) {
  a:hover .arrow {
    transition: none;
    transform: none;
  }
}
</style>
