// Connects the authoring server to stdin/stdout. Loaded by mcp/server.ts after its module hook is set up.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createAuthoringServer, SERVER_NAME } from './tools/index'

export async function startStdioServer(root: string): Promise<void> {
  const server = createAuthoringServer({ root })
  const transport = new StdioServerTransport()
  const stop = async () => {
    await server.close().catch(() => {})
    process.exit(0)
  }
  process.stdin.on('end', () => { void stop() })
  process.on('SIGINT', () => { void stop() })
  process.on('SIGTERM', () => { void stop() })
  await server.connect(transport)
  process.stderr.write(`[${SERVER_NAME}] ready on stdio; content root: ${root}\n`)
}
