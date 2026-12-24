import { defineConfig, normalizePath } from 'vite'
import { compileHarbor } from './compile.ts'

export default defineConfig({
  base: './',
  plugins: [{
    name: 'harbor-script',
    enforce: 'pre',
    async transform(source, id) {
      if (normalizePath(id.split('?', 1)[0]).endsWith('/harbor.adv.md'))
        return `export default ${JSON.stringify(await compileHarbor(source))}`
    },
  }],
})
