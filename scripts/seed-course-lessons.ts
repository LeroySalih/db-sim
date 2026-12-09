// Command line for scripts/course-lessons.ts (the course units and lessons, made through the authoring tools):
//
//   npx tsx scripts/seed-course-lessons.ts [--root <folder>] [--replace]
//
// The lessons import engine modules that load sql.js's wasm by a Vite asset URL, so the Node module hook
// the authoring server uses is installed first and the lessons are imported after it.
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { installUrlHook } from '../mcp/hooks'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function parseArgs(argv: string[]): { root: string; replace: boolean } {
  let root = REPO
  let replace = false
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--replace') replace = true
    else if (argv[i] === '--root' && argv[i + 1]) root = path.resolve(argv[++i])
    else {
      process.stderr.write('Usage: npx tsx scripts/seed-course-lessons.ts [--root <folder>] [--replace]\n')
      process.exit(2)
    }
  }
  return { root, replace }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { root, replace } = parseArgs(process.argv.slice(2))
  installUrlHook()
  import('./course-lessons').then(({ seedCourseLessons }) => seedCourseLessons(root, { replace })).then(
    (r) => process.stdout.write(`Seeded ${r.units.length} units and ${r.lessons.length} lessons under ${root}. Commit content/ to publish.\n`),
    (e) => {
      process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`)
      process.exit(1)
    },
  )
}
