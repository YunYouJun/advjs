export function nextReadingPage(el: HTMLElement | null) {
  if (!el?.clientHeight || el.scrollTop + el.clientHeight >= el.scrollHeight - 1)
    return false

  // Keep a partial last line on the next page, even after a manual swipe.
  const style = getComputedStyle(el)
  if (style.overflowY !== 'auto')
    return false
  const line = Number.parseFloat(style.lineHeight)
  const boundary = Math.floor((el.scrollTop + el.clientHeight) / line) * line
  el.scrollTop = boundary > el.scrollTop ? boundary : el.scrollTop + el.clientHeight
  return true
}
