import initSqlJs, { type SqlJsStatic } from 'sql.js'
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'

let sqlPromise: Promise<SqlJsStatic> | undefined

/**
 * Loads sql.js once and returns the same instance on every call.
 * In Node (Vitest) sql.js finds `node_modules/sql.js/dist/sql-wasm.wasm`
 * next to its own script; in the browser the wasm comes from the URL
 * Vite gives the imported asset.
 */
export function loadSql(): Promise<SqlJsStatic> {
  sqlPromise ??=
    typeof window === 'undefined'
      ? initSqlJs()
      : initSqlJs({ locateFile: () => wasmUrl })
  return sqlPromise
}
