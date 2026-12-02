import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { contentFileKind, stripContentJson } from './src/content/stripExamples.ts'

/**
 * Keeps lesson model answers and drafts out of the browser bundle: rewrites each content JSON module
 * (before Vite's JSON plugin) without `exercise.example`, reduces lessons that are not published, or
 * whose unit is not, to a stub, and turns unreadable JSON into `null` (src/content/stripExamples.ts).
 */
export function stripExamples(opts: { readUnit?: (path: string) => string } = {}): Plugin {
  const readUnit = opts.readUnit ?? ((path: string) => readFileSync(path, 'utf8'))
  const unitPublished = (lessonFile: string) => {
    try {
      const unit: unknown = JSON.parse(readUnit(join(dirname(dirname(lessonFile)), 'unit.json')))
      return typeof unit === 'object' && unit !== null && (unit as { status?: unknown }).status === 'published'
    } catch {
      return false
    }
  }
  return {
    name: 'strip-examples',
    enforce: 'pre',
    transform(code, id) {
      const kind = contentFileKind(id)
      if (kind === null) return null
      const file = id.split('?')[0]
      return { code: stripContentJson(code, kind, { unitPublished: kind === 'lesson' && unitPublished(file) }), map: null }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [stripExamples(), react()],
})
