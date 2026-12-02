// Entry point of the local authoring MCP server: `npm run mcp` (tsx mcp/server.ts [--root <dir>]).
// It speaks MCP over stdio only (no network listener). stdout carries protocol frames and nothing else:
// console output is sent to stderr before anything else loads.
//
// The content root is the repository root (this file's parent folder), or `--root <dir>`, or the
// LESSON_ROOT environment variable (tests and e2e use a temporary folder).
import { registerHooks } from 'node:module'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'

// Keep stdout for protocol frames: anything a library logs goes to stderr instead.
console.log = console.error
console.info = console.error
console.debug = console.error

// src/engine/sql.ts imports `sql.js/dist/sql-wasm.wasm?url` (a Vite asset URL used only in the browser;
// in Node sql.js finds its wasm itself). Resolve such `?url` imports to an empty string module.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('?url')) return { url: 'data:text/javascript,export default ""', shortCircuit: true }
    return next(specifier, context)
  },
})

function contentRoot(argv: string[]): string {
  const i = argv.findIndex(a => a === '--root' || a.startsWith('--root='))
  if (i >= 0) {
    const value = argv[i].startsWith('--root=') ? argv[i].slice('--root='.length) : argv[i + 1]
    if (!value) {
      process.stderr.write('Usage: tsx mcp/server.ts [--root <folder>]\n')
      process.exit(2)
    }
    return path.resolve(value)
  }
  if (process.env.LESSON_ROOT) return path.resolve(process.env.LESSON_ROOT)
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
}

const root = contentRoot(process.argv.slice(2))
// Loaded after the hook above is in place (static imports would be resolved before it).
const { startStdioServer } = await import('./stdio')
await startStdioServer(root)
