import type {
  HudBadgeWidget,
  HudCompassWidget,
  HudListWidget,
  HudMinimapWidget,
  OwnedHudWidget,
} from './types'
import { WORLD_HEIGHT, WORLD_WIDTH } from './manager'

function createEl<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const el = document.createElement(tag)
  if (className)
    el.className = className
  if (text !== undefined)
    el.textContent = text
  return el
}

function renderBadge(widget: HudBadgeWidget): HTMLElement {
  const card = createEl('div', `ext-hud-card ext-badge ext-tone-${widget.tone ?? 'neutral'}`)
  if (widget.ariaLabel)
    card.setAttribute('aria-label', widget.ariaLabel)
  card.append(
    createEl('span', 'ext-hud-label', widget.label),
    createEl('strong', 'ext-hud-value', widget.value),
  )
  return card
}

function renderCompass(widget: HudCompassWidget): HTMLElement {
  const card = createEl('div', 'ext-hud-card ext-compass')
  const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  arrow.setAttribute('viewBox', '0 0 24 24')
  arrow.setAttribute('aria-hidden', 'true')
  arrow.classList.add('ext-compass-arrow')
  if (typeof widget.angleDeg === 'number')
    arrow.style.transform = `rotate(${widget.angleDeg}deg)`
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', 'M4 12h15m0 0-5-5m5 5-5 5')
  arrow.append(path)

  const body = createEl('div', 'ext-compass-body')
  const top = createEl('div', 'ext-compass-row')
  top.append(
    createEl('strong', 'ext-hud-value', widget.heading),
    createEl('span', 'ext-hud-coords', widget.label),
  )
  body.append(top)
  if (widget.targetLabel) {
    const detail = typeof widget.distance === 'number'
      ? `${widget.targetLabel} · ${widget.distance}px`
      : widget.targetLabel
    body.append(createEl('span', 'ext-hud-sub', detail))
  }
  card.append(arrow, body)
  return card
}

function renderList(widget: HudListWidget): HTMLElement {
  const card = createEl('div', 'ext-hud-card ext-checklist')
  card.append(createEl('div', 'ext-hud-label', widget.title))
  const list = createEl('ul', 'ext-checklist-items')
  for (const item of widget.items) {
    const li = createEl('li', item.done ? 'is-done' : undefined)
    li.append(createEl('span', 'ext-check-mark', item.done ? '✓' : '·'))
    li.append(createEl('span', 'ext-check-text', item.label))
    if (item.value)
      li.append(createEl('span', 'ext-check-value', item.value))
    list.append(li)
  }
  card.append(list)
  return card
}

function drawMinimapCanvas(canvas: HTMLCanvasElement, widget: HudMinimapWidget) {
  canvas.width = widget.width
  canvas.height = widget.height
  const ctx = canvas.getContext('2d')
  if (!ctx)
    return
  const sx = widget.width / WORLD_WIDTH
  const sy = widget.height / WORLD_HEIGHT
  const rect = (color: string, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = color
    ctx.fillRect(Math.round(x * sx), Math.round(y * sy), Math.max(1, Math.round(w * sx)), Math.max(1, Math.round(h * sy)))
  }

  // Harbor sea, land masses, footbridge, and wooden pier silhouettes.
  ctx.fillStyle = '#1b2c4e'
  ctx.fillRect(0, 0, widget.width, widget.height)
  rect('#40537d', 0, 0, WORLD_WIDTH, 82)
  rect('#5b8459', 24, 108, 214, 82)
  rect('#5b8459', 292, 104, 148, 70)
  rect('#c47d56', 216, 139, 96, 25)
  rect('#c47d56', 132, 176, 33, 36)
  rect('#c47d56', 114, 203, 72, 25)

  if (widget.waypoints?.length) {
    ctx.fillStyle = '#ffed99b3'
    for (const point of widget.waypoints)
      ctx.fillRect(Math.round(point.x * sx), Math.round(point.y * sy), 2, 2)
  }

  for (const landmark of widget.landmarks) {
    const lx = Math.round(landmark.x * sx)
    const ly = Math.round(landmark.y * sy)
    ctx.fillStyle = '#16142b'
    ctx.fillRect(lx - 3, ly - 3, 6, 6)
    ctx.fillStyle = landmark.color
    ctx.fillRect(lx - 2, ly - 2, 4, 4)
    if (landmark.active) {
      ctx.strokeStyle = '#fff5bd'
      ctx.lineWidth = 1
      ctx.strokeRect(lx - 3.5, ly - 3.5, 7, 7)
    }
  }

  const px = Math.round(widget.player.x * sx)
  const py = Math.round(widget.player.y * sy)
  ctx.fillStyle = '#20162d'
  ctx.fillRect(px - 3, py - 3, 6, 6)
  ctx.fillStyle = '#fff5c2'
  ctx.fillRect(px - 2, py - 2, 4, 4)
}

function renderMinimap(widget: HudMinimapWidget): HTMLElement {
  const card = createEl('figure', 'ext-hud-card ext-minimap')
  const caption = createEl('figcaption', 'ext-hud-label', widget.title)
  const canvas = createEl('canvas')
  canvas.setAttribute('aria-label', `${widget.title}，当前位置 ${Math.round(widget.player.x)}, ${Math.round(widget.player.y)}`)
  drawMinimapCanvas(canvas, widget)
  card.append(caption, canvas)
  return card
}

export function createExtensionHud(container: HTMLElement) {
  function render(items: readonly OwnedHudWidget[]) {
    if (!items.length) {
      container.replaceChildren()
      container.hidden = true
      return
    }
    const nodes: HTMLElement[] = []
    for (const { extensionId, widget } of items) {
      let node: HTMLElement
      switch (widget.kind) {
        case 'badge':
          node = renderBadge(widget)
          break
        case 'compass':
          node = renderCompass(widget)
          break
        case 'list':
          node = renderList(widget)
          break
        case 'minimap':
          node = renderMinimap(widget)
          break
      }
      node.dataset.extensionId = extensionId
      node.dataset.widgetId = widget.id
      nodes.push(node)
    }
    container.replaceChildren(...nodes)
    container.hidden = false
  }

  return { render }
}
