import { describe, expect, it, vi } from 'vitest'
import { createBrowserAudioBackend } from '../../../packages/client/audio/browser'

function createFakeAudioContext() {
  const nodes: Array<{
    connections: unknown[]
    connect: ReturnType<typeof vi.fn>
    disconnect: ReturnType<typeof vi.fn>
    gain: { value: number, cancelScheduledValues: ReturnType<typeof vi.fn>, setValueAtTime: ReturnType<typeof vi.fn>, linearRampToValueAtTime: ReturnType<typeof vi.fn> }
  }> = []
  const destinations: Array<{
    stream: { getTracks: () => Array<{ stop: ReturnType<typeof vi.fn> }> }
    tracks: Array<{ stop: ReturnType<typeof vi.fn> }>
  }> = []

  const makeGain = () => {
    const connections: unknown[] = []
    const node = {
      connections,
      connect: vi.fn((dest: unknown) => {
        connections.push(dest)
      }),
      disconnect: vi.fn((dest?: unknown) => {
        if (dest === undefined) {
          connections.length = 0
          return
        }
        const index = connections.indexOf(dest)
        if (index >= 0)
          connections.splice(index, 1)
      }),
      gain: {
        value: 1,
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
      },
    }
    nodes.push(node)
    return node
  }

  const context = {
    currentTime: 0,
    state: 'running',
    destination: { kind: 'destination' },
    createGain: vi.fn(makeGain),
    createMediaStreamDestination: vi.fn(() => {
      const track = { stop: vi.fn() }
      const dest = {
        tracks: [track],
        stream: { getTracks: () => [track] },
      }
      destinations.push(dest)
      return dest
    }),
    close: vi.fn(async () => {}),
  } as unknown as AudioContext

  return { context, nodes, destinations }
}

describe('browser audio bus stem capture', () => {
  it('taps each requested bus independently and disconnects cleanly on dispose', () => {
    const { context, nodes, destinations } = createFakeAudioContext()
    const backend = createBrowserAudioBackend({ context })

    const musicCapture = backend.createBusCapture('music')
    const voiceCapture = backend.createBusCapture('voice')

    // Graph order created in browser.ts: [master, music, ambience, voice, sfx, ui]
    const masterNode = nodes[0]!
    const musicNode = nodes[1]!
    const ambienceNode = nodes[2]!
    const voiceNode = nodes[3]!

    expect(musicNode.connect).toHaveBeenCalledWith(destinations[0])
    expect(voiceNode.connect).toHaveBeenCalledWith(destinations[1])
    expect(ambienceNode.connections).toEqual([masterNode])
    expect(musicCapture.stream).toBe(destinations[0]!.stream)
    expect(voiceCapture.stream).toBe(destinations[1]!.stream)

    // Main bus routing to master remains intact after disposing music tap.
    musicCapture.dispose()
    expect(musicNode.disconnect).toHaveBeenCalledWith(destinations[0])
    expect(musicNode.connections).toEqual([masterNode])
    expect(destinations[0]!.tracks[0]!.stop).toHaveBeenCalledTimes(1)
    expect(destinations[1]!.tracks[0]!.stop).not.toHaveBeenCalled()

    // Idempotent second dispose does not throw or double-disconnect.
    musicCapture.dispose()
    expect(destinations[0]!.tracks[0]!.stop).toHaveBeenCalledTimes(1)

    voiceCapture.dispose()
    expect(voiceNode.disconnect).toHaveBeenCalledWith(destinations[1])
    expect(destinations[1]!.tracks[0]!.stop).toHaveBeenCalledTimes(1)

    backend.dispose()
  })
})
