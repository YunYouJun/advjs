import type { RuntimeSnapshot } from '@advjs/types'
import type { Signal } from './map'
import type { Progress } from './save'
import { getRuntimeNode, visibleRuntimeChoices } from '@advjs/core/runtime'
import portrait from '../../../demo/starter/public/img/characters/xiaoyun.webp'
import program from './delivery.adv.md'
import { letterSnapshot, openLetter, rereadLetter } from './letter'
import './mail.css'

const titles: Record<string, string> = {
  delivery: '雾灯港 · 尾声',
  letter: '窗边的来信',
  ending: '给明天的回答',
}

interface LetterHost {
  save: (snapshot: RuntimeSnapshot) => void
  exit: () => void
}

export async function showLetter(dialog: HTMLDialogElement, signal: Signal, mail: Progress['mail'], host: LetterHost) {
  const back = dialog.querySelector<HTMLButtonElement>('#return')!
  const face = dialog.querySelector<HTMLImageElement>('#xiaoyun')!
  const chapter = dialog.querySelector('#chapter')!
  const byline = dialog.querySelector('#byline')!
  const passage = dialog.querySelector('#passage')!
  const responses = dialog.querySelector('#responses')!
  let runtime: Awaited<ReturnType<typeof openLetter>>
  try {
    runtime = !mail?.open && mail?.snapshot.state?.status === 'ended'
      ? await rereadLetter(program, signal)
      : await openLetter(program, signal, mail?.snapshot)
  }
  catch (error) {
    if (!mail?.snapshot)
      throw error
    // The optional reading has its own version. An incompatible letter must
    // never invalidate the map or require a second crossing.
    runtime = await openLetter(program, signal)
  }

  let busy = false
  async function advance(action: () => Promise<unknown>, keyboard: boolean) {
    if (busy || !dialog.open)
      return
    busy = true
    try {
      await action()
      if (dialog.open)
        render(keyboard)
    }
    finally {
      busy = false
    }
  }

  function button(label: string, action: () => Promise<unknown>) {
    const option = document.createElement('button')
    option.textContent = label
    option.onclick = event => advance(action, event.detail === 0)
    return option
  }

  function render(keyboard: boolean) {
    const { state, current } = runtime
    const id = state.cursor.chapterId
    const text = String(current?.data?.text ?? '')
    dialog.dataset.chapter = id
    dialog.classList.remove('receipt')
    chapter.textContent = titles[id]
    face.hidden = current?.kind !== 'dialog'
    if (state.status === 'ended') {
      byline.textContent = text
      passage.textContent = String(state.variables.echo)
      responses.replaceChildren(
        button('重读来信', async () => { runtime = await rereadLetter(program, signal) }),
        button('回看送信', async () => { runtime = await openLetter(program, signal) }),
      )
    }
    else if (state.status === 'waiting-choice') {
      const options = visibleRuntimeChoices(current?.data, state)
      const handoff = options.some(option => option.id === 'read-letter')
      const previous = runtime.timeline().at(-1)
      byline.textContent = handoff ? '雾灯港 · 前传完' : id === 'delivery' ? '云乐坊 · 演示室' : '你的选择'
      passage.textContent = handoff
        ? '信送到了。现在，你是云乐坊今天的第一位来访者。午后的阳光正好，拆信吧。'
        : String((previous && getRuntimeNode(program, previous.cursor)?.data?.text) ?? '')
      responses.replaceChildren(...options.map(option => button(option.label, () => runtime.choose(option.id))))
      if (handoff) {
        dialog.classList.add('receipt')
        const leave = button('先回雾灯港', async () => host.exit())
        leave.className = 'secondary'
        responses.append(leave)
      }
    }
    else {
      byline.textContent = !face.hidden ? '小云' : id === 'delivery' ? '云乐坊 · 清晨' : '演示室 · 午后'
      passage.textContent = text
      const next = button('继续', () => runtime.next())
      next.className = 'next'
      responses.replaceChildren(next)
    }
    host.save(letterSnapshot(runtime))
    // A double tap on Continue must not also choose the new option beneath it.
    if (!keyboard && dialog.open && state.status !== 'playing') {
      const buttons = responses.querySelectorAll('button')
      buttons.forEach(button => button.disabled = true)
      window.setTimeout(() => buttons.forEach(button => button.disabled = false), 240)
    }
    if (!dialog.open)
      dialog.showModal()
    if (keyboard)
      responses.querySelector('button')?.focus({ preventScroll: true })
  }

  face.src = portrait
  back.onclick = host.exit
  dialog.onkeydown = (event) => {
    if (event.repeat && (event.code === 'Enter' || event.code === 'Space'))
      event.preventDefault()
  }
  render(!matchMedia('(pointer: coarse)').matches)
}
