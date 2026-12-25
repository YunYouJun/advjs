import type { Argv } from 'yargs'
import process from 'node:process'
import { resolve } from 'pathe'
import { AdvCommandError } from '../commands/errors'
import { createCliError, runCliCommand } from './output'

export function installAssetsCommand(cli: Argv) {
  cli.command(
    'assets <action>',
    'Pull, verify, inspect, generate, and register project assets',
    args => args
      .positional('action', {
        choices: ['pull', 'status', 'verify', 'plan', 'ingest', 'reject', 'accept', 'compare'] as const,
        demandOption: true,
        type: 'string',
      })
      .option('root', {
        default: '.',
        describe: 'ADV.JS project root',
        type: 'string',
      })
      .option('kind', {
        choices: ['background', 'cg', 'character', 'expression'] as const,
        default: 'background',
        describe: 'Asset generation kind used by adv assets plan',
        type: 'string',
      })
      .option('scene', {
        describe: 'Scene id whose imagePrompt should become a generation task',
        type: 'string',
      })
      .option('cg', {
        describe: 'CG id used when planning a CG generation task',
        type: 'string',
      })
      .option('character', {
        describe: 'Character id used when planning character or expression batch tasks',
        type: 'string',
      })
      .option('expressions', {
        describe: 'Comma-separated expression IDs for batch planning',
        type: 'string',
      })
      .option('prompt', {
        describe: 'Explicit prompt override for CG, character, or expression batch planning',
        type: 'string',
      })
      .option('ref', {
        describe: 'Project-relative consistency reference image (repeatable)',
        type: 'string',
        array: true,
      })
      .option('variant', {
        describe: 'Download variant (repeatable); default selects the base entry',
        type: 'string',
        array: true,
      })
      .option('originals', {
        describe: 'Select base entries and original variants together',
        type: 'boolean',
      })
      .option('all-variants', {
        describe: 'Select base entries and every named variant',
        type: 'boolean',
      })
      .option('task', {
        describe: 'Asset generation task id',
        type: 'string',
      })
      .option('candidate', {
        describe: 'Project-relative candidate file under the task candidate directory',
        type: 'string',
      })
      .option('candidate-id', {
        describe: 'Candidate id used by reject or accept',
        type: 'string',
      })
      .option('executor', {
        default: 'codex-imagegen',
        describe: 'Provider-neutral executor id recorded in provenance',
        type: 'string',
      })
      .option('model', {
        describe: 'Optional model name recorded in provenance',
        type: 'string',
      })
      .option('reason', {
        describe: 'Human review reason required when rejecting a candidate',
        type: 'string',
      })
      .option('width', {
        describe: 'Target width override (defaults: 1536 for background/cg, 1024 for character/expression)',
        type: 'number',
      })
      .option('height', {
        describe: 'Target height override (defaults: 864 for background/cg, 1536 for character/expression)',
        type: 'number',
      })
      .option('confirm', {
        default: false,
        describe: 'Confirm that the selected candidate was visually reviewed and accepted',
        type: 'boolean',
      })
      .option('replace-existing', {
        default: false,
        describe: 'Separately approve replacing an existing stable asset id',
        type: 'boolean',
      })
      .strict()
      .help(),
    async (argv) => {
      const action = String(argv.action) as 'pull' | 'status' | 'verify' | 'plan' | 'ingest' | 'reject' | 'accept' | 'compare'
      const root = String(argv.root)
      const projectRoot = resolve(root)
      const commands = await import('../commands/assets')
      const required = (value: unknown, flag: string) => {
        if (typeof value !== 'string' || !value.trim())
          throw new AdvCommandError('ADV_USAGE', `${flag} is required for adv assets ${action}`)
        return value
      }
      const result = await runCliCommand({
        command: 'assets',
        json: Boolean(argv.json),
        run: async () => {
          if (action === 'pull' || action === 'status' || action === 'verify') {
            if ((argv.originals && argv.variant?.length) || (argv.allVariants && (argv.originals || argv.variant?.length)))
              throw new AdvCommandError('ADV_USAGE', 'Use only one of --variant, --originals or --all-variants')
            const { manageAdvAssetCache } = await import('../commands/assets-download')
            return await manageAdvAssetCache(action, {
              root,
              variants: argv.originals ? ['default', 'original'] : argv.variant,
              allVariants: Boolean(argv.allVariants),
            })
          }
          if (action === 'plan') {
            const kind = String(argv.kind ?? 'background')
            const referenceImages = argv.ref?.map(path => ({ path: String(path), role: 'identity' as const }))
            const explicitWidth = argv.width !== undefined ? Number(argv.width) : undefined
            const explicitHeight = argv.height !== undefined ? Number(argv.height) : undefined
            if (kind === 'cg') {
              const planned = await commands.planCgAssetGeneration({
                root,
                cgId: required(argv.cg, '--cg'),
                prompt: required(argv.prompt, '--prompt'),
                width: explicitWidth ?? 1536,
                height: explicitHeight ?? 864,
                referenceImages,
              })
              return {
                action,
                root: projectRoot,
                taskId: planned.task.id,
                status: planned.task.status,
                candidateDirectory: planned.candidateDirectory,
              }
            }
            if (kind === 'character') {
              const planned = await commands.planCharacterAssetGeneration({
                root,
                characterId: required(argv.character, '--character'),
                prompt: argv.prompt ? String(argv.prompt) : undefined,
                width: explicitWidth ?? 1024,
                height: explicitHeight ?? 1536,
                referenceImages,
              })
              return {
                action,
                root: projectRoot,
                taskId: planned.task.id,
                status: planned.task.status,
                candidateDirectory: planned.candidateDirectory,
              }
            }
            if (kind === 'expression') {
              const list = required(argv.expressions, '--expressions').split(',').map(s => s.trim()).filter(Boolean)
              const batched = await commands.planCharacterExpressionBatch({
                root,
                characterId: required(argv.character, '--character'),
                expressions: list,
                basePrompt: argv.prompt ? String(argv.prompt) : undefined,
                width: explicitWidth ?? 1024,
                height: explicitHeight ?? 1536,
                referenceImages,
              })
              return {
                action,
                root: projectRoot,
                batchId: batched.batchId,
                taskIds: batched.tasks.map(item => item.task.id),
                status: 'planned' as const,
                candidateDirectories: batched.tasks.map(item => item.candidateDirectory),
              }
            }
            if (referenceImages?.length)
              throw new AdvCommandError('ADV_USAGE', '--ref is supported with --kind cg, character, or expression (not background)')
            const planned = await commands.planBackgroundAssetGeneration({
              root,
              sceneId: required(argv.scene, '--scene'),
              width: explicitWidth ?? 1536,
              height: explicitHeight ?? 864,
            })
            return {
              action,
              root: projectRoot,
              taskId: planned.task.id,
              status: planned.task.status,
              candidateDirectory: planned.candidateDirectory,
            }
          }
          if (action === 'compare') {
            const taskId = required(argv.task, '--task')
            const compared = await commands.compareAssetGenerationCandidates({ root, taskId })
            return {
              action,
              root: projectRoot,
              taskId,
              comparison: compared.comparison,
            }
          }
          if (action === 'ingest') {
            const ingested = await commands.ingestAssetGenerationCandidate({
              root,
              taskId: required(argv.task, '--task'),
              candidatePath: required(argv.candidate, '--candidate'),
              executor: {
                id: String(argv.executor),
                model: argv.model ? String(argv.model) : undefined,
              },
            })
            return {
              action,
              root: projectRoot,
              taskId: ingested.task.id,
              status: ingested.task.status,
              candidateId: ingested.candidate!.id,
            }
          }
          if (action === 'reject') {
            const rejected = await commands.rejectAssetGenerationCandidate({
              root,
              taskId: required(argv.task, '--task'),
              candidateId: required(argv.candidateId, '--candidate-id'),
              reason: required(argv.reason, '--reason'),
            })
            return {
              action,
              root: projectRoot,
              taskId: rejected.task.id,
              status: rejected.task.status,
              candidateId: String(argv.candidateId),
            }
          }
          if (!argv.confirm) {
            throw new AdvCommandError(
              'ADV_USAGE',
              'adv assets accept requires --confirm after visual review; generation success is not approval',
            )
          }
          const accepted = await commands.acceptAssetGenerationCandidate({
            root,
            taskId: required(argv.task, '--task'),
            candidateId: required(argv.candidateId, '--candidate-id'),
            replaceExisting: Boolean(argv.replaceExisting),
          })
          return {
            action,
            root: projectRoot,
            taskId: accepted.task.id,
            status: accepted.task.status,
            candidateId: String(argv.candidateId),
            assetId: accepted.asset.id,
            writes: accepted.writes,
            ...(accepted.bindingNote ? { bindingNote: accepted.bindingNote } : {}),
          }
        },
        mapError: error => createCliError(
          error instanceof AdvCommandError ? error.code : 'ADV_INTERNAL',
          error,
        ),
      })
      if (!argv.json && result) {
        if ('items' in result) {
          for (const item of result.items)
            process.stdout.write(`${item.id}: ${item.variant} ${item.state}${item.downloaded ? ' (downloaded)' : ''}\n`)
          process.stdout.write(`${result.action}: ${result.verified} verified, ${result.missing} missing, ${result.corrupt} corrupt, ${result.lfsPointer} lfs-pointer, ${result.downloaded} downloaded\n`)
          if (result.lfsPointer)
            process.stdout.write('Run git lfs pull to download the content of lfs-pointer entries\n')
        }
        else if ('comparison' in result && result.comparison) {
          process.stdout.write(`compare: ${result.taskId} (${result.comparison.candidateCount} candidate(s), target ${result.comparison.target.width}x${result.comparison.target.height})\n`)
          for (const candidate of result.comparison.candidates)
            process.stdout.write(`  - ${candidate.id}: ${candidate.width}x${candidate.height} (${candidate.aspectRatio}, delta=${candidate.aspectRatioDelta}, status=${candidate.status})\n`)
        }
        else if ('batchId' in result && result.taskIds) {
          process.stdout.write(`plan: ${result.batchId} (${result.taskIds.length} task(s))\n`)
          for (const id of result.taskIds)
            process.stdout.write(`  - ${id}\n`)
        }
        else {
          process.stdout.write(`${result.action}: ${result.taskId} (${result.status})\n`)
          if ('bindingNote' in result && result.bindingNote)
            process.stdout.write(`note: ${result.bindingNote}\n`)
        }
      }
    },
  )
}
