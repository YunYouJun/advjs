import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(scriptDir, '..')
const hubRoot = join(repoRoot, 'demo/play-hub')
const distRoot = join(hubRoot, 'dist')
const examDist = join(distRoot, 'exam')

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    stdio: 'inherit',
    env: process.env,
  })
  if (result.status !== 0)
    throw new Error(`Command failed: ${command} ${args.join(' ')} (exit ${result.status ?? 'unknown'})`)
}

run('pnpm', ['build:advjs'])
run('pnpm', ['--filter', '@advjs/plugin-three', 'build'])

rmSync(distRoot, { recursive: true, force: true })
mkdirSync(distRoot, { recursive: true })

run('pnpm', ['-C', 'demo/exam-world', 'exec', 'adv', 'build', '--base=/exam/', '--outDir', '../play-hub/dist/exam'])

cpSync(join(hubRoot, 'index.html'), join(distRoot, 'index.html'))
cpSync(join(hubRoot, '_redirects'), join(distRoot, '_redirects'))
cpSync(join(hubRoot, 'public/og-play.png'), join(distRoot, 'og-play.png'))
cpSync(join(repoRoot, 'docs/public/favicon.svg'), join(distRoot, 'favicon.svg'))

if (!existsSync(join(distRoot, 'index.html')))
  throw new Error('Missing play-hub dist/index.html')
if (!existsSync(join(distRoot, 'og-play.png')))
  throw new Error('Missing play-hub dist/og-play.png')
if (!existsSync(join(examDist, 'index.html')))
  throw new Error('Missing play-hub dist/exam/index.html')

console.log('Built play.advjs.org hub into demo/play-hub/dist (with /exam/)')
