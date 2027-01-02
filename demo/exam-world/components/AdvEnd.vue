<script setup lang="ts">
import { useAdvContext, useGameConfig } from '@advjs/client'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import ScriptPeekModal from './ScriptPeekModal.vue'

const router = useRouter()
const { $adv } = useAdvContext()
const game = useGameConfig()
const showScriptPeek = ref(false)
const exportNotice = ref('')

const vars = computed(() => $adv.store.state.variables)

const endingId = computed(() => typeof vars.value.ending === 'string' ? vars.value.ending : 'top-scorer')
const endingMeta = computed(() =>
  game.value.endings?.items.find(item => item.id === endingId.value)
  ?? {
    id: endingId.value,
    title: '考试结束',
    description: '你的答案已经写入全国生活能力摸底档案。',
  },
)

const examScore = computed(() => typeof vars.value.examScore === 'number' ? vars.value.examScore : 60)
const syncScore = computed(() => typeof vars.value.syncScore === 'number' ? vars.value.syncScore : 0)
const rebelScore = computed(() => typeof vars.value.rebelScore === 'number' ? vars.value.rebelScore : 0)
const forgotJie = computed(() => vars.value.forgotJie === true)
const playCount = computed(() => typeof vars.value.playCount === 'number' ? vars.value.playCount : 1)
const unlockedEndings = computed(() => Array.isArray(vars.value.unlockedEndings) ? vars.value.unlockedEndings.length : 1)
const totalEndings = computed(() => game.value.endings?.items.length ?? 5)

const totalDisplayScore = computed(() => {
  const base = examScore.value + syncScore.value * 8 + rebelScore.value * 5
  return Math.max(0, Math.min(150, forgotJie.value ? base - 12 : base))
})

const milkTeaLabel = computed(() => {
  const order = vars.value.milkTeaOrder
  if (order === 'math-water')
    return '常温白开水（集合论推导翻车）'
  if (order === 'cloud-pearl')
    return '多加珍珠奶茶（大白话满分）'
  if (order === 'rebel-ice')
    return '冰美式（拍桌拒做菜单题）'
  return '没来得及点单'
})

const mistakeComment = computed(() => {
  if (forgotJie.value)
    return '压轴题过程全对，但开头漏写「解：」，红叉倒扣 12 分！'
  if (endingId.value === 'simple-solution')
    return '把炫技步骤画成了云朵，阅卷组含泪给了感情满分。'
  if (endingId.value === 'run-away')
    return '答卷折成了纸飞机飞出矮墙，监考雷达至今没追上。'
  if (endingId.value === 'new-examiner')
    return '抢走了监考红笔，正在用 .adv.md 重写明年的题目。'
  return '标准答案滴水不漏，建议下回试试把解法写简单点。'
})

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number) {
  let line = ''
  let currentY = y
  for (const char of text) {
    const testLine = line + char
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line, x, currentY)
      line = char
      currentY += lineHeight
    }
    else {
      line = testLine
    }
  }
  if (line)
    ctx.fillText(line, x, currentY)
  return currentY
}

function downloadScoreCard() {
  const canvas = document.createElement('canvas')
  canvas.width = 900
  canvas.height = 1200
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    exportNotice.value = '当前浏览器不支持生成图片。'
    return
  }

  // Paper background & grid
  ctx.fillStyle = '#faf6ec'
  ctx.fillRect(0, 0, 900, 1200)
  ctx.strokeStyle = '#e5dcc5'
  ctx.lineWidth = 1.5
  for (let x = 0; x <= 900; x += 36) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, 1200)
    ctx.stroke()
  }
  for (let y = 0; y <= 1200; y += 36) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(900, y)
    ctx.stroke()
  }

  // Frame
  ctx.strokeStyle = '#1e2430'
  ctx.lineWidth = 6
  ctx.strokeRect(48, 48, 804, 1104)

  // Classified badge
  ctx.save()
  ctx.translate(650, 145)
  ctx.rotate(-0.08)
  ctx.strokeStyle = '#b91c1c'
  ctx.lineWidth = 5
  ctx.strokeRect(-140, -34, 280, 68)
  ctx.fillStyle = '#b91c1c'
  ctx.font = 'bold 30px "Songti SC", "STSong", serif'
  ctx.textAlign = 'center'
  ctx.fillText('绝密 ★ 成绩单', 0, 11)
  ctx.restore()

  // Title
  ctx.textAlign = 'left'
  ctx.fillStyle = '#b91c1c'
  ctx.font = 'bold 28px "Songti SC", "STSong", serif'
  ctx.fillText('2027 全国统一生活能力摸底测试（甲卷）', 92, 128)

  ctx.fillStyle = '#1e2430'
  ctx.font = 'bold 54px "Songti SC", "STSong", serif'
  ctx.fillText('如果全世界都是做题王', 92, 206)

  // Divider
  ctx.strokeStyle = '#1e2430'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(92, 240)
  ctx.lineTo(808, 240)
  ctx.stroke()

  // Score highlight
  ctx.fillStyle = '#475569'
  ctx.font = 'bold 28px "Songti SC", "STSong", serif'
  ctx.fillText('综合联考得分', 92, 316)

  ctx.fillStyle = '#b91c1c'
  ctx.font = 'bold 136px "Songti SC", "STSong", serif'
  ctx.fillText(`${totalDisplayScore.value}`, 92, 464)
  ctx.fillStyle = '#64748b'
  ctx.font = 'bold 42px "Songti SC", "STSong", serif'
  ctx.fillText('/ 150 分', 360, 456)

  // Ending title box
  ctx.fillStyle = '#fffdf7'
  ctx.fillRect(92, 514, 716, 208)
  ctx.strokeStyle = '#1e2430'
  ctx.lineWidth = 3
  ctx.strokeRect(92, 514, 716, 208)

  ctx.fillStyle = '#b91c1c'
  ctx.font = 'bold 24px "Songti SC", "STSong", serif'
  ctx.fillText(`达成结局（${unlockedEndings.value} / ${totalEndings.value}）`, 124, 560)

  ctx.fillStyle = '#1e2430'
  ctx.font = 'bold 38px "Songti SC", "STSong", serif'
  ctx.fillText(`《${endingMeta.value.title}》`, 124, 616)

  ctx.fillStyle = '#475569'
  ctx.font = '24px "Songti SC", "STSong", serif'
  wrapText(ctx, endingMeta.value.description, 124, 666, 652, 36)

  // Stats
  const stats = [
    ['卷王分', `${examScore.value}`],
    ['让小云听懂', `${syncScore.value}`],
    ['反骨值', `${rebelScore.value}`],
    ['第几次参考', `${playCount.value}`],
  ]
  stats.forEach(([label, value], index) => {
    const colX = 92 + index * 182
    ctx.fillStyle = '#f1e9d8'
    ctx.fillRect(colX, 756, 164, 110)
    ctx.strokeStyle = '#cbd5e1'
    ctx.lineWidth = 2
    ctx.strokeRect(colX, 756, 164, 110)
    ctx.fillStyle = '#475569'
    ctx.font = '22px "Songti SC", "STSong", serif'
    ctx.fillText(label, colX + 20, 798)
    ctx.fillStyle = '#1e2430'
    ctx.font = 'bold 38px "Songti SC", "STSong", serif'
    ctx.fillText(value, colX + 20, 846)
  })

  // Notes
  ctx.fillStyle = '#1e2430'
  ctx.font = 'bold 26px "Songti SC", "STSong", serif'
  ctx.fillText(`奶茶考点：${milkTeaLabel.value}`, 92, 926)
  ctx.fillStyle = '#b91c1c'
  wrapText(ctx, `阅卷批注：${mistakeComment.value}`, 92, 978, 716, 40)

  // Footer
  ctx.strokeStyle = '#cbd5e1'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(92, 1068)
  ctx.lineTo(808, 1068)
  ctx.stroke()

  ctx.fillStyle = '#64748b'
  ctx.font = '22px monospace'
  ctx.fillText('play.advjs.org/exam · Powered by ADV.JS', 92, 1112)
  ctx.textAlign = 'right'
  ctx.fillText('小云形象设计：云游君', 808, 1112)

  const link = document.createElement('a')
  link.download = `exam-world-${endingId.value}.png`
  link.href = canvas.toDataURL('image/png')
  link.click()
  exportNotice.value = '成绩单 PNG 已开始下载！'
}
</script>

<template>
  <section class="exam-end" aria-labelledby="exam-end-title">
    <div class="report-card">
      <header class="report-head">
        <div>
          <p class="report-kicker">
            2027 全国统一生活能力摸底测试 · 联考成绩单
          </p>
          <h2 id="exam-end-title">
            《{{ endingMeta.title }}》
          </h2>
        </div>
        <div class="score-stamp">
          <strong>{{ totalDisplayScore }}</strong>
          <span>/ 150 分</span>
        </div>
      </header>

      <p class="report-desc">
        {{ endingMeta.description }}
      </p>

      <div class="metrics-row">
        <div class="metric">
          <span>卷王分</span>
          <strong>{{ examScore }}</strong>
        </div>
        <div class="metric">
          <span>听懂度</span>
          <strong>{{ syncScore }}</strong>
        </div>
        <div class="metric">
          <span>反骨值</span>
          <strong>{{ rebelScore }}</strong>
        </div>
        <div class="metric">
          <span>结局进度</span>
          <strong>{{ unlockedEndings }} / {{ totalEndings }}</strong>
        </div>
      </div>

      <dl class="report-notes">
        <div>
          <dt>第一考场饮品</dt>
          <dd>{{ milkTeaLabel }}</dd>
        </div>
        <div>
          <dt>红笔阅卷批注</dt>
          <dd class="is-red">
            {{ mistakeComment }}
          </dd>
        </div>
      </dl>

      <p v-if="exportNotice" class="export-notice" role="status" aria-live="polite">
        {{ exportNotice }}
      </p>

      <nav class="report-actions" aria-label="结算菜单">
        <button type="button" class="btn-primary" @click="downloadScoreCard">
          保存成绩单 PNG
        </button>
        <button type="button" class="btn-peek" @click="showScriptPeek = true">
          偷看 .adv.md 剧本
        </button>
        <button type="button" class="btn-secondary" @click="router.push('/start')">
          再考一次 / 封面
        </button>
        <button type="button" class="btn-secondary" @click="router.push('/extras')">
          结局图鉴
        </button>
        <a href="https://play.advjs.org/" class="btn-secondary" style="display: inline-flex; align-items: center; text-decoration: none;">
          更多游戏
        </a>
      </nav>
    </div>

    <ScriptPeekModal v-model:open="showScriptPeek" />
  </section>
</template>

<style scoped>
.exam-end {
  position: absolute;
  inset: 0;
  z-index: 140;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: auto;
  padding: clamp(0.75rem, 3vw, 2rem);
  background:
    repeating-linear-gradient(to right, transparent 0 31px, rgb(229 220 197 / 65%) 31px 32px),
    repeating-linear-gradient(to bottom, transparent 0 31px, rgb(229 220 197 / 65%) 31px 32px), #faf6ec;
  color: #1e2430;
  font-family: var(--adv-font-serif, 'Songti SC', serif);
}

.report-card {
  width: min(100%, 46rem);
  max-height: 100%;
  overflow: auto;
  box-sizing: border-box;
  padding: clamp(1.15rem, 3vw, 2.1rem);
  border: 2.5px solid #1e2430;
  border-radius: 6px;
  background: #fffdf7;
  box-shadow: 0 20px 44px rgb(30 36 48 / 18%);
}

.report-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  border-bottom: 2px solid #1e2430;
  padding-bottom: 0.9rem;
}

.report-kicker {
  margin: 0;
  color: #b91c1c;
  font-size: 0.88rem;
  font-weight: 700;
}

.report-head h2 {
  margin: 0.3rem 0 0;
  font-size: clamp(1.4rem, 3.2vw, 2rem);
  line-height: 1.25;
}

.score-stamp {
  display: flex;
  align-items: baseline;
  gap: 0.25rem;
  padding: 0.35rem 0.8rem;
  border: 3px solid #b91c1c;
  border-radius: 4px;
  color: #b91c1c;
  transform: rotate(-3deg);
}

.score-stamp strong {
  font-size: clamp(2rem, 5vw, 2.8rem);
  line-height: 1;
}

.score-stamp span {
  font-size: 0.9rem;
  font-weight: 700;
}

.report-desc {
  margin: 1rem 0;
  font-size: clamp(0.96rem, 1.8vw, 1.08rem);
  line-height: 1.7;
  color: #334155;
}

.metrics-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(7.2rem, 1fr));
  gap: 0.65rem;
}

.metric {
  padding: 0.65rem 0.8rem;
  border: 1.5px solid #cbd5e1;
  border-radius: 4px;
  background: #faf6ec;
}

.metric span {
  display: block;
  font-size: 0.82rem;
  color: #475569;
}

.metric strong {
  font-size: 1.45rem;
  color: #1e2430;
}

.report-notes {
  display: grid;
  gap: 0.65rem;
  margin: 1rem 0 0;
  padding: 0.8rem 0.95rem;
  border-left: 4px solid #b91c1c;
  background: #f6efe0;
}

.report-notes dt {
  font-size: 0.82rem;
  font-weight: 700;
  color: #475569;
}

.report-notes dd {
  margin: 0.15rem 0 0;
  font-size: 0.96rem;
  line-height: 1.5;
}

.report-notes dd.is-red {
  color: #b91c1c;
  font-weight: 700;
}

.export-notice {
  margin: 0.75rem 0 0;
  color: #1d4ed8;
  font-size: 0.9rem;
  font-weight: 700;
}

.report-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  margin-top: 1.2rem;
}

.btn-primary,
.btn-secondary,
.btn-peek {
  min-height: 44px;
  padding: 0.5rem 1.05rem;
  border-radius: 4px;
  font: inherit;
  font-size: 0.96rem;
  font-weight: 700;
  cursor: pointer;
}

.btn-primary {
  border: 2px solid #b91c1c;
  background: #b91c1c;
  color: #ffffff;
}

.btn-secondary {
  border: 1.5px solid #1e2430;
  background: #fffdf7;
  color: #1e2430;
}

.btn-peek {
  border: 1.5px dashed #1d4ed8;
  background: #eff6ff;
  color: #1d4ed8;
}

.btn-primary:focus-visible,
.btn-secondary:focus-visible,
.btn-peek:focus-visible {
  outline: 2.5px solid #1d4ed8;
  outline-offset: 2px;
}
</style>
