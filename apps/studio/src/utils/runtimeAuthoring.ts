import type {
  AuthoringOverride,
  AuthoringProgramResult,
  AuthoringProgramRow,
  MarkdownCompiler,
  MarkdownResourceCatalog,
} from '@advjs/core'
import type { AdvAst } from '@advjs/types'
import type { ChapterInfo } from '../composables/useProjectContent'
import type { StudioGameSettings } from './projectRuntimeFiles'
import { compileAuthoringProgram, createAuthoringChapterIdMap } from '@advjs/core'
import { createStudioRuntimePlugins } from './studioRuntimePlugins'

export type RuntimeAuthoringOverride = AuthoringOverride
export type RuntimeProgramRow = AuthoringProgramRow
export interface RuntimeAuthoringResult extends AuthoringProgramResult {
  preview?: AdvAst.Item[]
}

export const createStudioChapterIdMap = createAuthoringChapterIdMap

/**
 * Compile the open project with Studio's bundled runtime plugins.
 * The shared implementation lives in `@advjs/core` so native hosts agree.
 */
export async function compileRuntimeAuthoringProject(
  chapters: readonly ChapterInfo[],
  settings: StudioGameSettings,
  override?: RuntimeAuthoringOverride,
  resources?: MarkdownResourceCatalog,
  { markdownCompiler, glossary }: { markdownCompiler?: MarkdownCompiler, glossary?: string } = {},
): Promise<RuntimeAuthoringResult> {
  const result = await compileAuthoringProgram({
    chapters,
    markdownCompiler,
    glossary,
    glossarySourcePath: 'adv/glossary.md',
    requiredPlugins: settings.requiredPlugins,
    plugins: createStudioRuntimePlugins(),
    override,
    resources,
  })
  if (!override || !markdownCompiler)
    return result
  const files = chapters.map(chapter => chapter.file)
  if (!files.includes(override.file))
    files.push(override.file)
  const id = createStudioChapterIdMap(files).get(override.file)!
  return { ...result, preview: markdownCompiler.readChapter(id)?.ast.children }
}
