// Gallery sources are highlighted separately at build time by showcase/stories.data.ts.
import { compileStories } from './compile-stories'

await compileStories(new URL('../docs/.vitepress/theme/components/showcase/stories/', import.meta.url))
