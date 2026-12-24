<script setup lang="ts">
import { useAdvContext, useGameConfig } from '@advjs/client'
import { computed } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const { $adv } = useAdvContext()
const game = useGameConfig()
const echo = computed(() => $adv.store.state.variables.storyMode === 'echo')
const ending = computed(() => game.value.endings?.items.find(item => item.id === $adv.store.state.variables.ending))
const art = computed(() => echo.value ? game.value.cover : game.value.gallery?.items.find(item => item.id === 'reality-workstation')?.src)
</script>

<template>
  <section class="hamster-end" aria-labelledby="hamster-end-title">
    <img v-if="art" :src="art" alt="">
    <div class="epilogue">
      <p class="eyebrow">
        {{ echo ? '回声演算' : ending?.title || '星光回响' }}
      </p>
      <h2 id="hamster-end-title">
        {{ echo ? ending?.title || '演算结束' : '观测归档完成' }}
      </h2>
      <p class="lead">
        {{ echo ? ending?.description : '最后一束星光已写入档案。回到标题，开启「回声演算」。' }}
      </p>
      <nav aria-label="结局菜单">
        <button type="button" @click="router.push('/start')">
          返回标题
        </button>
        <button type="button" @click="router.push('/extras')">
          观测附录
        </button>
        <button type="button" @click="router.push('/gallery')">
          查看 CG 回廊
        </button>
      </nav>
    </div>
  </section>
</template>

<style scoped lang="scss">
.hamster-end {
  position: absolute;
  z-index: 140;
  isolation: isolate;
  inset: 0;
  display: flex;
  overflow: auto;
  background: var(--adv-theme-night);
  color: var(--adv-theme-paper);
  font-family: var(--adv-font-serif);
  container: ending / size;

  &::before,
  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  img {
    z-index: -2;
    object-fit: cover;
    object-position: 70% center;
  }

  &::before {
    content: '';
    z-index: -1;
    background: linear-gradient(90deg, #070d20 0, rgb(7 13 32 / 84%) 34%, transparent 78%);
  }
}

.epilogue {
  width: 52cqw;
  margin: auto 0 auto max(6cqw, env(safe-area-inset-left));
  padding-block: max(1rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-bottom));
  text-align: left;
  text-shadow: 0 2px 8px #060b20;
}

.eyebrow {
  display: flex;
  align-items: center;
  gap: 0.8em;
  color: var(--adv-theme-star);
  letter-spacing: 0.22em;
  margin: 0;
  font-size: clamp(1rem, 1.55cqw, 1.8rem);

  &::after {
    content: '';
    width: 5em;
    height: 1px;
    background: linear-gradient(90deg, currentColor, transparent);
  }
}

h2 {
  margin: 0.35em 0 0.45em;
  font-size: min(7.1cqw, 13cqh, 6rem);
  font-weight: 600;
  line-height: 1.18;
  letter-spacing: 0.045em;
}

.lead {
  max-width: 24em;
  margin: 0;
  text-wrap: balance;
  font-size: clamp(1rem, 1.6cqw, 1.8rem);
  line-height: 1.85;
}

nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3em 1.35em;
  margin-top: min(6cqh, 3.2rem);
  font-size: clamp(1rem, 1.48cqw, 1.45rem);
}

button {
  min-height: 44px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-shadow: inherit;
  cursor: pointer;

  &:first-child {
    padding: 0.6em 1em;
    border: 1px solid var(--adv-theme-star);
    border-radius: 3px;
    color: var(--adv-theme-star);
    background: rgb(8 15 35 / 75%);
  }

  &:hover,
  &:focus-visible {
    color: var(--adv-theme-star);
    text-decoration: underline;
    text-underline-offset: 0.35em;
  }

  &:focus-visible {
    outline: 2px solid var(--adv-c-focus);
    outline-offset: 3px;
  }
}

@container ending (max-aspect-ratio: 13/10) {
  .hamster-end img {
    z-index: -1;
    height: 66%;
    mask-image: linear-gradient(black 60%, transparent);
  }

  .epilogue {
    width: min(90cqw, 36rem);
    margin: auto auto 0;
    padding-block: 37cqh max(6cqh, env(safe-area-inset-bottom));
    text-align: center;
  }

  .eyebrow {
    justify-content: center;

    &::after {
      display: none;
    }
  }

  h2 {
    font-size: min(11.5cqw, 7.5cqh, 5rem);
  }

  .lead {
    margin-inline: auto;
    text-wrap: balance;
  }

  nav {
    justify-content: center;
    gap: 0.25em 1em;
    margin-top: 3cqh;
    font-size: clamp(0.875rem, 4cqw, 1.15rem);
  }
}

@container ending (max-height: 450px) and (orientation: landscape) {
  .epilogue {
    width: 60cqw;
  }

  nav {
    gap: 0 1em;
    margin-top: 2cqh;
    font-size: 0.9rem;
  }
}
</style>
