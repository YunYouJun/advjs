<script setup lang="ts">
import { useAdvContext, useAdvStartActions, useGameConfig } from '@advjs/client'
import { computed, ref } from 'vue'
import ScriptPeekModal from '../components/ScriptPeekModal.vue'

const game = useGameConfig()
const actions = useAdvStartActions()
const { $adv } = useAdvContext()
const showScriptPeek = ref(false)

const restored = computed(() => $adv.progression?.restore(game.value.variables ?? {}) ?? {})

const unlockedEndingCount = computed(() => {
  const list = restored.value.unlockedEndings
  return Array.isArray(list) ? list.length : 0
})

const totalEndingCount = computed(() => game.value.endings?.items.length ?? 5)

const playCount = computed(() => {
  const value = restored.value.playCount
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
})

const zuotiwangArt = computed(() =>
  game.value.characters?.find(c => c.id === 'zuotiwang')?.tachies?.default?.src
  ?? '/img/characters/zuotiwang.svg',
)

const xiaoyunArt = computed(() =>
  game.value.characters?.find(c => c.id === 'xiaoyun')?.tachies?.happy?.src
  ?? game.value.characters?.find(c => c.id === 'xiaoyun')?.avatar
  ?? '/img/characters/xiaoyun-happy.webp',
)

function startExam() {
  actions.startGame({ chapterId: 'prologue', nodeId: 'start' })
}
</script>

<template>
  <main class="exam-start">
    <div class="paper-frame">
      <div class="binding-rail" aria-hidden="true">
        <span>密封线内不要答题</span>
        <span>2027-0102</span>
      </div>

      <section class="exam-cover" aria-labelledby="exam-title">
        <div class="top-meta">
          <span class="secret-stamp">绝密 ★ 启用前</span>
          <span class="ticket-info">
            已解锁结局 <strong>{{ unlockedEndingCount }} / {{ totalEndingCount }}</strong>
            <template v-if="playCount >= 1">
              · 第 <strong>{{ playCount + 1 }}</strong> 次重考
            </template>
          </span>
        </div>

        <div class="cover-grid">
          <div class="cover-copy">
            <p class="subtitle">
              2027 年全国统一生活能力摸底测试（甲卷）
            </p>
            <h1 id="exam-title">
              如果全世界<br>都是做题王
            </h1>
            <p class="lead">
              买奶茶先算集合论，表白要写现代文阅读，漏写一个「解：」当场扣光 12 分——直到戴着云朵发卡的转学生小云闯进了考场。
            </p>

            <nav class="cover-actions" aria-label="开始菜单">
              <button type="button" class="action-start" @click="startExam">
                拆封开考
              </button>
              <button type="button" class="action-secondary" @click="actions.openLoadGame">
                读取答题卡
              </button>
              <RouterLink to="/extras" class="action-secondary">
                成绩图鉴
              </RouterLink>
              <button type="button" class="action-secondary" @click="actions.openSettings">
                考场设置
              </button>
              <button type="button" class="action-peek" @click="showScriptPeek = true">
                偷看 .adv.md 剧本
              </button>
            </nav>

            <p class="credits">
              小云形象设计：云游君 · Powered by ADV.JS
            </p>
          </div>

          <div class="cover-art" aria-hidden="true">
            <img :src="zuotiwangArt" alt="" class="art-zuotiwang">
            <img :src="xiaoyunArt" alt="" class="art-xiaoyun">
            <div class="art-tag">
              「你的解法怎么变简单了？」
            </div>
          </div>
        </div>
      </section>
    </div>

    <ScriptPeekModal v-model:open="showScriptPeek" />
    <AdvGameModals />
  </main>
</template>

<route lang="yaml">
meta:
  layout: fullscreen
</route>

<style scoped>
.exam-start {
  position: relative;
  display: flex;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  overflow: auto;
  padding: max(0.75rem, env(safe-area-inset-top)) max(0.75rem, env(safe-area-inset-right))
    max(0.75rem, env(safe-area-inset-bottom)) max(0.75rem, env(safe-area-inset-left));
  background:
    repeating-linear-gradient(to right, transparent 0 35px, rgb(229 220 197 / 65%) 35px 36px),
    repeating-linear-gradient(to bottom, transparent 0 35px, rgb(229 220 197 / 65%) 35px 36px), #faf6ec;
  color: #1e2430;
  font-family: var(--adv-font-serif, 'Songti SC', 'STSong', serif);
  container: cover / size;
}

.paper-frame {
  display: flex;
  width: min(100%, 70rem);
  min-height: min(100%, 40rem);
  margin: auto;
  border: 2.5px solid #1e2430;
  border-radius: 6px;
  background: rgb(255 253 247 / 94%);
  box-shadow: 0 18px 42px rgb(30 36 48 / 16%);
  overflow: hidden;
}

.binding-rail {
  display: flex;
  flex-direction: column;
  justify-content: space-around;
  align-items: center;
  width: 2.5rem;
  flex-shrink: 0;
  border-right: 2px dashed rgb(185 28 28 / 58%);
  background: #f6efe0;
  color: #b91c1c;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.2em;
  writing-mode: vertical-rl;
}

.exam-cover {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  padding: clamp(1rem, 3.2vw, 2.5rem);
}

.top-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.65rem;
}

.secret-stamp {
  display: inline-block;
  padding: 0.25rem 0.75rem;
  border: 2.5px solid #b91c1c;
  border-radius: 4px;
  color: #b91c1c;
  font-size: clamp(0.88rem, 1.8vw, 1.08rem);
  font-weight: 800;
  letter-spacing: 0.12em;
  transform: rotate(-2deg);
}

.ticket-info {
  padding: 0.25rem 0.65rem;
  border: 1.5px solid #cbd5e1;
  border-radius: 4px;
  background: #faf6ec;
  color: #334155;
  font-size: 0.9rem;
}

.cover-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  align-items: center;
  gap: clamp(1rem, 3vw, 2.25rem);
  flex: 1;
  margin-top: clamp(0.8rem, 2.5vw, 1.5rem);
}

.subtitle {
  margin: 0;
  color: #b91c1c;
  font-size: clamp(0.88rem, 1.7vw, 1.02rem);
  font-weight: 700;
  letter-spacing: 0.06em;
}

h1 {
  margin: 0.35rem 0 0.7rem;
  font-size: clamp(2rem, 5.2cqi, 3.7rem);
  font-weight: 800;
  line-height: 1.12;
  color: #1e2430;
}

.lead {
  max-width: 30rem;
  margin: 0;
  font-size: clamp(0.95rem, 1.6vw, 1.06rem);
  line-height: 1.68;
  color: #475569;
}

.cover-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem;
  margin-top: 1.35rem;
}

.action-start,
.action-secondary,
.action-peek {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 46px;
  padding: 0.55rem 1.15rem;
  border-radius: 4px;
  font: inherit;
  font-size: 1rem;
  font-weight: 700;
  text-decoration: none;
  cursor: pointer;
}

.action-start {
  border: 2px solid #b91c1c;
  background: #b91c1c;
  color: #ffffff;
  box-shadow: 3px 3px 0 #1e2430;
  padding-inline: 1.55rem;
}

.action-start:hover {
  background: #991b1b;
}

.action-secondary {
  border: 1.5px solid #1e2430;
  background: #fffdf7;
  color: #1e2430;
}

.action-secondary:hover {
  background: #fee2e2;
  border-color: #b91c1c;
}

.action-peek {
  border: 1.5px dashed #1d4ed8;
  background: #eff6ff;
  color: #1d4ed8;
}

.action-peek:hover {
  background: #dbeafe;
}

.action-start:focus-visible,
.action-secondary:focus-visible,
.action-peek:focus-visible {
  outline: 2.5px solid #1d4ed8;
  outline-offset: 2px;
}

.credits {
  margin: 1.2rem 0 0;
  color: #64748b;
  font-size: 0.85rem;
}

.cover-art {
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  min-height: 16rem;
  height: clamp(16rem, 48cqh, 27rem);
  border: 1.5px solid #cbd5e1;
  border-radius: 6px;
  background: radial-gradient(circle at 72% 28%, rgb(254 243 199 / 90%), transparent 56%), #faf6ec;
  overflow: hidden;
}

.art-zuotiwang {
  height: 92%;
  width: auto;
  margin-right: -3.2rem;
  object-fit: contain;
}

.art-xiaoyun {
  height: 70%;
  width: auto;
  object-fit: contain;
  filter: drop-shadow(0 6px 12px rgb(30 36 48 / 18%));
}

.art-tag {
  position: absolute;
  top: 0.9rem;
  left: 0.9rem;
  padding: 0.3rem 0.65rem;
  border: 1.5px solid #b91c1c;
  border-radius: 4px;
  background: rgb(255 253 247 / 94%);
  color: #b91c1c;
  font-size: 0.84rem;
  font-weight: 700;
  transform: rotate(-3deg);
}

@container cover (max-width: 780px) {
  .binding-rail {
    display: none;
  }

  .cover-grid {
    grid-template-columns: 1fr;
  }

  .cover-art {
    height: 14rem;
    min-height: 14rem;
    order: -1;
  }

  .cover-actions {
    gap: 0.5rem;
  }

  .action-start,
  .action-secondary,
  .action-peek {
    flex: 1 1 auto;
    min-width: 7.5rem;
    padding-inline: 0.8rem;
    font-size: 0.94rem;
  }
}

@container cover (max-height: 500px) and (orientation: landscape) {
  .exam-cover {
    padding: 0.85rem 1.25rem;
  }

  h1 {
    font-size: 1.85rem;
  }

  .cover-art {
    height: 13rem;
    min-height: 13rem;
  }

  .credits {
    margin-top: 0.65rem;
  }
}
</style>
