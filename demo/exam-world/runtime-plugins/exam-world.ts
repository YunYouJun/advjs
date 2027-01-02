import type { JsonObject, JsonValue } from '@advjs/types'
import { defineAdvPlugin } from '@advjs/core'

function asRecord(value: JsonValue): JsonObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value
    : undefined
}

function asNumber(value: JsonValue | undefined, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function pushUniqueString(target: JsonObject, key: string, item: string) {
  const current = Array.isArray(target[key]) ? [...target[key]] : []
  if (!current.includes(item))
    current.push(item)
  target[key] = current
}

export function examWorldPlugin() {
  return defineAdvPlugin({
    name: 'exam-world',
    version: '1.0.0',
    client: {
      module: './runtime-plugins/exam-world.ts',
      export: 'examWorldPlugin',
      activities: {
        'answer-sheet': {
          module: './runtime-plugins/ExamSheetActivity.vue',
          export: 'default',
        },
        'anti-cheat': {
          module: './runtime-plugins/AntiCheatActivity.vue',
          export: 'default',
        },
      },
    },
    nodes: {
      'answer-sheet': ({ activity, node }) => {
        activity('answer-sheet', {
          ...node.data,
        })
      },
      'anti-cheat': ({ activity, state, node }) => {
        activity('anti-cheat', {
          playCount: asNumber(state.variables.playCount, 0),
          milkTeaOrder: typeof state.variables.milkTeaOrder === 'string' ? state.variables.milkTeaOrder : '',
          forgotJie: state.variables.forgotJie === true,
          solutionStyle: typeof state.variables.solutionStyle === 'string' ? state.variables.solutionStyle : '',
          ...node.data,
        })
      },
    },
    activities: {
      'answer-sheet': ({ state }, result) => {
        const data = asRecord(result)
        const style = typeof data?.solutionStyle === 'string' ? data.solutionStyle : 'lagrange'
        const forgotJie = data?.forgotJie === true

        state.variables.solutionStyle = style
        state.variables.forgotJie = forgotJie

        const currentExam = asNumber(state.variables.examScore, 60)
        const currentSync = asNumber(state.variables.syncScore, 0)
        const currentRebel = asNumber(state.variables.rebelScore, 0)

        if (style === 'lagrange') {
          state.variables.examScore = currentExam + (forgotJie ? -12 : 30)
        }
        else if (style === 'simple') {
          state.variables.examScore = currentExam + (forgotJie ? -12 : 12)
          state.variables.syncScore = currentSync + 2
          pushUniqueString(state.variables, 'unlockedAchievements', 'simple-proof')
        }
        else if (style === 'obvious') {
          state.variables.examScore = Math.max(0, currentExam + (forgotJie ? -12 : 5))
          state.variables.rebelScore = currentRebel + 1
          pushUniqueString(state.variables, 'unlockedAchievements', 'obviously-true')
        }
        else {
          state.variables.examScore = Math.max(0, currentExam - (forgotJie ? 12 : 5))
          state.variables.rebelScore = currentRebel + 2
        }

        if (forgotJie)
          pushUniqueString(state.variables, 'unlockedAchievements', 'forgot-jie')
      },
      'anti-cheat': ({ state }, result) => {
        const data = asRecord(result)
        const passed = data?.passed === true
        const dodgeCount = asNumber(data?.dodgeCount, 0)

        state.variables.antiCheatPassed = passed
        state.variables.antiCheatDodgeCount = dodgeCount

        const currentExam = asNumber(state.variables.examScore, 60)
        const currentRebel = asNumber(state.variables.rebelScore, 0)

        if (passed)
          state.variables.examScore = currentExam + 15
        else
          state.variables.examScore = Math.max(0, currentExam - 5)

        if (dodgeCount > 0)
          state.variables.rebelScore = currentRebel + Math.min(2, dodgeCount)

        if (dodgeCount >= 3)
          pushUniqueString(state.variables, 'unlockedAchievements', 'blank-chaser')

        if (asNumber(state.variables.playCount, 0) >= 1)
          pushUniqueString(state.variables, 'unlockedAchievements', 'meta-cheater')
      },
    },
    activityRollback: {
      'answer-sheet': 'supported',
      'anti-cheat': 'supported',
    },
  })
}
