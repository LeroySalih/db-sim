// Connects the authoring server to stdin/stdout. Loaded by mcp/server.ts after its module hook is set up.
// When stdin ends, calls still running are finished and their replies flushed before the process exits,
// so `printf … | npm run mcp` gets every reply. A message larger than the read buffer stops the server
// with exit code 2 and one line on stderr (never silently).
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createAuthoringServer, handlesOf, MAX_REQUEST_CHARS, SERVER_NAME } from './tools/index'

/** Messages up to this size are read (and answered "too large" above MAX_REQUEST_CHARS); bigger ones stop the server. */
export const MAX_MESSAGE_BYTES = 16 * 1024 * 1024

const SMSG = {
  ready: (root: string) => `ready on stdio; content root: ${root}`,
  tooBig: `Message larger than the limit (${MAX_MESSAGE_BYTES / (1024 * 1024)} MB); stopping.`,
  badMessage: (why: string) => `Could not read a message: ${why}`,
}

const log = (line: string) => { process.stderr.write(`[${SERVER_NAME}] ${line}\n`) }
const tick = () => new Promise(r => setImmediate(r))

export async function startStdioServer(root: string): Promise<void> {
  const server = createAuthoringServer({ root })
  const handles = handlesOf(server)!
  const transport = new StdioServerTransport(process.stdin, process.stdout, { maxBufferSize: MAX_MESSAGE_BYTES })
  let stopping = false
  const stop = async (code: number) => {
    if (stopping) return
    stopping = true
    // Let messages already read start, then wait for every running call and flush its reply.
    for (let i = 0; i < 3; i++) await tick()
    while (handles.inFlight.size) { await Promise.allSettled([...handles.inFlight]); await tick() }
    await tick()
    await new Promise<void>(r => process.stdout.write('', () => r()))
    handles.checker.stop()
    process.exit(code)
  }
  process.stdin.on('end', () => { void stop(0) })
  process.on('SIGINT', () => { handles.checker.stop(); process.exit(0) })
  process.on('SIGTERM', () => { handles.checker.stop(); process.exit(0) })
  await server.connect(transport)
  server.server.onerror = (e: Error) => {
    if (/ReadBuffer exceeded/.test(e.message)) {
      log(SMSG.tooBig)
      handles.checker.stop()
      process.exit(2)
    }
    log(SMSG.badMessage(e.message.slice(0, 200)))
  }
  log(SMSG.ready(root))
  void MAX_REQUEST_CHARS
}

export const STDIO_MESSAGES = SMSG
