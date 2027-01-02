<script setup lang="ts">
import {
  formatShareText,
  renderQrCodeToCanvas,
  useAdvContext,
  useAdvShare,
  useGameConfig,
} from '@advjs/client'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import ScriptPeekModal from './ScriptPeekModal.vue'

const router = useRouter()
const { $adv } = useAdvContext()
const game = useGameConfig()
const share = useAdvShare()
const showScriptPeek = ref(false)
const generatingCard = ref(false)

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
const metaTakeover = computed(() => vars.value.metaTakeover === true)
const antiCheatDodgeCount = computed(() => typeof vars.value.antiCheatDodgeCount === 'number' ? vars.value.antiCheatDodgeCount : 0)
const playCount = computed(() => typeof vars.value.playCount === 'number' ? vars.value.playCount : 1)
const unlockedEndings = computed(() => Array.isArray(vars.value.unlockedEndings) ? vars.value.unlockedEndings.length : 1)
const totalEndings = computed(() => game.value.endings?.items.length ?? 5)

const totalDisplayScore = computed(() => {
  const base = examScore.value + syncScore.value * 8 + rebelScore.value * 5
  return Math.max(0, Math.min(150, forgotJie.value ? base - 12 : base))
})

const displayPlayerName = computed(() => share.playerName.value.trim() || '衡水在逃生')
const admissionNo = computed(() => `2027-EXAM-${String(playCount.value).padStart(2, '0')}`)

const rankBadge = computed(() => {
  if (metaTakeover.value)
    return '绝密 ★ 篡位出题人'
  if (forgotJie.value)
    return '阅卷老师边笑边打叉'
  if (antiCheatDodgeCount.value >= 3)
    return '执着交白卷 · 追按钮 3 圈'
  if (totalDisplayScore.value >= 135)
    return '建议查查是不是 AI'
  if (totalDisplayScore.value >= 105)
    return '清北在逃卷王'
  return '人间清醒 · 拒绝内卷'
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
  if (vars.value.solutionStyle === 'obvious')
    return '竟敢写「由题意显然可得」，请展开写满三页草稿纸！'
  if (endingId.value === 'simple-solution')
    return '把炫技步骤画成了云朵，阅卷组含泪给了感情满分。'
  if (endingId.value === 'run-away')
    return '答卷折成了纸飞机飞出矮墙，监考雷达至今没追上。'
  if (endingId.value === 'new-examiner')
    return '抢走了监考红笔，正在用 .adv.md 重写明年的题目。'
  return '标准答案滴水不漏，建议下回试试把解法写简单点。'
})

const builtShareText = computed(() =>
  formatShareText({
    title: game.value.title || '如果全世界都是做题王',
    subtitle: '2027 全国生活能力摸底考',
    playerName: displayPlayerName.value,
    scoreText: `${totalDisplayScore.value}/150 分`,
    endingTitle: endingMeta.value.title,
    highlight: antiCheatDodgeCount.value >= 3
      ? `追着白卷按钮跑了 ${antiCheatDodgeCount.value} 圈 · ${rankBadge.value}`
      : rankBadge.value,
    url: share.shareUrl.value || 'https://play.advjs.org/exam/',
    hashtags: share.shareHashtags.value,
  }),
)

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

async function generateAndPreviewScoreCard() {
  if (generatingCard.value)
    return
  generatingCard.value = true
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 900
    canvas.height = 1260
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      share.notice.value = '当前浏览器不支持生成图片。'
      return
    }

    // Paper background & grid
    ctx.fillStyle = '#faf6ec'
    ctx.fillRect(0, 0, 900, 1260)
    ctx.strokeStyle = '#e5dcc5'
    ctx.lineWidth = 1.5
    for (let x = 0; x <= 900; x += 36) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, 1260)
      ctx.stroke()
    }
    for (let y = 0; y <= 1260; y += 36) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(900, y)
      ctx.stroke()
    }

    // Frame
    ctx.strokeStyle = '#1e2430'
    ctx.lineWidth = 6
    ctx.strokeRect(48, 48, 804, 1164)

    // Classified badge (placed cleanly in top-right clear zone)
    ctx.save()
    ctx.translate(692, 146)
    ctx.rotate(-0.07)
    ctx.strokeStyle = '#b91c1c'
    ctx.lineWidth = 4.5
    ctx.fillStyle = '#fffdf7'
    ctx.fillRect(-114, -28, 228, 56)
    ctx.strokeRect(-114, -28, 228, 56)
    ctx.fillStyle = '#b91c1c'
    ctx.font = 'bold 24px "Songti SC", "STSong", serif'
    ctx.textAlign = 'center'
    ctx.fillText('绝密 ★ 成绩单', 0, 9)
    ctx.restore()

    // Title
    ctx.textAlign = 'left'
    ctx.fillStyle = '#b91c1c'
    ctx.font = 'bold 22px "Songti SC", "STSong", serif'
    ctx.fillText('2027 全国统一生活能力摸底测试（甲卷）', 92, 118)

    ctx.fillStyle = '#1e2430'
    ctx.font = 'bold 46px "Songti SC", "STSong", serif'
    ctx.fillText('如果全世界都是做题王', 92, 186)

    // Examinee row
    ctx.fillStyle = '#f1e9d8'
    ctx.fillRect(92, 218, 716, 56)
    ctx.strokeStyle = '#1e2430'
    ctx.lineWidth = 2
    ctx.strokeRect(92, 218, 716, 56)
    ctx.fillStyle = '#1e2430'
    ctx.font = 'bold 24px "Songti SC", "STSong", serif'
    ctx.fillText(`考生姓名：${displayPlayerName.value}`, 114, 254)
    ctx.textAlign = 'right'
    ctx.fillStyle = '#475569'
    ctx.font = 'bold 22px monospace'
    ctx.fillText(`准考证：${admissionNo.value}`, 786, 254)
    ctx.textAlign = 'left'

    // Score highlight + rank badge stamp
    ctx.fillStyle = '#475569'
    ctx.font = 'bold 26px "Songti SC", "STSong", serif'
    ctx.fillText('综合联考得分', 92, 342)

    ctx.fillStyle = '#b91c1c'
    ctx.font = 'bold 132px "Songti SC", "STSong", serif'
    ctx.fillText(`${totalDisplayScore.value}`, 92, 482)
    ctx.fillStyle = '#64748b'
    ctx.font = 'bold 38px "Songti SC", "STSong", serif'
    ctx.fillText('/ 150 分', 354, 474)

    // Tilted rank stamp
    ctx.save()
    ctx.translate(646, 404)
    ctx.rotate(-0.11)
    ctx.strokeStyle = '#b91c1c'
    ctx.lineWidth = 4
    ctx.fillStyle = 'rgb(254 242 242 / 92%)'
    ctx.fillRect(-156, -34, 312, 68)
    ctx.strokeRect(-156, -34, 312, 68)
    ctx.fillStyle = '#b91c1c'
    ctx.font = 'bold 24px "Songti SC", "STSong", serif'
    ctx.textAlign = 'center'
    ctx.fillText(rankBadge.value, 0, 9)
    ctx.restore()

    // Ending title box
    ctx.textAlign = 'left'
    ctx.fillStyle = '#fffdf7'
    ctx.fillRect(92, 526, 716, 198)
    ctx.strokeStyle = '#1e2430'
    ctx.lineWidth = 3
    ctx.strokeRect(92, 526, 716, 198)

    ctx.fillStyle = '#b91c1c'
    ctx.font = 'bold 24px "Songti SC", "STSong", serif'
    ctx.fillText(`达成结局（${unlockedEndings.value} / ${totalEndings.value}）`, 124, 570)

    ctx.fillStyle = '#1e2430'
    ctx.font = 'bold 38px "Songti SC", "STSong", serif'
    ctx.fillText(`《${endingMeta.value.title}》`, 124, 624)

    ctx.fillStyle = '#475569'
    ctx.font = '23px "Songti SC", "STSong", serif'
    wrapText(ctx, endingMeta.value.description, 124, 670, 652, 34)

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
      ctx.fillRect(colX, 756, 164, 108)
      ctx.strokeStyle = '#cbd5e1'
      ctx.lineWidth = 2
      ctx.strokeRect(colX, 756, 164, 108)
      ctx.fillStyle = '#475569'
      ctx.font = '22px "Songti SC", "STSong", serif'
      ctx.fillText(label, colX + 20, 796)
      ctx.fillStyle = '#1e2430'
      ctx.font = 'bold 38px "Songti SC", "STSong", serif'
      ctx.fillText(value, colX + 20, 844)
    })

    // Notes on left, QR code on right
    ctx.fillStyle = '#1e2430'
    ctx.font = 'bold 24px "Songti SC", "STSong", serif'
    ctx.fillText(`奶茶考点：${milkTeaLabel.value}`, 92, 926)
    ctx.fillStyle = '#b91c1c'
    let noteY = wrapText(ctx, `阅卷批注：${mistakeComment.value}`, 92, 976, 536, 36)
    if (antiCheatDodgeCount.value >= 3) {
      ctx.fillStyle = '#1d4ed8'
      ctx.font = 'bold 22px "Songti SC", "STSong", serif'
      noteY += 44
      wrapText(ctx, `隐藏记录：执着交白卷 · 追着逃跑按钮跑了 ${antiCheatDodgeCount.value} 圈`, 92, noteY, 536, 32)
    }

    // QR Code panel
    ctx.fillStyle = '#fffdf7'
    ctx.fillRect(654, 990, 154, 186)
    ctx.strokeStyle = '#1e2430'
    ctx.lineWidth = 2
    ctx.strokeRect(654, 990, 154, 186)
    const targetUrl = share.shareUrl.value || 'https://play.advjs.org/exam/'
    const rendered = await renderQrCodeToCanvas(ctx, targetUrl, {
      x: 663,
      y: 999,
      size: 136,
      dark: '#1e2430',
      light: '#fffdf7',
      margin: 1,
    })
    ctx.fillStyle = '#475569'
    ctx.font = 'bold 17px "PingFang SC", sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(rendered ? '扫码 3 分钟开考' : 'play.advjs.org/exam', 731, 1160)
    ctx.textAlign = 'left'

    // Footer
    ctx.strokeStyle = '#cbd5e1'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(92, 1132)
    ctx.lineTo(626, 1132)
    ctx.stroke()

    ctx.fillStyle = '#64748b'
    ctx.font = '21px monospace'
    ctx.fillText('play.advjs.org/exam · Powered by ADV.JS', 92, 1168)
    ctx.font = '20px "Songti SC", "STSong", serif'
    ctx.fillText('小云形象设计：云游君', 92, 1196)

    share.openPreview({
      dataUrl: canvas.toDataURL('image/png'),
      filename: `exam-world-${endingId.value}.png`,
      text: builtShareText.value,
    })
  }
  finally {
    generatingCard.value = false
  }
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
          <span class="rank-pill">{{ rankBadge }}</span>
        </div>
        <div class="score-stamp">
          <strong>{{ totalDisplayScore }}</strong>
          <span>/ 150 分</span>
        </div>
      </header>

      <p class="report-desc">
        {{ endingMeta.description }}
      </p>

      <label class="name-row">
        <span>考生姓名（印在成绩单上）</span>
        <input
          v-model="share.playerName.value"
          type="text"
          maxlength="20"
          placeholder="留空默认：衡水在逃生"
          autocomplete="nickname"
        >
      </label>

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
        <div v-if="antiCheatDodgeCount >= 3">
          <dt>隐藏成就 · 执着交白卷</dt>
          <dd class="is-blue">
            追着逃跑的交白卷按钮跑了 {{ antiCheatDodgeCount }} 圈
          </dd>
        </div>
      </dl>

      <p v-if="share.notice.value && !share.previewOpen.value" class="export-notice" role="status" aria-live="polite">
        {{ share.notice.value }}
      </p>

      <nav class="report-actions" aria-label="结算菜单">
        <button type="button" class="btn-primary" :disabled="generatingCard" @click="generateAndPreviewScoreCard">
          {{ generatingCard ? '正在盖章出图…' : '生成成绩单晒图' }}
        </button>
        <button type="button" class="btn-share" @click="share.copyText(builtShareText)">
          复制战绩去群里晒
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
        <a href="https://play.advjs.org/" class="btn-secondary btn-link">
          更多游戏
        </a>
      </nav>
    </div>

    <AdvShareModal
      v-model:open="share.previewOpen.value"
      :image-url="share.previewImageUrl.value"
      :filename="share.previewFilename.value"
      title="绝密 ★ 联考成绩单"
      :share-text="share.shareText.value"
      :is-social-web-view="share.isSocialWebView"
      :notice="share.notice.value"
      @download="share.downloadPreview"
      @copy-text="share.copyText()"
    />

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

.rank-pill {
  display: inline-block;
  margin-top: 0.45rem;
  padding: 0.18rem 0.6rem;
  border: 1.5px solid #b91c1c;
  border-radius: 4px;
  background: #fef2f2;
  color: #b91c1c;
  font-size: 0.82rem;
  font-weight: 800;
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
  margin: 0.9rem 0;
  font-size: clamp(0.96rem, 1.8vw, 1.08rem);
  line-height: 1.7;
  color: #334155;
}

.name-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem;
  margin-bottom: 0.95rem;
  font-size: 0.9rem;
  font-weight: 700;
  color: #334155;
}

.name-row input {
  flex: 1 1 12rem;
  min-height: 44px;
  padding: 0.4rem 0.75rem;
  border: 1.5px solid #1e2430;
  border-radius: 4px;
  background: #faf6ec;
  color: #1e2430;
  font: inherit;
  font-size: 0.95rem;
}

.name-row input:focus-visible {
  outline: 2.5px solid #1d4ed8;
  outline-offset: 2px;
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

.report-notes dd.is-blue {
  color: #1d4ed8;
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
.btn-share,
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

.btn-link {
  display: inline-flex;
  align-items: center;
  text-decoration: none;
}

.btn-primary {
  border: 2px solid #b91c1c;
  background: #b91c1c;
  color: #ffffff;
}

.btn-share {
  border: 2px solid #1e2430;
  background: #1e2430;
  color: #fffdf7;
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

.btn-primary:disabled {
  opacity: 0.6;
  cursor: wait;
}

.btn-primary:focus-visible,
.btn-share:focus-visible,
.btn-secondary:focus-visible,
.btn-peek:focus-visible {
  outline: 2.5px solid #1d4ed8;
  outline-offset: 2px;
}
</style>
