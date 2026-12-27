import type { Point } from './map'

export interface HarborFrame {
  readonly position: Readonly<Point>
  readonly task: 'talk' | 'signal' | 'done'
  /** Seconds, or zero with reduced motion. */
  readonly time: number
}

/** Trusted local code only. No dynamic loading or access to the quest or saves. */
export interface HarborExtension {
  id: string
  name: string
  enabled: boolean
  draw: (ctx: CanvasRenderingContext2D, frame: HarborFrame) => void
}

export function createExtensionLayer(extensions: readonly HarborExtension[]) {
  const enabled = new Set<string>()
  const ids = new Set<string>()
  for (const extension of extensions) {
    if (!extension.id || ids.has(extension.id))
      throw new Error(`Invalid or duplicate harbor extension: ${extension.id}`)
    ids.add(extension.id)
    if (extension.enabled)
      enabled.add(extension.id)
  }

  return {
    isEnabled: (id: string) => enabled.has(id),
    setEnabled(id: string, value: boolean) {
      if (!ids.has(id))
        throw new Error(`Unknown harbor extension: ${id}`)
      if (value)
        enabled.add(id)
      else
        enabled.delete(id)
    },
    draw(ctx: CanvasRenderingContext2D, position: Point, task: HarborFrame['task'], time: number) {
      if (!enabled.size)
        return
      const frame = Object.freeze({ position: Object.freeze({ ...position }), task, time })
      for (const extension of extensions) {
        if (!enabled.has(extension.id))
          continue
        ctx.save()
        try {
          extension.draw(ctx, frame)
        }
        catch (error) {
          enabled.delete(extension.id)
          console.error(`Disabled harbor extension: ${extension.id}`, error)
        }
        finally {
          ctx.restore()
        }
      }
    },
  }
}
