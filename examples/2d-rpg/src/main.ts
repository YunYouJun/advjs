import type { Destination } from './map'
import type { Frame, Quest } from './quest'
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
const menu = element<HTMLDialogElement>('menu')
const scene = createScene(canvas)
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const controller = new AbortController()
const events = { signal: controller.signal }
let progress = fresh()
let quest: Quest | undefined
let frame: Frame | undefined
let busy = false
let redraw = true
let noticeTimer: number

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

function save() {
  progress.position = walker.position
  try {
    localStorage.setItem(saveKey, JSON.stringify(progress))
  }
  catch {
    notify('浏览器无法保存进度，关闭页面后将重新开始。')
  }
}

function task() {
  return progress.signal ? 'done' : frame?.kind === 'explore' ? 'signal' : 'talk'
}
function canWalk() {
  return !busy && !menu.open && !story.open
}
function button(label: string, action: () => void) {
  const el = document.createElement('button')
  el.textContent = label
  el.onclick = action
  return el
}

const labels = {
  keeper: ['前往邮局', '与阿汐交谈'],
  lamp: ['前往灯塔', '点亮灯塔'],
  bell: ['前往雾钟', '敲响雾钟'],
}
const controls = {
  keeper: button('', () => interact('keeper')),
  lamp: button('', () => interact('lamp')),
  bell: button('', () => interact('bell')),
}
function destinations(): Destination[] {
  if (progress.signal)
    return []
  return task() === 'signal' ? ['lamp', 'bell'] : ['keeper']
}

function updateLabels() {
  // Preserve the active pointer and keyboard focus while crossing tiles.
  for (const place of destinations()) {
    const label = labels[place][near(walker.position, place) ? 1 : 0]
    if (controls[place].textContent !== label)
      controls[place].textContent = label
  }
}

function show() {
  redraw = true
  element('objective').textContent = {
    talk: '在邮局门口找阿汐',
    signal: '点亮灯塔或敲响雾钟',
    done: progress.signal === 'lamp' ? '灯火引航 · 邮船已靠岸' : '钟声引航 · 邮船已靠岸',
  }[task()]
  updateLabels()
  element('actions').replaceChildren(...destinations().map(place => controls[place]))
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
    if (!story.open)
      story.showModal()
    answers.querySelector('button')?.focus({ preventScroll: true })
  }
  else {
    story.close()
    canvas.focus({ preventScroll: true })
  }
}

// Only stable states are saved. During a pending activity the map owns input
// again. No promise needs to survive a page reload.
async function run(action: () => Promise<unknown>) {
  if (busy || menu.open)
    return
  busy = true
  walker.stop()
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
function interact(place: Destination) {
  if (!canWalk() || !destinations().includes(place))
    return
  canvas.focus({ preventScroll: true })
  if (!near(walker.position, place)) {
    walker.walkTo(approach[place])
    return
  }
  if (place === 'keeper')
    return void talk()
  const active = frame
  if (active?.kind === 'explore') {
    void run(async () => {
      if (await quest?.signal(active.requestId, place, walker.position))
        progress.signal = place
    })
  }
}

canvas.addEventListener('pointerup', (event) => {
  if (!canWalk() || event.button !== 0 || !event.isPrimary)
    return
  const point = scene.toMap(event)
  const selected = destinations().find((place) => {
    const { x, y } = places[place]
    return Math.abs(point.x - x) < 17 && point.y > y - (place === 'lamp' ? 106 : 56) && point.y < y + 7
  })
  if (selected)
    interact(selected)
  else
    walker.walkTo(point)
}, events)

canvas.addEventListener('keydown', (event) => {
  if (!canWalk() || event.altKey || event.ctrlKey || event.metaKey || event.isComposing)
    return
  if (event.repeat) {
    event.preventDefault()
    return
  }
  if (walker.keyDown(event.code)) {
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
}, events)
canvas.addEventListener('keyup', event => walker.keyUp(event.code), events)
canvas.addEventListener('blur', () => walker.stop(), events)
window.addEventListener('blur', () => walker.stop(), events)
document.addEventListener('visibilitychange', () => {
  if (document.hidden)
    walker.stop()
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
  walker.stop()
  element('heading').textContent = restart ? '重新开始？' : '在雾灯港探索'
  element('instructions').textContent = restart
    ? '将清除这段故事的本地进度，回到邮局门前。'
    : '点击地面行走，或用方向键、WASD 移动。点击目标按钮可自动前往，抵达后再按一次或按 E 互动。\n\n对话中用 Tab 选择、回车确认，Esc 结束交谈。进度自动保存在这个浏览器中。'
  element('back').textContent = restart ? '取消' : '继续探索'
  element('confirm').hidden = !restart
  menu.showModal()
}
element('help').onclick = () => openMenu(false)
element('restart').onclick = () => openMenu(true)
element('back').onclick = () => menu.close()
menu.onclose = () => canvas.focus({ preventScroll: true })
element('confirm').onclick = () => {
  menu.close()
  quest = undefined
  frame = undefined
  progress = fresh()
  walker = createWalker(progress.position)
  save()
  show()
}

let previous = performance.now()
let handle = 0
let lastTile = walker.position
let wasMoving = false
function paint(now: number) {
  const moving = canWalk() && walker.tick(Math.min((now - previous) / 1000, 0.05))
  previous = now
  if (walker.position !== lastTile) {
    lastTile = walker.position
    updateLabels()
  }
  if (wasMoving && !moving)
    save()
  if (redraw || moving || wasMoving || !reduced.matches) {
    scene.draw(walker.player, walker.facing, moving, task(), progress.signal, reduced.matches ? 0 : now / 1000)
    redraw = false
  }
  wasMoving = moving
  handle = requestAnimationFrame(paint)
}
reduced.addEventListener('change', () => {
  redraw = true
}, events)
const resize = new ResizeObserver(() => {
  scene.resize()
  redraw = true
})
resize.observe(canvas)
scene.resize()
handle = requestAnimationFrame(paint)
if (progress.story)
  void talk()
else
  show()

import.meta.hot?.dispose(() => {
  controller.abort()
  cancelAnimationFrame(handle)
  resize.disconnect()
  clearTimeout(noticeTimer)
})
