import type { Destination } from '../../map'
import type { ExtensionContext, ExtensionMarker, HarborEvent, HarborExtension } from '../types'

export const QUEST_TRACKER_ID = 'quest-tracker'

const MARKER_META: Readonly<Record<Destination, { label: string, color: string, offsetY: number }>> = {
  keeper: { label: '邮局 · 阿汐', color: '#95e4df', offsetY: 56 },
  lamp: { label: '灯塔', color: '#ffac47', offsetY: 58 },
  bell: { label: '雾钟', color: '#6addfb', offsetY: 62 },
}

/**
 * Built-in extension #3: Quest Tracker & Focus Assist (航行日志与辅助提示).
 * Combines `events:subscribe`, `state:read`, `map:markers`, `hud:widget`, and
 * `world:render` (overlay layer) to provide high-contrast target rings, labeled
 * map markers, a step checklist, and an event counter without altering saves.
 */
export function questTracker(defaultEnabled = false): HarborExtension {
  let interactions = 0
  let blockedTaps = 0
  let lastNotice = '等待行动'

  function sync(ctx: ExtensionContext) {
    const state = ctx.getState()
    const markers: ExtensionMarker[] = state.activeDestinations.map(place => ({
      id: `target-${place}`,
      x: state.places[place].x,
      y: state.places[place].y - MARKER_META[place].offsetY,
      color: MARKER_META[place].color,
      label: MARKER_META[place].label,
      shape: 'diamond',
    }))

    ctx.setMapOverlays({ markers, waypoints: [] })
    ctx.setHudWidgets([
      {
        kind: 'list',
        id: 'checklist',
        title: '航行步骤',
        items: [
          { label: '与阿汐交谈', done: state.task !== 'talk' },
          {
            label: state.signal === 'lamp'
              ? '已点亮灯塔'
              : state.signal === 'bell'
                ? '已敲响雾钟'
                : '点灯塔或敲雾钟',
            done: state.task === 'done',
          },
          { label: '送信给小云', done: false, value: state.task === 'done' ? '可出发' : '待解锁' },
        ],
      },
      {
        kind: 'badge',
        id: 'event-log',
        label: `互动 ${interactions} · 阻挡 ${blockedTaps}`,
        value: lastNotice,
        tone: blockedTaps > 0 ? 'warm' : 'info',
      },
    ])
  }

  return {
    manifest: {
      id: QUEST_TRACKER_ID,
      name: '航行日志与辅助提示',
      version: '1.0.0',
      description: '订阅互动与点击事件，在地图上标注目标名称并绘制高对比辅助光环，方便追踪进度与无障碍浏览。',
      capabilities: ['world:render', 'map:markers', 'hud:widget', 'state:read', 'events:subscribe'],
      defaultEnabled,
      author: 'ADV.JS',
      source: 'builtin',
    },
    setup(ctx) {
      interactions = 0
      blockedTaps = 0
      lastNotice = '已开启辅助'
      sync(ctx)
    },
    onEvent(event: HarborEvent, ctx) {
      switch (event.type) {
        case 'player:interact':
          interactions += 1
          lastNotice = `互动：${MARKER_META[event.target].label}`
          break
        case 'quest:phase':
          lastNotice = event.to === 'signal' ? '任务更新：选择信号' : event.to === 'done' ? '邮船已靠岸' : '回到邮局前'
          break
        case 'quest:signal':
          lastNotice = event.signal === 'lamp' ? '已点亮灯塔' : '已敲响雾钟'
          break
        case 'map:tap':
          if (event.blocked) {
            blockedTaps += 1
            lastNotice = '此处无法行走'
          }
          else {
            return
          }
          break
        case 'dialog:open':
          lastNotice = event.target === 'story' ? '正在交谈' : event.target === 'mail' ? '正在读信' : '查看面板'
          break
        default:
          return
      }
      sync(ctx)
    },
    onRender({ ctx, layer, time }, extCtx) {
      if (layer !== 'overlay')
        return
      const state = extCtx.getState()
      if (!state.activeDestinations.length)
        return
      const pulse = time === 0 ? 0 : Math.sin(time * 3.5) * 2
      ctx.lineWidth = 1.5
      ctx.setLineDash([4, 3])
      for (const place of state.activeDestinations) {
        const target = state.places[place]
        const rx = 18 + pulse
        const ry = 8 + pulse * 0.4
        ctx.strokeStyle = '#141326'
        ctx.beginPath()
        ctx.ellipse(target.x, target.y, rx + 1, ry + 1, 0, 0, Math.PI * 2)
        ctx.stroke()
        ctx.strokeStyle = MARKER_META[place].color
        ctx.beginPath()
        ctx.ellipse(target.x, target.y, rx, ry, 0, 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.setLineDash([])
    },
    dispose() {
      interactions = 0
      blockedTaps = 0
      lastNotice = '等待行动'
    },
  }
}
