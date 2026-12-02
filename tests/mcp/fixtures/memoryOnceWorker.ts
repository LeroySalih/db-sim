// A check worker whose memory watchdog fires (SIGUSR2) as soon as the first job arrives, before any
// progress, the first time only (marker file in MEMORY_MARKER): the race of an idle watchdog kill with
// a new job. Later starts run the real worker. Tests the retry in mcp/checker.ts.
import * as fs from 'node:fs'

const marker = process.env.MEMORY_MARKER ?? ''
if (marker && !fs.existsSync(marker)) {
  fs.writeFileSync(marker, 'x')
  process.on('message', () => { process.kill(process.pid, 'SIGUSR2') })
  process.send?.({ type: 'ready' })
} else {
  await import('../../../mcp/checkWorker')
}
