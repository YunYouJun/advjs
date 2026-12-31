<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { useFinale } from '../../../../composables/hero'
import HomeTypewriter from '../../HomeTypewriter.vue'

const { t, choices, plays } = useFinale(useTemplateRef('root'))
</script>

<template>
  <div ref="root" class="finale lf">
    <div class="scroll">
      <div class="ruler" aria-hidden="true">
        <span>0</span>
        <i />
        <span>100</span>
      </div>
      <HomeTypewriter
        :key="plays"
        as="p"
        class="line"
        :text="t.finale.line"
        :speed="80"
        :instant="plays === 0"
      />
      <span class="stamp" aria-hidden="true">{{ t.finale.theEnd }}</span>
    </div>

    <nav class="buttons" :aria-label="t.finale.menu">
      <a
        v-for="choice in choices"
        :key="choice.link"
        class="lf-btn"
        :class="{ 'is-primary': choice.primary }"
        :href="choice.link"
        :target="choice.external ? '_blank' : undefined"
        :rel="choice.external ? 'noreferrer' : undefined"
      >
        <span class="label">{{ choice.label }}</span>
        <span class="sub">{{ choice.sub }}</span>
      </a>
    </nav>
  </div>
</template>

<style scoped>
.lf {
  --lf-paper: #f3efe6;
  --lf-card: #fbf9f4;
  --lf-ink: #1e2421;
  --lf-mute: #65726c;
  --lf-sage: #2f5e4e;
  --lf-ochre: #b57c2c;
  display: grid;
  gap: 24px;
  align-items: center;
  padding: 24px;
  border-radius: 14px;
  color: var(--lf-ink);
  background: var(--lf-paper);
  border: 1px solid rgba(47, 94, 78, 0.2);
}

@media (min-width: 960px) {
  .lf {
    grid-template-columns: minmax(0, 1fr) 280px;
    gap: 36px;
    padding: 38px;
  }
}

.scroll {
  display: grid;
  gap: 18px;
  padding: 28px 26px;
  border-radius: 10px;
  background: var(--lf-card);
  border: 1px solid rgba(47, 94, 78, 0.16);
}

.ruler {
  display: flex;
  gap: 12px;
  align-items: center;
  font-family: var(--h-mono);
  font-size: 12px;
  color: var(--lf-mute);
}

.ruler i {
  flex: 1;
  height: 1px;
  background: rgba(47, 94, 78, 0.35);
}

.line {
  margin: 0;
  font-family: var(--h-story);
  font-size: clamp(22px, 2.8vw, 32px);
  font-weight: 800;
  line-height: 1.5;
}

.stamp {
  justify-self: start;
  padding: 4px 12px;
  border: 1.5px solid var(--lf-ochre);
  border-radius: 4px;
  font-size: 13px;
  font-weight: 700;
  color: var(--lf-ochre);
}

.buttons {
  display: grid;
  gap: 10px;
}

.lf-btn {
  display: grid;
  gap: 2px;
  padding: 12px 16px;
  border: 1px solid rgba(47, 94, 78, 0.28);
  border-radius: 8px;
  color: var(--lf-ink);
  text-decoration: none;
  background: var(--lf-card);
  transition:
    border-color 0.2s,
    background-color 0.2s;
}

.lf-btn.is-primary {
  color: #fff;
  background: var(--lf-sage);
  border-color: var(--lf-sage);
}

.lf-btn.is-primary .sub {
  color: rgba(255, 255, 255, 0.8);
}

.label {
  font-size: 15px;
  font-weight: 700;
}

.sub {
  font-size: 12px;
  color: var(--lf-mute);
}
</style>
