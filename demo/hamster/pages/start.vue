<script setup lang="ts">
import { useAdvContext, useAdvStartActions, useGameConfig } from '@advjs/client'
import { computed, ref } from 'vue'

const game = useGameConfig()
const actions = useAdvStartActions()
const { $adv } = useAdvContext()
const failed = ref(false)
const echoUnlocked = computed(() => Boolean(
  $adv.progression?.restore(game.value.variables ?? {}).canonicalCompleted,
))
const cover = computed(() => {
  const fallback = game.value.scenes.find(scene => scene.id === 'starfield-room')
  return !failed.value && game.value.cover ? game.value.cover : fallback?.type === 'image' ? fallback.src : undefined
})

function begin(nodeId: 'summer-afternoon' | 'echo-simulation') {
  actions.startGame({ chapterId: 'hamster-cage', nodeId })
}
</script>

<template>
  <main class="hamster-start">
    <img v-if="cover" class="key-art" :src="cover" alt="" fetchpriority="high" @error="failed = true">
    <div class="composition">
      <h1>
        <span>仓鼠</span>
        <small>星海回声</small>
      </h1>

      <nav aria-label="开始菜单">
        <div class="routes">
          <button type="button" @click="begin('summer-afternoon')">
            <i class="i-ri-play-fill" aria-hidden="true" />
            开始观测
          </button>
          <button v-if="echoUnlocked" type="button" @click="begin('echo-simulation')">
            <i class="i-ri-restart-line" aria-hidden="true" />
            回声演算
          </button>
        </div>
        <div class="menu">
          <button type="button" @click="actions.openLoadGame">
            <i class="i-ri-folder-open-line" aria-hidden="true" />
            读取记录
          </button>
          <button type="button" @click="actions.openFlowChart">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M3 19 16 4l5 15Z" fill="none" stroke="currentColor" stroke-width="1.2" />
              <circle cx="3" cy="19" r="2.4" />
              <circle cx="16" cy="4" r="2.4" />
              <circle cx="21" cy="19" r="2.4" />
            </svg>
            章节星图
          </button>
          <button type="button" @click="actions.openSettings">
            <i class="i-ri-settings-3-line" aria-hidden="true" />
            设置
          </button>
          <RouterLink to="/gallery">
            <i class="i-ri-image-line" aria-hidden="true" />
            CG 回廊
          </RouterLink>
          <RouterLink to="/extras">
            <i class="i-ri-book-open-line" aria-hidden="true" />
            观测附录
          </RouterLink>
          <RouterLink to="/credits">
            <i class="i-ri-information-line" aria-hidden="true" />
            关于
          </RouterLink>
        </div>
      </nav>
    </div>
    <AdvGameModals />
  </main>
</template>

<route lang="yaml">
meta:
  layout: fullscreen
</route>

<style scoped lang="scss">
.hamster-start {
  --ink: var(--adv-theme-paper, #fff9ed);
  --gold: var(--adv-theme-star, #ffda8d);
  --night: var(--adv-theme-night, #090f24);
  position: relative;
  display: flex;
  isolation: isolate;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: max(1rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right))
    max(1rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
  overflow: auto;
  background: var(--night);
  color: var(--ink);
  font-family: var(--adv-font-serif, 'Songti SC', serif);
  text-shadow: 0 2px 12px #060b20;
  container: title / size;
}

.key-art {
  position: absolute;
  z-index: -2;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 65% 50%;
}

.composition {
  display: grid;
  width: clamp(21rem, 34cqw, 35rem);
  gap: clamp(1.25rem, 8cqh, 5.5rem);
  margin: auto auto auto 3cqw;
  padding-bottom: 9cqh;
}

h1 {
  display: grid;
  justify-items: center;
  width: max-content;
  max-width: 100%;
  margin: 0;
  font-size: min(10.3cqw, 20cqh, 11rem);
  font-weight: 700;
  letter-spacing: 0.13em;
  line-height: 1.08;
}

h1 span {
  margin-right: -0.13em;
}

small {
  display: flex;
  align-items: center;
  gap: 0.6em;
  margin-top: 0.35em;
  color: var(--gold);
  font-size: 0.245em;
  letter-spacing: 0.4em;
  line-height: 1.25;

  &::before,
  &::after {
    width: 1.95em;
    height: 1px;
    background: linear-gradient(90deg, transparent, currentColor);
    content: '';
  }

  &::after {
    margin-left: -0.4em;
    transform: scaleX(-1);
  }
}

nav {
  display: grid;
  gap: clamp(1rem, 4cqh, 3rem);
}

button,
a {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  justify-content: flex-start;
  gap: 0.56em;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: inherit;
  letter-spacing: inherit;
  line-height: 1.4;
  text-decoration: none;
  text-shadow: inherit;
  transition:
    color 160ms,
    text-shadow 160ms;

  &:hover,
  &:focus-visible {
    color: var(--gold);
    text-shadow: 0 0 14px rgb(255 203 106 / 66%);
  }

  &:focus-visible {
    border-radius: 3px;
    outline: 2px solid var(--gold);
    outline-offset: 3px;
  }
}

i,
svg {
  width: 1.32em;
  height: 1.32em;
  flex-shrink: 0;
}

svg {
  color: var(--gold);
}

.routes {
  display: grid;
  width: 80%;
  justify-items: center;
  gap: 0.26em;
  font-size: clamp(1.5rem, 2.7cqw, 2.8rem);
  font-weight: 600;
  letter-spacing: 0.17em;
  color: var(--gold);

  button {
    gap: 0.2em;
  }

  i {
    width: 1em;
    height: 1em;
    filter: drop-shadow(0 0 0.3em rgb(255 180 66 / 55%));
  }
}

.menu {
  display: grid;
  grid-template-columns: repeat(2, max-content) minmax(max-content, 1fr);
  gap: clamp(0.15rem, 2cqh, 1rem) clamp(0.75rem, 3.1cqw, 3.8rem);
  font-size: clamp(0.96rem, 1.48cqw, 1.38rem);
  font-weight: 500;
  letter-spacing: 0.065em;
}

@container title (min-aspect-ratio: 21/10) {
  .key-art {
    object-position: 65% 42%;
  }
}

@container title (max-height: 470px) and (orientation: landscape) {
  .composition {
    gap: 3cqh;
    margin-left: 1.5cqw;
    padding-bottom: 0;
  }

  nav {
    gap: 1cqh;
  }

  h1 {
    font-size: min(10cqw, 17cqh);
  }

  .routes {
    display: flex;
    flex-wrap: wrap;
    width: 100%;
    padding-left: 2.6cqw;
    gap: 0 0.8em;
    font-size: clamp(1rem, 2.7cqw, 1.38rem);
  }

  .menu {
    gap: 0 2.1cqw;
    font-size: clamp(0.8rem, 1.8cqw, 0.98rem);
    letter-spacing: 0.02em;
  }
}

@container title (max-aspect-ratio: 13/10) {
  .key-art {
    height: 69%;
    object-position: 69% 41%;
    mask-image: linear-gradient(black 71%, transparent 100%);
  }

  .composition {
    width: min(98cqw, 31rem);
    margin: auto auto 0;
    gap: clamp(0.75rem, 3cqh, 1.8rem);
    justify-items: center;
    padding-block: 38cqh max(1.1rem, 2cqh);
  }

  h1 {
    font-size: min(22cqw, 10.7cqh, 7.5rem);
  }

  nav {
    width: 100%;
    gap: clamp(0.4rem, 2.2cqh, 1.6rem);
  }

  .menu {
    justify-content: space-around;
    grid-template-columns: repeat(3, max-content);
    gap: 0.2em 0.35em;
    font-size: clamp(0.8rem, 4.05cqw, 1.21rem);
    letter-spacing: 0.03em;
  }

  .routes {
    justify-content: center;
    grid-auto-flow: column;
    width: 100%;
    gap: 0 1em;
    font-size: min(6.9cqw, 2rem);

    &:has(button + button) {
      font-size: min(5.3cqw, 1.6rem);
    }
  }
}

@container title (max-height: 610px) and (max-aspect-ratio: 13/10) {
  .key-art {
    height: 58%;
  }

  .composition {
    padding-bottom: 0;
    gap: 0.5rem;
  }

  nav {
    gap: 0.25rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  button,
  a {
    transition: none;
  }
}
</style>
