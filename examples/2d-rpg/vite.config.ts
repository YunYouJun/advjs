import { defineConfig, normalizePath } from 'vite'
import { compileDelivery, compileHarbor } from './compile.ts'

export default defineConfig({
  base: './',
  plugins: [{
    name: 'harbor-script',
    enforce: 'pre',
    async transform(source, id) {
      const path = normalizePath(id.split('?', 1)[0])
      if (path.endsWith('/harbor.adv.md'))
        return `export default ${JSON.stringify(await compileHarbor(source))}`
      if (path.endsWith('/delivery.adv.md'))
        return `export default ${JSON.stringify(await compileDelivery(source, file => this.addWatchFile(file)))}`
    },
  }],
})
