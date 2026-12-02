// Build-time step for content files (used by the `stripExamples` Vite plugin in vite.config.ts): what
// the browser bundle may contain. A lesson's stored model answer (`exercise.example`) is never bundled,
// a lesson that is not published (or whose unit is not) is reduced to a stub, and a file that is not
// valid JSON becomes `null` so the loader can report it instead of the build failing. Pure: the
// plugin reads the unit file and passes in whether the unit is published.

export type ContentFileKind = 'unit' | 'lesson' | 'other'

const norm = (id: string) => id.split('?')[0].replaceAll('\\', '/')

/** What a module id under `content/units/` is; null for anything outside it or not JSON. */
export function contentFileKind(id: string): ContentFileKind | null {
  const p = norm(id)
  if (!/\/content\/units\/.+\.json$/.test(p)) return null
  if (/\/content\/units\/[^/]+\/unit\.json$/.test(p)) return 'unit'
  if (/\/content\/units\/[^/]+\/lessons\/[^/]+\.json$/.test(p)) return 'lesson'
  return 'other'
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/** The JSON text to bundle for a content file of this kind. */
export function stripContentJson(code: string, kind: ContentFileKind, opts: { unitPublished: boolean }): string {
  if (kind === 'other') return 'null'
  let x: unknown
  try {
    x = JSON.parse(code)
  } catch {
    return 'null'
  }
  if (kind === 'unit' || !isObj(x)) return JSON.stringify(x)
  if (x.status !== 'published' || !opts.unitPublished) {
    const stub: Record<string, unknown> = {}
    if (typeof x.id === 'string') stub.id = x.id
    if (typeof x.unitId === 'string') stub.unitId = x.unitId
    stub.status = 'draft'
    return JSON.stringify(stub)
  }
  if (!isObj(x.exercise) || !('example' in x.exercise)) return JSON.stringify(x)
  const { example: _example, ...exercise } = x.exercise
  return JSON.stringify({ ...x, exercise })
}
