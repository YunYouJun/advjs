import type { Argv } from 'yargs'
import type { StageReviewMotion } from '../review/frames'
import { readFile } from 'node:fs/promises'
import process from 'node:process'
import { consola } from 'consola'
import { colors } from 'consola/utils'
import { relative, resolve } from 'pathe'
import { AdvCommandError } from '../commands/errors'
import { t } from './i18n'
import { createCliError, runCliCommand } from './output'
import { parseRoute } from './video/route'

function mapReviewError(error: unknown) {
  return error instanceof AdvCommandError
    ? createCliError(error.code, error)
    : createCliError('ADV_INTERNAL', error)
}

export function installReviewCommand(cli: Argv) {
  cli.command(
    'review <action>',
    t('review.desc'),
    args => args
      .positional('action', { choices: ['frames'] as const, demandOption: true, type: 'string' })
      .option('url', { describe: t('review.url_desc'), type: 'string' })
      .option('start', { describe: t('review.start_desc'), type: 'string' })
      .option('until', { describe: t('review.until_desc'), type: 'string' })
      .option('route', { describe: t('review.route_desc'), type: 'string' })
      .option('out', { describe: t('review.out_desc'), type: 'string' })
      .option('viewport', { array: true, describe: t('review.viewport_desc'), type: 'string' })
      .option('target', { array: true, describe: t('review.target_desc'), type: 'string' })
      .option('max-frames', { default: 12, describe: t('review.max_frames_desc'), type: 'number' })
      .option('motion', { choices: ['full', 'reduced', 'none'] as const, default: 'full', describe: t('review.motion_desc'), type: 'string' })
      .option('sample-delay', { default: 250, describe: t('review.sample_delay_desc'), type: 'number' })
      .option('color-scheme', { choices: ['light', 'dark'] as const, describe: t('review.color_scheme_desc'), type: 'string' })
      .option('locale', { describe: t('review.locale_desc'), type: 'string' })
      .option('timeout', { default: 90, describe: t('review.timeout_desc'), type: 'number' })
      .strict()
      .help(),
    async (argv) => {
      const cwd = process.cwd()
      const json = Boolean(argv.json)
      const result = await runCliCommand({
        command: 'review.frames',
        json,
        run: async () => {
          const { captureStageReviewFrames, parseStageReviewViewports } = await import('../review/frames')
          let route
          if (argv.route) {
            const rawRoute = await readFile(resolve(cwd, argv.route), 'utf8').catch((cause) => {
              throw new AdvCommandError('ADV_USAGE', `Could not read route file "${argv.route}": ${cause instanceof Error ? cause.message : String(cause)}`)
            })
            try {
              route = parseRoute(JSON.parse(rawRoute))
            }
            catch (cause) {
              throw new AdvCommandError('ADV_USAGE', `Invalid route file "${argv.route}": ${cause instanceof Error ? cause.message : String(cause)}`)
            }
          }
          const captured = await captureStageReviewFrames({
            cwd,
            url: argv.url,
            start: argv.start,
            until: argv.until,
            route,
            outDir: argv.out,
            viewports: parseStageReviewViewports(argv.viewport?.map(String)),
            targets: argv.target?.map(String),
            maxFrames: Number(argv.maxFrames),
            motion: argv.motion as StageReviewMotion,
            sampleDelayMs: Number(argv.sampleDelay),
            colorScheme: argv.colorScheme as 'light' | 'dark' | undefined,
            locale: argv.locale,
            timeoutMs: Math.round(Number(argv.timeout) * 1000),
          })
          return {
            url: captured.url,
            outDir: relative(cwd, captured.outDir) || '.',
            report: relative(cwd, captured.report),
            motion: captured.motion,
            sampleDelayMs: captured.sampleDelayMs,
            frames: captured.frames.map(({ inline: _inline, ...frame }) => ({
              ...frame,
              file: relative(cwd, frame.file),
            })),
            missingTargets: captured.missingTargets,
            consoleErrors: captured.consoleErrors,
            summary: captured.summary,
          }
        },
        mapError: mapReviewError,
      })
      if (!json && result) {
        consola.success(t('review.frames_done', result.summary.totalFrames, result.outDir))
        for (const frame of result.frames) {
          const warnCount = frame.metrics.warnings.length
          const tag = warnCount > 0 ? colors.yellow(`${warnCount} issue(s)`) : colors.green('ok')
          consola.log(`  ${colors.dim(frame.viewport.padEnd(8))} ${`${frame.address.chapterId}#${frame.address.nodeId}`.padEnd(28)} ${tag}  ${frame.file}`)
        }
        for (const target of result.missingTargets)
          consola.warn(`Missing target: ${target}`)
        for (const error of result.consoleErrors)
          consola.error(error)
      }
    },
  )
}
