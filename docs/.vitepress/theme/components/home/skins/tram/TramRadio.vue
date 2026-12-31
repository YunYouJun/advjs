<script setup lang="ts">
import { onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { createAudioMixer } from '../../../../../../../packages/audio/src/mixer'
import { useHomeEnglish } from '../../../../composables/home'
import { usePlayer } from '../../../../composables/player'

const en = useHomeEnglish()
const { program } = usePlayer()
const greeting = Object.values(program.value.chapters.tram.nodes).find(n => n.data?.lineId === 'line_01a1f41a-a3a3-7000-87f8-9649aba0da16')
const clip = 'https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/docs/advjs/examples/xiaoyun-opening.b6364e7c3d051737e0bd37126116b2049980046bf8804c68fd7cc31083aa0fd5.mp3'
const voice = useTemplateRef<HTMLAudioElement>('voice')
const status = ref<'idle' | 'playing' | 'loading' | 'error'>('idle')
const running = ref(false)
const volume = ref(0.4)
let context: AudioContext | undefined
let track: GainNode | undefined

const mixer = createAudioMixer({ schemaVersion: 1 }, (bus, gain, ms) => {
  if (bus === 'ambience' && context && track)
    track.gain.setTargetAtTime(gain, context.currentTime, Math.max(0.01, ms / 3000))
})

function mix() {
  mixer.setUserSettings({ buses: { ambience: { gain: volume.value, muted: !running.value } } })
}

watch(volume, mix)

// Filtered wheel noise with a pair of rail joints per loop. No network request.
async function rails() {
  if (!context) {
    context = new AudioContext()
    const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate)
    const samples = buffer.getChannelData(0)
    for (let i = 0; i < samples.length; i++) {
      const t = i / samples.length
      const click = Math.exp(-t * 48) + (t < 0.16 ? 0 : Math.exp(-(t - 0.16) * 48))
      samples[i] = (Math.random() * 2 - 1) * (0.14 + click * 0.7)
    }
    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = true
    const filter = context.createBiquadFilter()
    filter.frequency.value = 440
    track = context.createGain()
    track.gain.value = 0
    source.connect(filter).connect(track).connect(context.destination)
    source.start()
  }
  running.value = !running.value
  mix()
  if (running.value)
    await context.resume()
  else
    await context.suspend()
}

function stop(error = false) {
  status.value = error ? 'error' : 'idle'
  mixer.setVoiceActive(false)
}

async function announce() {
  const player = voice.value
  if (!player)
    return
  if (status.value === 'playing' || status.value === 'loading') {
    player.pause()
    stop()
    return
  }
  if (!player.src || status.value === 'error')
    player.src = clip
  status.value = 'loading'
  try {
    await player.play()
  }
  catch {
    if (status.value === 'loading')
      stop(true)
  }
}

onBeforeUnmount(() => {
  voice.value?.pause()
  void context?.close()
})
</script>

<template>
  <p>「{{ greeting?.data?.text }}」</p>
  <audio ref="voice" preload="none" @playing="status = 'playing'; mixer.setVoiceActive(true)" @ended="stop()" @error="stop(true)" />
  <div class="actions">
    <button type="button" :aria-pressed="running" @click="rails">
      {{ en ? 'Rail ambience' : '车轮声' }}
    </button>
    <button v-if="greeting" type="button" @click="announce">
      {{ status === 'playing' || status === 'loading' ? en ? 'Pause' : '暂停' : en ? 'Play greeting' : '听小云说话' }}
    </button>
  </div>
  <label>{{ en ? 'Rail volume' : '车轮音量' }} <input v-model.number="volume" type="range" min="0" max="1" step="0.05"></label>
  <p role="status">
    {{ status === 'error' ? en ? 'Voice unavailable. Try again.' : '配音加载失败，请重试。' : en ? 'The wheels quiet down during the announcement.' : '小云说话时，车轮声会自动降低。' }}
  </p>
  <small>Breeze TTS 2 · <a class="h-link" href="/guide/authoring-voice#xiaoyun-opening-voice">{{ en ? 'Non-commercial preview' : '文档非商业试听' }}</a></small>
</template>

<style scoped>
label {
  display: flex;
  gap: 12px;
  margin-top: 14px;
}
input {
  flex: 1;
  min-width: 0;
  accent-color: var(--vp-c-brand-1);
}
</style>
