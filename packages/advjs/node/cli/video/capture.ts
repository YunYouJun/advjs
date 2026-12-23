import type { Page } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { appendFile } from 'node:fs/promises'

export async function startCapture(page: Page, file: string, abort: (error: Error) => void) {
  await page.exposeFunction('captureFailed', (message: string) => abort(new Error(message)))
  await page.exposeFunction('writeVideoChunk', async (data: string) => {
    await appendFile(file, Buffer.from(data, 'base64'))
  })
  await page.evaluate(async () => {
    const host = window as any
    const stream = await navigator.mediaDevices.getDisplayMedia({
      preferCurrentTab: true,
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
      video: { width: innerWidth, height: innerHeight, frameRate: 30 },
    } as DisplayMediaStreamOptions)
    const settings = stream.getVideoTracks()[0]?.getSettings()
    if (settings?.displaySurface !== 'browser' || settings.width !== innerWidth || settings.height !== innerHeight || !stream.getAudioTracks().length)
      throw new Error(`Expected a ${innerWidth}x${innerHeight} tab with audio, got ${settings?.displaySurface} ${settings?.width}x${settings?.height}`)
    const recorder = new MediaRecorder(stream, {
      mimeType: 'video/webm;codecs=vp9,opus',
      videoBitsPerSecond: 8000000,
      audioBitsPerSecond: 160000,
    })
    let pending = Promise.resolve()
    let backlog = 0
    let failure: Error | undefined
    function fail(error: Error) {
      failure = error
      void host.captureFailed(error.message)
    }
    recorder.onerror = () => fail(new Error('MediaRecorder failed'))
    for (const track of stream.getTracks())
      track.onended = () => fail(new Error('Tab capture track ended'))
    recorder.ondataavailable = ({ data }) => {
      if (failure)
        return
      if (++backlog > 8) {
        fail(new Error('Video writer fell behind'))
        return
      }
      pending = pending.then(async () => {
        const bytes = new Uint8Array(await data.arrayBuffer())
        let binary = ''
        for (let i = 0; i < bytes.length; i += 32768)
          binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
        await host.writeVideoChunk(btoa(binary))
        backlog--
      }).catch(fail)
    }
    host.finishCapture = async () => {
      if (recorder.state !== 'recording' || stream.getTracks().some(track => track.readyState !== 'live'))
        throw new Error('Capture ended prematurely')
      await new Promise<void>((resolve) => {
        recorder.onstop = () => resolve()
        recorder.stop()
      })
      stream.getTracks().forEach(track => track.stop())
      await pending
      if (failure)
        throw failure
    }
    recorder.start(500)
  })
  return () => page.evaluate(() => (window as any).finishCapture())
}
