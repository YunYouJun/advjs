export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function isNearBottom(container: HTMLElement | null, threshold = 24): boolean {
  if (!container || !container.clientHeight)
    return true
  return container.scrollTop + container.clientHeight >= container.scrollHeight - threshold
}

function applyScrollTop(container: HTMLElement, top: number, instant: boolean): void {
  const target = Math.max(0, Math.min(top, Math.max(0, container.scrollHeight - container.clientHeight)))
  if (typeof container.scrollTo === 'function')
    container.scrollTo({ top: target, behavior: instant || prefersReducedMotion() ? 'auto' : 'smooth' })
  else
    container.scrollTop = target
}

export function scrollToBottom(container: HTMLElement | null, instant: boolean): void {
  if (!container)
    return
  applyScrollTop(container, container.scrollHeight, instant)
}

/**
 * Measure an entry or block inside `container` using unscaled layout coordinates
 * so transformed/rotated `AdvContainer` viewports agree with `scrollTop` / `clientHeight`.
 */
function layoutMetrics(container: HTMLElement, el: HTMLElement): { top: number, height: number } {
  let top = 0
  let current: HTMLElement | null = el
  let reached = false
  while (current && current !== container) {
    top += current.offsetTop
    const parent = current.offsetParent as HTMLElement | null
    if (parent === container) {
      reached = true
      break
    }
    if (parent && container.contains(parent)) {
      current = parent
      continue
    }
    break
  }
  if (reached && (el.offsetHeight > 0 || container.scrollHeight > 0))
    return { top, height: el.offsetHeight }
  const containerRect = container.getBoundingClientRect()
  const rect = el.getBoundingClientRect()
  const scaleY = container.clientHeight > 0 && containerRect.height > 0
    ? containerRect.height / container.clientHeight
    : 1
  return {
    top: (rect.top - containerRect.top) / scaleY + container.scrollTop,
    height: rect.height / scaleY,
  }
}

/**
 * Scroll so the newly added entry stays visible from its start when taller than
 * the viewport, instead of jumping past the opening lines.
 */
export function scrollToEntryStart(container: HTMLElement | null, entryEl: HTMLElement | null, instant: boolean): void {
  if (!container || !entryEl)
    return
  const { top: relativeTop, height } = layoutMetrics(container, entryEl)
  if (height > container.clientHeight * 0.85) {
    applyScrollTop(container, relativeTop - 12, instant)
    return
  }
  const relativeBottom = relativeTop + height
  if (relativeBottom > container.scrollTop + container.clientHeight) {
    const target = relativeBottom - container.clientHeight + 16
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight)
    const paddingBottom = typeof getComputedStyle === 'function'
      ? Number.parseFloat(getComputedStyle(container).paddingBottom) || 0
      : 0
    // Avoid stopping just inside trailing container padding, which wastes a page click.
    applyScrollTop(container, maxScroll - target <= Math.max(paddingBottom, 24) ? maxScroll : target, instant)
  }
}

/**
 * Advance by one visual block page without relying on a uniform line-height grid
 * (NVL pages mix headings, ruby annotations, dividers, paragraph gaps and choices).
 */
export function nextNvlPage(container: HTMLElement | null, instant: boolean): boolean {
  if (!container || !container.clientHeight || isNearBottom(container, 2))
    return false
  const viewportBottom = container.scrollTop + container.clientHeight
  const blocks = Array.from(container.querySelectorAll<HTMLElement>('[data-nvl-block]'))
  let target = container.scrollTop + Math.max(container.clientHeight * 0.85, 1)
  for (const block of blocks) {
    const { top, height } = layoutMetrics(container, block)
    const bottom = top + height
    if (top > container.scrollTop + 4 && bottom > viewportBottom) {
      target = Math.min(top - 8, target)
      break
    }
  }
  const nextTop = target > container.scrollTop + 2 ? target : viewportBottom
  applyScrollTop(container, nextTop, instant)
  return true
}
