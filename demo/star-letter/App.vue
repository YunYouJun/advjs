<script setup lang="ts">
import { runtimeAddressKey } from '@advjs/runtime'
import { computed, ref, watch } from 'vue'
import { names } from './journey'
import { provideLocale } from './locale'
import { useReadingSettings } from './settings'
import { useJourney } from './useJourney'
import { usePanels } from './usePanels'

const {
  branch,
  keepBranch,
  restart,
  confirmRestart,
  slots,
  list,
  exportFile,
  unsaved,
  canRetry,
  retrySave,
  game,
  hash,
  unlocked,
  preview,
  index,
  stop,
  state,
  data,
  choices,
  ended,
  complete,
  ending,
  bridge,
  postTitle,
  reading,
  canOpenPost,
  openPost,
  saved,
  busy: travelling,
  warning,
  error,
  repeatedFailure,
  background,
  portrait,
  missing,
  loadingArt,
  illustrate,
  resume,
  advance,
  begin,
} = useJourney()
const { settings, language, illustrated } = useReadingSettings()
const { Album, Desk, Settings, openPanel, opening, failed: panelFailed } = usePanels(list)
const busy = computed(() => travelling.value || opening.value)
const dial = ref(1)
const confirm = ref(false)
const cover = ref(true)
const title = computed(() => cover.value || !game.value)
const frame = computed(() => state.value?.stage.cg || state.value?.stage.background || 'room')
const station = computed(() => title.value ? '' : `${reading.value ? 'post-' : ''}${stop.value}`)
const { locale, t, line, loading, failed, retry } = provideLocale(language, station, hash)
const address = computed(() => state.value ? runtimeAddressKey(state.value.cursor) : '')
const text = computed(() => line(address.value, String(data.value?.text ?? '')).replace('[ticket]', ''))
const restartLabel = computed(() => restart.value?.label.split(' · ').map(t).join(' · '))
const face = computed(() => {
  if (title.value)
    return portrait.value
  if (stop.value === 'tram' && !reading.value && !state.value?.stage.tachies.小云)
    return ''
  return portrait.value
})

watch([title, index, illustrated], ([cover, , enabled]) => {
  void illustrate(cover, enabled)
}, { immediate: true })

watch(locale, (value) => {
  document.documentElement.lang = value
  document.title = `${t('星海来信')} · ${t('云乐坊')}`
}, { immediate: true })

function closeAlbum() {
  Album.value = undefined
  void illustrate(true, illustrated.value)
}

async function depart(load: boolean) {
  if (busy.value)
    return
  panelFailed.value = false
  if (!load && saved.value && !confirm.value) {
    confirm.value = true
    return
  }
  if (await (load ? resume() : begin())) {
    confirm.value = false
    cover.value = false
  }
}

function reload() {
  window.location.reload()
}

async function restoreTicket(source: { raw: string } | { id: string }) {
  Desk.value = undefined
  confirm.value = false
  if (await resume(source))
    cover.value = false
}

async function restartAtAnchor() {
  if (await confirmRestart())
    cover.value = false
}
</script>

<template>
  <main class="AdvContainer" :data-size="settings.values.size" :lang="locale" data-adv-ui="game" :class="{ cover: title }" :aria-busy="busy">
    <div
      v-if="background" class="art" :class="!title && stop === 'book' ? ['book', frame] : []"
      :style="{ backgroundImage: `url(${background})` }"
    />
    <div class="shade" />
    <img v-if="face" class="portrait" :src="face" alt="" @error="missing = true">
    <header :inert="!!branch || !!restart">
      <span class="brand">✦ <span>{{ t('云乐坊') }} / </span>ADV.JS</span>
      <!-- Explicit zero tab stops include buttons and the tuner with macOS WebKit's default keyboard settings. -->
      <div class="controls">
        <button v-if="!title" type="button" tabindex="0" :disabled="busy" @click="cover = true">
          {{ t('返回封面') }}
        </button>
        <button v-if="title || unsaved" type="button" tabindex="0" :disabled="busy" @click="openPanel('desk', $event)">
          {{ t('我的车票') }}
        </button>
        <button type="button" tabindex="0" :disabled="busy" @click="openPanel('settings', $event)">
          {{ t('设置') }}
        </button>
      </div>
    </header>
    <section v-if="branch" class="panel" role="alert">
      <h2>{{ t('另一页已保存新进度') }}</h2>
      <p>{{ t('两张车票都已保留。选择接下来要继续的旅程。') }}</p>
      <div class="options">
        <button type="button" tabindex="0" :disabled="busy" @click="depart(true)">
          {{ t('载入最新进度') }}
        </button>
        <button type="button" tabindex="0" class="primary" :disabled="busy" @click="keepBranch">
          {{ t('另存为分支') }}
        </button>
      </div>
    </section>
    <section v-else-if="restart" class="panel" role="alert">
      <h2>{{ t('从「{point}」继续？').replace('{point}', restartLabel ?? '') }}</h2>
      <p>{{ t('本站剧情已有调整。继续会从这里重新开始，保留跨站记忆和原车票，本站的回退记录将清空。') }}</p>
      <div class="options">
        <button type="button" tabindex="0" :disabled="busy" @click="restart = undefined">
          {{ t('取消') }}
        </button>
        <button type="button" tabindex="0" class="primary" :disabled="busy" @click="restartAtAnchor">
          {{ t('确认重启并另存') }}
        </button>
      </div>
    </section>
    <section v-else-if="title" class="intro">
      <small>{{ t('夜行电车 · 乘车券  Nº 0007') }}</small>
      <h1>{{ t('星海来信') }}</h1>
      <div class="rail" aria-hidden="true">
        <i v-for="n in 6" :key="n" />
      </div>
      <p>{{ t('六枚印章，一封没有收件地址的信。') }}<br>{{ t('乘务员小云在最后一节车厢等你。') }}</p>
      <div class="menu">
        <button v-if="saved" type="button" tabindex="0" :disabled="busy" class="primary" @click="depart(true)">
          {{ t('继续旅程') }}
        </button>
        <button type="button" tabindex="0" :disabled="busy" :class="{ primary: !saved }" @click="depart(false)">
          {{ t(confirm ? '保留旧档并开始' : '开始旅程') }} →
        </button>
        <button v-if="!confirm" type="button" tabindex="0" :disabled="busy" @click="openPanel('album', $event)">
          {{ t('旅程册') }}
        </button>
        <button v-if="confirm" type="button" tabindex="0" @click="confirm = false">
          {{ t('取消') }}
        </button>
      </div>
    </section>
    <template v-else>
      <nav :aria-label="t('旅程')">
        <span v-for="(name, i) in names" :key="name" :class="{ reached: i <= index }" :aria-current="i === index ? 'step' : undefined">
          {{ i === index ? t(name) : `0${i + 1}` }}
        </span>
      </nav>
      <section :key="index" class="panel" aria-live="polite">
        <small>0{{ index + 1 }} ／ {{ t(reading ? postTitle : names[index]) }}</small>
        <template v-if="complete">
          <h2>{{ t('终章') }} · {{ t(ending) }}</h2>
          <p>{{ t(ending === '欢迎回来' ? '两张下一班车的车票，落款是小云和你。' : '再读一页，许下明天的约定。让时间加速两次，试着在频道 7 回答小云。') }}</p>
          <button v-if="canOpenPost" type="button" tabindex="0" class="post-link" :disabled="busy" @click="openPost">
            {{ t('终章加笔') }} · {{ t(postTitle) }}
          </button>
          <button type="button" tabindex="0" class="primary" :disabled="busy" @click="cover = true">
            {{ t('回到封面') }}
          </button>
        </template>
        <template v-else-if="ended">
          <p>{{ t(bridge) }}</p>
          <button v-if="canOpenPost" type="button" tabindex="0" class="post-link" :disabled="busy" @click="openPost">
            {{ t('票背来信') }} · {{ t(postTitle) }}
          </button>
          <button type="button" tabindex="0" class="primary" :disabled="busy" @click="advance()">
            {{ t('下一站') }} · {{ t(names[index + 1]) }} →
          </button>
        </template>
        <form v-else-if="state?.pendingActivity" @submit.prevent="advance(undefined, dial)">
          <label>{{ t('把接收器调到频道') }} {{ state.pendingActivity.input.target }}
            <input v-model.number="dial" tabindex="0" type="range" min="1" max="9" step="1">
          </label>
          <button type="submit" tabindex="0" class="primary" :disabled="busy">
            {{ t('发送读数') }} · 0{{ dial }}
          </button>
        </form>
        <div v-else-if="choices.length" class="options">
          <button v-for="choice in choices" :key="choice.id" type="button" tabindex="0" :disabled="busy" @click="advance(choice.id)">
            {{ line(`${address}/${choice.id}`, choice.label) }}
          </button>
        </div>
        <button v-else type="button" tabindex="0" class="line" :aria-disabled="busy" @click="!busy && advance()">
          <b v-if="data?.character">{{ t(String(data.character)) }}</b>
          {{ text }} <span aria-hidden="true">▾</span>
        </button>
      </section>
    </template>
    <component :is="Desk" v-if="Desk" :slots="slots" :unsaved="unsaved" :export-file="exportFile" @close="Desk = undefined" @load="restoreTicket" />
    <component :is="Album" v-if="Album" :unlocked="unlocked" :preview="preview" :illustrated="illustrated" @close="closeAlbum" />
    <component :is="Settings" v-if="Settings" :settings="settings" @close="Settings = undefined" />
    <footer>
      <span v-if="opening || loading" role="status">{{ t('正在载入…') }}</span>
      <span v-else-if="travelling" role="status">{{ t('正在进站…') }}</span>
      <template v-else-if="error">
        <span role="alert">{{ t(error) }}</span>
        <button v-if="repeatedFailure && saved && !unsaved" type="button" tabindex="0" @click="reload">
          {{ t('刷新后继续') }}
        </button>
      </template>
      <template v-else-if="warning">
        <span role="alert">{{ t(warning) }}</span>
        <button v-if="canRetry" type="button" tabindex="0" @click="retrySave">
          {{ t('重试存档') }}
        </button>
      </template>
      <button v-else-if="failed" type="button" tabindex="0" @click="retry">
        {{ t('译文暂不可用 · 重试') }}
      </button>
      <span v-else-if="panelFailed" role="alert">{{ t('页面载入失败，请再点一次。') }}</span>
      <span v-else-if="loadingArt" role="status">{{ t('插画载入中…') }}</span>
      <button v-else-if="missing" type="button" tabindex="0" @click="illustrate(title)">
        {{ t('插画未载入 · 重试') }}
      </button>
      <span v-else>{{ t(title ? '云游君 × 小云' : '已自动存档') }}</span>
    </footer>
  </main>
</template>

<style scoped src="./game.css"></style>
