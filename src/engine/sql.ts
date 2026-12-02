import initSqlJs, { type SqlJsStatic } from 'sql.js'
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'

let sqlPromise: Promise<SqlJsStatic> | undefined

/**
 * Loads sql.js once and returns the same instance on every call.
 * In Node (Vitest) sql.js finds `node_modules/sql.js/dist/sql-wasm.wasm`
 * next to its own script; in the browser the wasm comes from the URL
 * Vite gives the imported asset. Node is detected by `process.versions.node`, not by a
 * missing `window`, so jsdom component tests also load the wasm from disk.
 */
const inNode = typeof (globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node === 'string'

export function loadSql(): Promise<SqlJsStatic> {
  sqlPromise ??=
    inNode
      ? initSqlJs()
      : initSqlJs({ locateFile: () => wasmUrl })
  return sqlPromise
}
