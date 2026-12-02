// Node module hook shared by the server and the check worker. src/engine/sql.ts imports
// `sql.js/dist/sql-wasm.wasm?url`, a Vite asset URL used only in the browser (in Node, sql.js finds its
// wasm itself), so that one import is resolved to an empty-string module. Needs Node 22.15+ (registerHooks).
import * as nodeModule from 'node:module'

export const MIN_NODE = '22.15'

/** False when this Node has no module.registerHooks (older than 22.15). */
export function canRegisterHooks(): boolean {
  return typeof (nodeModule as { registerHooks?: unknown }).registerHooks === 'function'
}

export function nodeTooOld(): string {
  return `This server needs Node ${MIN_NODE} or newer (you have ${process.versions.node}).`
}

export function installUrlHook(): void {
  nodeModule.registerHooks({
    resolve(specifier, context, next) {
      if (specifier.endsWith('sql-wasm.wasm?url')) return { url: 'data:text/javascript,export default ""', shortCircuit: true }
      return next(specifier, context)
    },
  })
}
