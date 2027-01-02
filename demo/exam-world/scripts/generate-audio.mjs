import { Buffer } from 'node:buffer'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(scriptDir, '..')
const publicAudioDir = join(projectRoot, 'public/audio')
const tempDir = join(projectRoot, '.tmp-audio')
const sampleRate = 44_100

function midiFreq(midi) {
  return 440 * 2 ** ((midi - 69) / 12)
}

function writeWav(samples, channels = 1) {
  const bytesPerSample = 2
  const dataSize = samples.length * bytesPerSample
  const wav = Buffer.alloc(44 + dataSize)
  wav.write('RIFF', 0, 'ascii')
  wav.writeUInt32LE(36 + dataSize, 4)
  wav.write('WAVEfmt ', 8, 'ascii')
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(channels, 22)
  wav.writeUInt32LE(sampleRate, 24)
  wav.writeUInt32LE(sampleRate * channels * bytesPerSample, 28)
  wav.writeUInt16LE(channels * bytesPerSample, 32)
  wav.writeUInt16LE(bytesPerSample * 8, 34)
  wav.write('data', 36, 'ascii')
  wav.writeUInt32LE(dataSize, 40)

  let peak = 0
  for (let i = 0; i < samples.length; i++)
    peak = Math.max(peak, Math.abs(samples[i]))
  const gain = peak > 0.001 ? 0.82 / peak : 1

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] * gain))
    wav.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2)
  }
  return wav
}

function renderExamHallBgm() {
  const duration = 16
  const total = sampleRate * duration
  const out = new Float32Array(total)
  const scale = [60, 62, 64, 67, 69, 72, 67, 64]
  const bassNotes = [48, 48, 53, 55]

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate
    const beatFloat = t * 2 // 120 BPM
    const beatIdx = Math.floor(beatFloat)
    const beatPhase = beatFloat - beatIdx

    // Comedic ticking metronome
    const tickEnv = Math.exp(-beatPhase * 42)
    const tickFreq = beatIdx % 2 === 0 ? 1100 : 880
    const tick = Math.sin(2 * Math.PI * tickFreq * beatPhase * 0.5) * tickEnv * 0.16

    // Bouncy marimba-like staccato melody
    const eighthFloat = t * 4
    const eighthIdx = Math.floor(eighthFloat)
    const eighthPhase = eighthFloat - eighthIdx
    const note = midiFreq(scale[eighthIdx % scale.length])
    const noteEnv = Math.min(1, eighthPhase / 0.04) * Math.exp(-eighthPhase * 9.5)
    const lead = (Math.sin(2 * Math.PI * note * t) + 0.25 * Math.sin(4 * Math.PI * note * t)) * noteEnv * 0.24

    // Walking bass
    const bassFreq = midiFreq(bassNotes[Math.floor(beatIdx / 4) % bassNotes.length])
    const bassEnv = Math.exp(-beatPhase * 5.2)
    const bass = Math.sin(2 * Math.PI * bassFreq * t) * bassEnv * 0.28

    // Gentle fade edges for seamless loop
    const edge = Math.min(1, t / 0.06, (duration - t) / 0.06)
    out[i] = (tick + lead + bass) * edge
  }
  return { samples: out, duration }
}

function renderSunsetEscapeBgm() {
  const duration = 16
  const total = sampleRate * duration
  const out = new Float32Array(total)
  const chords = [
    [53, 57, 60, 64], // Fmaj7
    [55, 59, 62, 67], // G
    [52, 55, 59, 64], // Em7
    [57, 60, 64, 67], // Am7
  ]
  const melody = [72, 71, 69, 67, 64, 67, 69, 72]

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate
    const barIdx = Math.floor(t / 4) % chords.length
    const barPhase = (t % 4) / 4
    const chord = chords[barIdx]

    let pad = 0
    for (const midi of chord) {
      const f = midiFreq(midi)
      pad += Math.sin(2 * Math.PI * f * t) * 0.07
    }
    const padBreath = Math.sin(Math.PI * barPhase) ** 0.7

    // Warm plucked melody
    const melFloat = t * 1
    const melIdx = Math.floor(melFloat) % melody.length
    const melPhase = melFloat - Math.floor(melFloat)
    const mf = midiFreq(melody[melIdx])
    const mEnv = Math.min(1, melPhase / 0.05) * Math.exp(-melPhase * 3.1)
    const lead = (Math.sin(2 * Math.PI * mf * t) + 0.18 * Math.sin(4 * Math.PI * mf * t)) * mEnv * 0.25

    const edge = Math.min(1, t / 0.12, (duration - t) / 0.12)
    out[i] = (pad * padBreath + lead) * edge
  }
  return { samples: out, duration }
}

function renderSchoolBell() {
  const duration = 2.0
  const total = Math.floor(sampleRate * duration)
  const out = new Float32Array(total)
  const chimes = [
    { start: 0.0, midi: 69 }, // A4
    { start: 0.45, midi: 65 }, // F4
    { start: 0.9, midi: 67 }, // G4
    { start: 1.35, midi: 60 }, // C4
  ]

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate
    let val = 0
    for (const chime of chimes) {
      const dt = t - chime.start
      if (dt < 0)
        continue
      const f = midiFreq(chime.midi)
      const env = Math.min(1, dt / 0.01) * Math.exp(-dt * 4.2)
      val += (Math.sin(2 * Math.PI * f * dt) + 0.35 * Math.sin(4 * Math.PI * f * dt) + 0.12 * Math.sin(6 * Math.PI * f * dt)) * env * 0.4
    }
    out[i] = val
  }
  return { samples: out, duration }
}

function renderRedStamp() {
  const duration = 0.65
  const total = Math.floor(sampleRate * duration)
  const out = new Float32Array(total)
  let seed = 1337
  const noise = () => {
    seed = (seed * 16807) % 2147483647
    return (seed / 2147483647) * 2 - 1
  }

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate
    // Stamp slap thud
    const thudFreq = 160 * Math.exp(-t * 18) + 48
    const thud = Math.sin(2 * Math.PI * thudFreq * t) * Math.exp(-t * 14) * 0.72
    const slap = noise() * Math.exp(-t * 36) * 0.42
    // Comedic "wrong answer" buzz tail
    const buzzStart = Math.max(0, t - 0.06)
    const buzzEnv = t > 0.06 ? Math.exp(-buzzStart * 7.5) : 0
    const buzz = (Math.sin(2 * Math.PI * 195 * t) + 0.5 * Math.sin(2 * Math.PI * 207 * t)) * buzzEnv * 0.34
    out[i] = thud + slap + buzz
  }
  return { samples: out, duration }
}

function renderPageFlip() {
  const duration = 0.35
  const total = Math.floor(sampleRate * duration)
  const out = new Float32Array(total)
  let seed = 4242
  let prev = 0

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate
    seed = (seed * 16807) % 2147483647
    const white = (seed / 2147483647) * 2 - 1
    // Simple high-pass-ish crisp paper rustle
    const hp = white - prev * 0.78
    prev = white
    const env = Math.sin(Math.PI * Math.min(1, t / duration)) ** 1.2 * (0.65 + 0.35 * Math.sin(t * 75))
    out[i] = hp * env * 0.45
  }
  return { samples: out, duration }
}

function renderShockSting() {
  const duration = 0.9
  const total = Math.floor(sampleRate * duration)
  const out = new Float32Array(total)

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate
    const slide = 360 + 620 * Math.min(1, t / 0.14)
    const env = Math.min(1, t / 0.015) * Math.exp(-t * 4.2)
    const chord = Math.sin(2 * Math.PI * slide * t)
      + 0.48 * Math.sin(2 * Math.PI * slide * 1.414 * t)
      + 0.32 * Math.sin(2 * Math.PI * slide * 2.02 * t)
    out[i] = chord * env * 0.34
  }
  return { samples: out, duration }
}

function renderCheerDing() {
  const duration = 0.75
  const total = Math.floor(sampleRate * duration)
  const out = new Float32Array(total)

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate
    const e1 = Math.min(1, t / 0.01) * Math.exp(-t * 6.5)
    const n1 = Math.sin(2 * Math.PI * midiFreq(76) * t) * e1 * 0.42
    const t2 = Math.max(0, t - 0.12)
    const e2 = t >= 0.12 ? Math.min(1, t2 / 0.01) * Math.exp(-t2 * 5.2) : 0
    const n2 = (Math.sin(2 * Math.PI * midiFreq(83) * t2) + 0.25 * Math.sin(4 * Math.PI * midiFreq(83) * t2)) * e2 * 0.44
    out[i] = n1 + n2
  }
  return { samples: out, duration }
}

const specs = [
  { id: 'bgm/exam-hall', kind: 'bgm', file: 'audio/bgm/exam-hall.mp3', title: '紧张考场节拍', loop: true, render: renderExamHallBgm },
  { id: 'bgm/sunset-escape', kind: 'bgm', file: 'audio/bgm/sunset-escape.mp3', title: '夕阳翻墙旋律', loop: true, render: renderSunsetEscapeBgm },
  { id: 'sfx/school-bell', kind: 'sfx', file: 'audio/sfx/school-bell.mp3', title: '上下课钟声', loop: false, render: renderSchoolBell },
  { id: 'sfx/red-stamp', kind: 'sfx', file: 'audio/sfx/red-stamp.mp3', title: '红笔零分盖章', loop: false, render: renderRedStamp },
  { id: 'sfx/page-flip', kind: 'sfx', file: 'audio/sfx/page-flip.mp3', title: '试卷翻页声', loop: false, render: renderPageFlip },
  { id: 'sfx/shock-sting', kind: 'sfx', file: 'audio/sfx/shock-sting.mp3', title: '震惊名场面', loop: false, render: renderShockSting },
  { id: 'sfx/cheer-ding', kind: 'sfx', file: 'audio/sfx/cheer-ding.mp3', title: '满分叮咚', loop: false, render: renderCheerDing },
]

await mkdir(join(publicAudioDir, 'bgm'), { recursive: true })
await mkdir(join(publicAudioDir, 'sfx'), { recursive: true })
await mkdir(join(projectRoot, 'adv/audio'), { recursive: true })
await mkdir(tempDir, { recursive: true })

const assets = []

for (const spec of specs) {
  const { samples, duration } = spec.render()
  const wavPath = join(tempDir, `${spec.id.replace('/', '-')}.wav`)
  const outPath = join(projectRoot, 'public', spec.file)
  await writeFile(wavPath, writeWav(samples, 1))

  const bitrate = spec.kind === 'bgm' ? '64k' : '96k'
  const ffmpeg = spawnSync('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-i',
    wavPath,
    '-codec:a',
    'libmp3lame',
    '-b:a',
    bitrate,
    '-ac',
    '1',
    '-ar',
    '44100',
    outPath,
  ], { stdio: 'inherit' })

  if (ffmpeg.status !== 0)
    throw new Error(`ffmpeg failed for ${spec.id} (exit ${ffmpeg.status})`)

  const bytes = await readFile(outPath)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  assets.push({
    id: spec.id,
    kind: spec.kind,
    type: 'audio',
    bundle: 'audio',
    title: spec.title,
    path: spec.file,
    objectKey: spec.file,
    sha256,
    bytes: bytes.byteLength,
    duration,
    loop: spec.loop,
    mimeType: 'audio/mpeg',
    license: 'CC0-1.0',
    source: {
      type: 'generated',
      model: 'deterministic-pcm-synth',
      promptVersion: 'exam-world-audio-v1',
      createdAt: '2027-01-03',
    },
  })
}

await rm(tempDir, { recursive: true, force: true })

const manifest = {
  schemaVersion: 2,
  id: 'exam-world',
  defaultProfile: 'local',
  profiles: {
    local: {
      provider: 'project',
      root: 'public',
    },
  },
  bundles: [
    {
      id: 'audio',
    },
  ],
  assets,
}

const mixer = {
  schemaVersion: 1,
  buses: {
    master: { gain: 0.9 },
    music: { gain: 0.52 },
    sfx: { gain: 0.85 },
    ui: { gain: 0.7 },
  },
}

await writeFile(join(projectRoot, 'adv/assets.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
await writeFile(join(projectRoot, 'adv/audio/mixer.json'), `${JSON.stringify(mixer, null, 2)}\n`, 'utf8')
console.log(`Generated ${assets.length} audio assets and updated adv/assets.json + adv/audio/mixer.json`)
