<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { useHero } from '../../../../composables/hero'
import { useParallax } from '../../../../composables/home'
import HomeTypewriter from '../../HomeTypewriter.vue'
import { useAlbum } from './album'

const {
  t,
  lines,
  choices,
  stage,
  inView,
  index,
  advances,
  headInstant,
  lineInstant,
  lineDone,
  lineDelay,
  auto,
  logOpen,
  backlog,
  advance,
  selectLine,
  openLog,
  closeLog,
  HEAD_SPEED,
  LINE_SPEED,
} = useHero({
  stage: useTemplateRef('stage'),
  logButton: useTemplateRef('logButton'),
  logClose: useTemplateRef('logClose'),
})

useParallax(stage)

const decades = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]
const { vintage, style: albumStyle } = useAlbum()
</script>

<template>
  <div ref="stage" class="stage lf" :style="albumStyle" :class="{ 'is-still': !inView }">
    <div class="quick-menu">
      <button type="button" class="lf-btn" :aria-pressed="vintage" @click="vintage = !vintage">
        {{ t.locale === 'en' ? 'Sepia' : '旧相纸' }}
      </button>
      <button type="button" class="lf-btn" :aria-pressed="auto" @click="auto = !auto">
        {{ t.ui.auto }}
      </button>
      <button ref="logButton" type="button" class="lf-btn" @click="openLog">
        {{ t.hero.log }}
      </button>
    </div>

    <div class="chronicle" @click="advance">
      <div class="ruler" aria-hidden="true">
        <div class="ruler-line" />
        <span
          v-for="year in decades"
          :key="year"
          class="tick"
          :class="{ 'is-active': year === index * 10 }"
          :style="{ left: `${year}%` }"
        >
          <i />
          <b>{{ year }}</b>
        </span>
      </div>

      <p class="eyebrow">
        <span>{{ t.hero.life.title }}</span>
        <span>{{ t.hero.life.sub }}</span>
      </p>

      <HomeTypewriter
        as="h1"
        class="headline"
        :text="t.hero.headline"
        :speed="HEAD_SPEED"
        :instant="headInstant"
        @done="headInstant = true"
      />

      <Transition name="fade" mode="out-in">
        <HomeTypewriter
          :key="advances"
          as="p"
          class="line"
          :text="lines[index]"
          :speed="LINE_SPEED"
          :delay="lineDelay"
          :instant="lineInstant"
          @done="lineDone = true"
        />
      </Transition>

      <nav class="menu" :aria-label="t.hero.life.menu" @click.stop>
        <a
          v-for="choice in choices"
          :key="choice.link"
          class="menu-item"
          :href="choice.link"
          :target="choice.external ? '_blank' : undefined"
          :rel="choice.external ? 'noreferrer' : undefined"
          @click="choice.onClick?.($event)"
        >
          <span class="label">{{ choice.label }}</span>
          <span class="sub">{{ choice.sub }}</span>
        </a>
      </nav>

      <div class="box-foot">
        <div class="pitch-tabs">
          <button
            v-for="(_, i) in lines"
            :key="i"
            type="button"
            class="pitch-tab"
            :class="{ 'is-here': i === index }"
            :aria-current="i === index ? 'step' : undefined"
            :aria-label="t.hero.pitchTabs[i]"
            :title="t.hero.pitchTabs[i]"
            @click.stop="selectLine(i)"
          >
            <i aria-hidden="true" />
            <span class="pitch-label">{{ t.hero.pitchTabs[i] }}</span>
          </button>
        </div>
        <button
          type="button"
          class="next"
          :aria-label="lineDone ? t.ui.next : t.ui.reveal"
          @click.stop="advance"
        >
          <span v-show="lineDone" class="h-next" />
        </button>
      </div>
    </div>

    <div
      v-if="logOpen"
      class="log"
      role="dialog"
      aria-modal="true"
      :aria-label="t.hero.logLabel"
    >
      <div class="log-head">
        <span>{{ t.hero.log }}</span>
        <button ref="logClose" type="button" class="lf-btn" @click="closeLog">
          {{ t.hero.close }}
        </button>
      </div>
      <ol class="log-list">
        <li>
          <p class="log-headline">
            {{ t.hero.headline }}
          </p>
        </li>
        <li v-for="line in backlog" :key="line">
          <p>{{ line }}</p>
        </li>
      </ol>
    </div>
  </div>
</template>

<style scoped>
.lf {
  --lf-paper: var(--adv-c-bg, #f3efe6);
  --lf-card: var(--adv-c-bg-alt, #fbf9f4);
  --lf-ink: var(--adv-c-text, #1e2421);
  --lf-mute: #65726c;
  --lf-sage: var(--adv-c-primary, #2f5e4e);
  --lf-ochre: #b57c2c;
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 20px;
  box-sizing: border-box;
  overflow: hidden;
  border-radius: 14px;
  color: var(--lf-ink);
  background: var(--lf-paper)
    url('https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/games/advjs-home/v1/life/courtyard.845403013fd7.webp')
    center 73% / cover;
  border: 1px solid rgba(47, 94, 78, 0.2);
}

@media (min-width: 640px) {
  .lf {
    min-height: max(620px, calc(100svh - var(--vp-nav-height) - var(--h-switcher) - 24px));
  }
}

@media (orientation: landscape) and (max-height: 500px) {
  .lf {
    min-height: 0;
  }
}

.quick-menu {
  position: absolute;
  top: 16px;
  right: 16px;
  z-index: 2;
  display: flex;
  gap: 8px;
}

.lf-btn {
  height: 30px;
  padding: 0 12px;
  border: 1px solid rgba(47, 94, 78, 0.35);
  border-radius: 6px;
  font-size: 13px;
  color: var(--lf-sage);
  cursor: pointer;
  background: var(--lf-card);
}

.lf-btn[aria-pressed='true'] {
  color: #fff;
  background: var(--lf-sage);
  border-color: var(--lf-sage);
}

.chronicle {
  position: relative;
  display: grid;
  gap: 20px;
  width: min(100%, 640px);
  margin: 0 2% 0 auto;
  padding: 32px 28px 28px;
  box-sizing: border-box;
  border-radius: 10px;
  background: var(--lf-card);
  box-shadow: 0 18px 40px -28px rgba(30, 36, 33, 0.45);
  border: 1px solid rgba(47, 94, 78, 0.16);
}

.ruler {
  position: relative;
  height: 34px;
  margin-inline: 8px;
}

.ruler-line {
  position: absolute;
  top: 10px;
  left: 0;
  right: 0;
  height: 1px;
  background: rgba(47, 94, 78, 0.35);
}

.tick {
  position: absolute;
  top: 0;
  display: grid;
  justify-items: center;
  gap: 4px;
  transform: translateX(-50%);
}

.tick i {
  display: block;
  width: 1px;
  height: 10px;
  margin-top: 5px;
  background: var(--lf-sage);
}

.tick b {
  font-family: var(--h-mono);
  font-size: 10px;
  font-weight: 500;
  color: var(--lf-mute);
}

.tick.is-active i {
  width: 6px;
  height: 6px;
  margin-top: 7px;
  border-radius: 50%;
  background: var(--lf-ochre);
}

.tick.is-active b {
  color: var(--lf-ochre);
  font-weight: 700;
}

.eyebrow {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  margin: 0;
  font-size: 12px;
  letter-spacing: 0.08em;
  color: var(--lf-sage);
}

.headline {
  margin: 0;
  font-family: var(--h-story);
  font-size: clamp(28px, 4vw, 44px);
  font-weight: 900;
  line-height: 1.25;
}

.line {
  margin: 0;
  min-height: 3.2em;
  font-size: 16px;
  line-height: 1.8;
  color: #36413c;
}

.menu {
  display: grid;
  gap: 10px;
}

@media (min-width: 640px) {
  .menu {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.menu-item {
  display: grid;
  gap: 2px;
  padding: 12px 14px;
  border: 1px solid rgba(47, 94, 78, 0.28);
  border-radius: 8px;
  color: var(--lf-ink);
  text-decoration: none;
  background: var(--lf-paper);
  transition:
    border-color 0.2s,
    background-color 0.2s;
}

.menu-item:hover,
.menu-item:focus-visible {
  border-color: var(--lf-sage);
  background: #e9eee8;
}

.label {
  font-size: 15px;
  font-weight: 700;
}

.sub {
  font-size: 12px;
  color: var(--lf-mute);
}

.box-foot {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}

.pitch-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  align-items: center;
}

.pitch-tab {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  min-height: 28px;
  padding: 2px 3px;
  border: 0;
  background: none;
  color: var(--lf-mute);
  font-family: var(--h-system);
  font-size: 12px;
  cursor: pointer;
  transition: color 0.18s;
}

.pitch-tab:hover,
.pitch-tab:focus-visible {
  color: var(--lf-ink);
}

.pitch-tab i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: rgba(47, 94, 78, 0.25);
}

.pitch-tab.is-here {
  color: var(--lf-sage);
  font-weight: 600;
}

.pitch-tab.is-here i {
  background: var(--lf-ochre);
}

.pitch-label {
  display: none;
}

@media (min-width: 640px) {
  .pitch-label {
    display: inline;
  }
}

@media (width < 640px) {
  .pitch-tabs {
    gap: 4px;
  }

  .pitch-tab {
    min-width: 36px;
    min-height: 36px;
    justify-content: center;
  }

  .menu-item {
    padding: 10px 12px;
  }
}

.next {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border: 0;
  color: var(--lf-sage);
  background: none;
  cursor: pointer;
}

.log {
  position: absolute;
  inset: 20px;
  z-index: 4;
  display: flex;
  flex-direction: column;
  padding: 18px;
  border-radius: 10px;
  background: var(--lf-card);
  border: 1px solid rgba(47, 94, 78, 0.3);
  box-shadow: 0 24px 48px -24px rgba(0, 0, 0, 0.45);
}

.log-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(47, 94, 78, 0.16);
  font-weight: 700;
}

.log-list {
  flex: 1;
  overflow: auto;
  margin: 12px 0 0;
  padding: 0 0 0 20px;
  display: grid;
  gap: 10px;
}

.log-list p {
  margin: 0;
  line-height: 1.7;
}

.log-headline {
  font-weight: 700;
}

@media (width < 760px) {
  .lf {
    padding: min(44vw, 200px) 12px 12px;
    background-size: auto min(50vw, 240px);
    background-position: center top;
    background-repeat: no-repeat;
    justify-content: flex-end;
  }

  .chronicle {
    margin: 0;
    gap: 12px;
    padding: 16px;
  }
}
</style>
