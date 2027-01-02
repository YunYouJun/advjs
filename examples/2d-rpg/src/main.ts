import type { CustomExtensionSpec, HarborTask, ReadonlyHarborState } from './extensions'
import type { Destination, Point } from './map'
import type { Frame, Quest } from './quest'
import type { TapFeedback } from './scene'
import {
  createBuiltinExtensions,
  createExtensionHud,
  createExtensionManager,
  createExtensionPanel,
  parseCustomExtensionJson,
  readExtensionPrefs,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  writeExtensionPrefs,
} from './extensions'
import { approach, near, places } from './map'
import { fresh, readProgress, saveKey } from './save'
import { actor, createScene } from './scene'
import { createWalker } from './walker'
import './style.css'

function element<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T
}
const canvas = element<HTMLCanvasElement>('world')
const story = element<HTMLDialogElement>('story')
const mail = element<HTMLDialogElement>('mail')
const menu = element<HTMLDialogElement>('menu')
const extensionsDialog = element<HTMLDialogElement>('extensions-dialog')
const extensionHudEl = element('extension-hud')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const controller = new AbortController()
const events = { signal: controller.signal }
let progress = fresh()
let quest: Quest | undefined
let frame: Frame | undefined
let busy = false
let redraw = true
let noticeTimer: number
let wasMoving = false
let lastTimeSeconds = 0

function notify(text: string) {
  const notice = element('notice')
  notice.textContent = text
  notice.hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => {
    notice.hidden = true
  }, 4200)
}

try {
  progress = readProgress(localStorage.getItem(saveKey))
}
catch {
  notify('无法读取进度，已从邮局重新开始。')
}

let walker = createWalker(progress.position)
let destination: Destination | undefined
let tap: (TapFeedback & { until: number }) | undefined
let press: PointerEvent | undefined
let tappedMarker: Destination | undefined

function task(): HarborTask {
  return progress.signal ? 'done' : frame?.kind === 'explore' ? 'signal' : 'talk'
}
function canWalk() {
  return !busy && !menu.open && !story.open && !mail.open && !extensionsDialog.open
}
function destinations(): Destination[] {
  if (progress.signal)
    return []
  return task() === 'signal' ? ['lamp', 'bell'] : ['keeper']
}

function getExtensionState(): ReadonlyHarborState {
  return {
    position: { x: walker.position.x, y: walker.position.y },
    facing: walker.facing >= 0 ? 1 : -1,
    moving: wasMoving,
    task: task(),
    signal: progress.signal,
    activeDestinations: destinations(),
    places,
    approach,
    worldSize: { width: WORLD_WIDTH, height: WORLD_HEIGHT },
    reducedMotion: reduced.matches,
    dialogOpen: story.open || menu.open || extensionsDialog.open,
    mailOpen: mail.open,
    time: lastTimeSeconds,
  }
}

const { prefs: extensionPrefs } = readExtensionPrefs()
const builtins = createBuiltinExtensions({
  guideLightsEnabled: import.meta.env.VITE_HARBOR_GUIDE === '1',
})
const reservedExtensionIds = new Set(builtins.map(extension => extension.manifest.id))
const extensionHud = createExtensionHud(extensionHudEl)

function persistExtensionPrefs() {
  writeExtensionPrefs(extensionPrefs)
}

const extensionManager = createExtensionManager({
  stateProvider: { getState: getExtensionState },
  initialPreferences: extensionPrefs.enabled,
  onPreferenceChange(id, enabled) {
    extensionPrefs.enabled[id] = enabled
    persistExtensionPrefs()
  },
  onChange() {
    extensionHud.render(extensionManager.getHudWidgets())
  },
  onVisualChange() {
    redraw = true
  },
})

for (const builtin of builtins)
  extensionManager.register(builtin, { source: 'builtin', removable: false })

// Re-validate persisted custom specs before registering them.
const validCustomSpecs: CustomExtensionSpec[] = []
for (const rawSpec of extensionPrefs.customSpecs) {
  let serialized = ''
  try {
    serialized = JSON.stringify(rawSpec)
  }
  catch {
    continue
  }
  const parsed = parseCustomExtensionJson(serialized, reservedExtensionIds)
  if (!parsed.ok)
    continue
  try {
    extensionManager.register(parsed.extension, {
      source: 'custom-json',
      removable: true,
    })
    validCustomSpecs.push(parsed.spec)
  }
  catch {
    // Ignore duplicate or incompatible persisted custom specs without blocking boot.
  }
}
extensionPrefs.customSpecs = validCustomSpecs

const extensionPanel = createExtensionPanel({
  dialog: extensionsDialog,
  manager: extensionManager,
  reservedIds: reservedExtensionIds,
  onCustomRegister(spec) {
    extensionPrefs.customSpecs = [
      ...extensionPrefs.customSpecs.filter(item => item.manifest.id !== spec.manifest.id),
      spec,
    ]
    extensionPrefs.enabled[spec.manifest.id] = spec.manifest.defaultEnabled
    persistExtensionPrefs()
  },
  onCustomRemove(id) {
    extensionPrefs.customSpecs = extensionPrefs.customSpecs.filter(item => item.manifest.id !== id)
    delete extensionPrefs.enabled[id]
    persistExtensionPrefs()
  },
  onFeedback(message) {
    notify(message)
  },
})

const scene = createScene(canvas, extensionManager)
let lastTask: HarborTask = task()
let lastReportedPosition: Point = { ...walker.position }

function syncTaskEvent() {
  const nextTask = task()
  if (nextTask !== lastTask) {
    const previousTask = lastTask
    lastTask = nextTask
    extensionManager.emit({ type: 'quest:phase', from: previousTask, to: nextTask })
  }
}

function save() {
  progress.position = walker.position
  try {
    localStorage.setItem(saveKey, JSON.stringify(progress))
  }
  catch {
    notify('浏览器无法保存进度，关闭页面后将重新开始。')
  }
}

function button(label: string, action: () => void) {
  const el = document.createElement('button')
  el.textContent = label
  el.onclick = action
  return el
}

const labels = {
  keeper: { travel: '前往邮局', action: '与阿汐交谈', arrival: '已到邮局，再点一次交谈' },
  lamp: { travel: '前往灯塔', action: '点亮灯塔', arrival: '已到灯塔，再点一次亮灯' },
  bell: { travel: '前往雾钟', action: '敲响雾钟', arrival: '已到雾钟，再点一次敲钟' },
}
const controls = {
  keeper: button('', () => interact('keeper')),
  lamp: button('', () => interact('lamp')),
  bell: button('', () => interact('bell')),
}
const replay = button('再玩一次', () => openMenu(true))
const deliver = button('', visit)
deliver.className = 'primary'

function touchHint(walking: boolean, ready?: Destination) {
  if (tap?.blocked)
    return '这里走不到，试试陆地或木桥'
  if (walking)
    return destination ? `正在${labels[destination].travel}，抵达后再点一次` : '沿路标行走，可随时点别处改道'
  if (progress.signal)
    return progress.mail ? '回到窗边，或点地面继续探索' : '带上邮袋，去云乐坊找小云'
  if (!ready)
    return '点按钮自动前往，到达后再点一次'
  if (ready === 'keeper' && !destination)
    return '点地面行走，点叹号交谈'
  return labels[ready].arrival
}

function updateLabels() {
  const targets = destinations()
  const walking = walker.trail.length > 0
  const ready = walking ? undefined : targets.find(place => near(walker.position, place))
  // Preserve the active pointer and keyboard focus while crossing tiles.
  for (const place of targets) {
    const label = place === ready ? labels[place].action : labels[place].travel
    if (controls[place].textContent !== label)
      controls[place].textContent = label
    controls[place].classList.toggle('primary', place === (walking ? destination : ready))
  }
  const message = touchHint(walking, ready)
  const hint = element('hint')
  if (hint.textContent !== message)
    hint.textContent = message
}

function walkTo(point: Point, place?: Destination) {
  const target = walker.walkTo(point)
  if (target)
    destination = place
  const blocked = !target
  tap = { point: target ?? point, blocked, until: performance.now() + (target ? 600 : 1400) }
  extensionManager.emit({ type: 'map:tap', point: target ?? point, blocked })
  updateLabels()
  redraw = true
}

function clearGuide() {
  destination = undefined
  tap = undefined
  updateLabels()
  redraw = true
}

function stop() {
  press = undefined
  tappedMarker = undefined
  walker.stop()
  clearGuide()
}

function show() {
  redraw = true
  element('objective').textContent = {
    talk: '在邮局门口找阿汐',
    signal: '点亮灯塔或敲响雾钟',
    done: progress.signal === 'lamp' ? '灯火引航 · 邮船已靠岸' : '钟声引航 · 邮船已靠岸',
  }[task()]
  syncTaskEvent()
  updateLabels()
  deliver.textContent = !progress.mail ? '送信给小云' : progress.mail.snapshot.state?.status === 'ended' ? '重读来信' : '继续读信'
  const actions = progress.signal ? [deliver, replay] : destinations().map(place => controls[place])
  element('actions').replaceChildren(...actions)
  const current = frame
  if (current?.kind === 'dialog' || current?.kind === 'choice') {
    const choices = current.kind === 'choice'
    const face = element<HTMLCanvasElement>('portrait').getContext('2d')!
    face.setTransform(1, 0, 0, 1, 15, 26)
    face.clearRect(-15, -26, 30, 30)
    actor(face, !choices)
    const answers = element('answers')
    element('speaker').textContent = choices ? '你的回答' : current.speaker
    element('line').textContent = choices ? '' : current.text
    if (choices) {
      answers.replaceChildren(...current.options.map(choice =>
        button(choice.label, () => run(() => quest!.choose(choice.id)))))
    }
    else {
      const next = button('继续', () => run(() => quest!.next()))
      next.className = 'next'
      answers.replaceChildren(next)
    }
    if (!story.open) {
      story.showModal()
      extensionManager.emit({ type: 'dialog:open', target: 'story' })
    }
    answers.querySelector('button')?.focus({ preventScroll: true })
  }
  else {
    if (story.open) {
      story.close()
      extensionManager.emit({ type: 'dialog:close', target: 'story' })
    }
    canvas.focus({ preventScroll: true })
  }
}

// Only stable states are saved. During a pending activity the map owns input
// again. No promise needs to survive a page reload.
async function run(action: () => Promise<unknown>) {
  if (busy || menu.open || extensionsDialog.open)
    return
  busy = true
  stop()
  try {
    await action()
    if (controller.signal.aborted)
      return
    frame = quest?.frame()
    if (frame?.kind === 'end')
      quest = undefined
    progress.story = quest?.snapshot()
    save()
    show()
  }
  catch {
    quest = undefined
    frame = undefined
    show()
    notify('暂时无法读取剧情，请再次与阿汐交谈。')
  }
  finally {
    busy = false
  }
}

function talk() {
  return run(async () => {
    const [{ openQuest }, { default: program }] = await Promise.all([
      import('./quest'),
      import('./harbor.adv.md'),
    ])
    try {
      quest = await openQuest(program, progress.story)
      if (progress.story && progress.story.state.variables.signal !== (progress.signal ?? ''))
        throw new Error('Inconsistent harbor signal')
      quest.frame()
    }
    catch (error) {
      if (!progress.story)
        throw error
      quest = undefined
      notify('剧情进度已失效，保留角色位置和港口状态。')
    }
  })
}

async function visit() {
  if (!canWalk() || !progress.signal || progress.story)
    return
  stop()
  busy = true
  extensionManager.emit({ type: 'dialog:open', target: 'mail' })
  try {
    const { showLetter } = await import('./mail')
    if (controller.signal.aborted)
      return
    await showLetter(mail, progress.signal, progress.mail, {
      save(snapshot) {
        progress.mail = { snapshot, open: true }
        save()
      },
      exit: leaveLetter,
    })
  }
  catch {
    notify('暂时无法打开来信，请稍后再试。')
  }
  finally {
    busy = false
  }
}

// A native close event is queued. Save before returning control to the map
// so an immediate reload cannot reopen a letter the player just put away.
function leaveLetter() {
  if (!progress.mail?.open)
    return
  progress.mail.open = false
  save()
  mail.close()
  extensionManager.emit({ type: 'dialog:close', target: 'mail' })
  show()
}
mail.oncancel = (event) => {
  event.preventDefault()
  leaveLetter()
}
mail.onclose = () => {
  if (!mail.open)
    leaveLetter()
}

function interact(place: Destination) {
  if (!canWalk() || !destinations().includes(place))
    return
  canvas.focus({ preventScroll: true })
  if (walker.trail.length || !near(walker.position, place)) {
    walkTo(approach[place], place)
    return
  }
  extensionManager.emit({ type: 'player:interact', target: place, position: walker.position })
  if (place === 'keeper')
    return void talk()
  const active = frame
  if (active?.kind === 'explore') {
    void run(async () => {
      if (await quest?.signal(active.requestId, place, walker.position)) {
        progress.signal = place
        extensionManager.emit({ type: 'quest:signal', signal: place, position: walker.position })
      }
    })
  }
}

// A drag or a second finger must not choose an ending on release.
canvas.addEventListener('pointerdown', (event) => {
  tappedMarker = undefined
  press = canWalk() && event.isPrimary && event.button === 0 ? event : undefined
}, events)
canvas.addEventListener('pointercancel', () => {
  press = undefined
  tappedMarker = undefined
}, events)
canvas.addEventListener('pointerup', (event) => {
  const start = press
  press = undefined
  if (!start || event.pointerId !== start.pointerId || !canWalk()
    || Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 12) {
    return
  }
  const point = scene.toMap(event)
  tappedMarker = destinations().find((place) => {
    const { x, y } = places[place]
    return Math.abs(point.x - x) < 17 && point.y > y - (place === 'lamp' ? 106 : 56) && point.y < y + 7
  })
  if (!tappedMarker)
    walkTo(point)
}, events)
// Opening a modal during pointerup can retarget the same tap's click to the
// new Continue button on WebKit. Consume the click on the map first.
canvas.addEventListener('click', () => {
  const place = tappedMarker
  tappedMarker = undefined
  if (place)
    interact(place)
}, events)

canvas.addEventListener('keydown', (event) => {
  if (!canWalk() || event.altKey || event.ctrlKey || event.metaKey || event.isComposing)
    return
  if (event.repeat) {
    event.preventDefault()
    return
  }
  if (walker.keyDown(event.code)) {
    clearGuide()
    event.preventDefault()
    return
  }
  if (event.code === 'Escape')
    canvas.blur()
  if (!['KeyE', 'Enter', 'Space'].includes(event.code))
    return
  event.preventDefault()
  const place = destinations().find(target => near(walker.position, target))
  if (place)
    interact(place)
  else if (progress.signal)
    void visit()
}, events)
canvas.addEventListener('keyup', event => walker.keyUp(event.code), events)
canvas.addEventListener('blur', (event) => {
  // Focusing an action on pointerdown must not turn "go" into "interact"
  // before the click, even if the last step has entered the interaction radius.
  if (walker.trail.length && event.relatedTarget instanceof Node && element('actions').contains(event.relatedTarget))
    return
  stop()
}, events)
window.addEventListener('blur', stop, events)
document.addEventListener('visibilitychange', () => {
  if (document.hidden)
    stop()
}, events)
window.addEventListener('pagehide', save, events)
story.oncancel = (event) => {
  if (busy)
    event.preventDefault()
}
story.onclose = () => {
  // A native close may skip cancel. The host also closes the dialog to explore.
  if (story.open || (frame?.kind !== 'dialog' && frame?.kind !== 'choice'))
    return
  extensionManager.emit({ type: 'dialog:close', target: 'story' })
  void run(async () => {
    quest = undefined
  })
}
story.onkeydown = (event) => {
  if (event.repeat && (event.code === 'Enter' || event.code === 'Space'))
    event.preventDefault()
}

function openMenu(restart: boolean) {
  if (!canWalk())
    return
  stop()
  element('heading').textContent = restart ? '重新开始？' : '在雾灯港探索'
  element('instructions').hidden = restart
  element('reset-note').hidden = !restart
  element('back').textContent = restart ? '取消' : '继续探索'
  element('confirm').hidden = !restart
  menu.showModal()
  extensionManager.emit({ type: 'dialog:open', target: 'menu' })
}
element('extensions-btn').onclick = () => {
  if (!canWalk())
    return
  stop()
  extensionPanel.open()
  extensionManager.emit({ type: 'dialog:open', target: 'extensions' })
}
extensionsDialog.onclose = () => {
  extensionManager.emit({ type: 'dialog:close', target: 'extensions' })
  canvas.focus({ preventScroll: true })
}
element('help').onclick = () => openMenu(false)
element('restart').onclick = () => openMenu(true)
element('back').onclick = () => menu.close()
menu.onclose = () => {
  extensionManager.emit({ type: 'dialog:close', target: 'menu' })
  canvas.focus({ preventScroll: true })
}
element('confirm').onclick = () => {
  menu.close()
  quest = undefined
  frame = undefined
  progress = fresh()
  walker = createWalker(progress.position)
  lastReportedPosition = { ...walker.position }
  extensionManager.emit({ type: 'player:move', from: lastReportedPosition, to: walker.position })
  save()
  show()
}

let previous = performance.now()
let handle = 0
let lastTile = walker.position
function draw(now: number, moving: boolean) {
  lastTimeSeconds = reduced.matches ? 0 : now / 1000
  scene.draw(walker, moving, task(), progress.signal, lastTimeSeconds, tap)
  redraw = false
}
function paint(now: number) {
  const dt = Math.min((now - previous) / 1000, 0.05)
  const moving = canWalk() && walker.tick(dt)
  previous = now
  lastTimeSeconds = reduced.matches ? 0 : now / 1000
  if (tap && now >= tap.until) {
    tap = undefined
    updateLabels()
    redraw = true
  }
  if (walker.position !== lastTile) {
    const previousPos = lastReportedPosition
    lastTile = walker.position
    lastReportedPosition = { x: walker.position.x, y: walker.position.y }
    extensionManager.emit({ type: 'player:move', from: previousPos, to: lastReportedPosition })
    updateLabels()
  }
  extensionManager.update(dt)
  if (wasMoving && !moving)
    save()
  if (!mail.open && (redraw || moving || wasMoving || !reduced.matches))
    draw(now, moving)
  wasMoving = moving
  handle = requestAnimationFrame(paint)
}
reduced.addEventListener('change', () => {
  redraw = true
}, events)
const resize = new ResizeObserver(() => {
  // Changing the backing dimensions clears the canvas before the next frame.
  scene.resize()
  draw(performance.now(), wasMoving)
})
resize.observe(canvas)
scene.resize()
extensionHud.render(extensionManager.getHudWidgets())
draw(previous, false)
handle = requestAnimationFrame(paint)
if (progress.story) {
  void talk()
}
else {
  show()
  if (progress.mail?.open)
    void visit()
}

import.meta.hot?.dispose(() => {
  controller.abort()
  cancelAnimationFrame(handle)
  resize.disconnect()
  clearTimeout(noticeTimer)
  extensionPanel.dispose()
  extensionManager.disposeAll()
})
