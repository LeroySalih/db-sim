// A check worker that dies right after saying it is ready, the first time only (marker file in
// FLAKY_MARKER); later starts run the real worker. Tests the one retry in mcp/checker.ts.
import * as fs from 'node:fs'

const marker = process.env.FLAKY_MARKER ?? ''
if (marker && !fs.existsSync(marker)) {
  fs.writeFileSync(marker, 'x')
  process.send?.({ type: 'ready' })
  process.disconnect?.()
  process.exit(0)
} else {
  await import('../../../mcp/checkWorker')
}
