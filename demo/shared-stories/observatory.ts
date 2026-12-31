import { defineAdvPlugin } from '@advjs/runtime'

/** The renderer can be 2D or 3D. Only the dial reading enters the snapshot. */
export const observatory = defineAdvPlugin({
  name: 'observatory',
  version: '1.0.0',
  nodes: {
    calibrate({ activity, node }) {
      activity('calibrate', { target: node.data?.target ?? 7 })
    },
  },
  activities: {
    calibrate({ state, input }, result) {
      state.variables.aligned = result === input.target
    },
  },
})
