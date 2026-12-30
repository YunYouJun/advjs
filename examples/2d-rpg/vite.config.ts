import { advScriptPlugin } from '@advjs/core/vite'
import { defineConfig } from 'vite'
import { deliverySource, harborSource } from './compile.ts'

export default defineConfig({
  base: './',
  plugins: [
    advScriptPlugin({
      resolveSource({ path, code, addWatchFile }) {
        if (path.endsWith('/harbor.adv.md'))
          return harborSource(code)
        if (path.endsWith('/delivery.adv.md'))
          return deliverySource(code, addWatchFile)
        return null
      },
    }),
  ],
})
