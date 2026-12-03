// Runs the sign-in server: `node --experimental-strip-types server/main.ts` (Node 22, no npm packages).
// nginx sends /bff/ here. With AUTH_PROVIDER other than "ums" it only answers /bff/healthz.
// Logs carry the method, path (never the query, which holds the sign-in code) and status, nothing else.
import { createServer, type IncomingMessage } from 'node:http'
import { createBff } from './bff.ts'
import { readConfig } from './config.ts'

const port = Number(process.env.PORT ?? 8090)
const read = readConfig(process.env)

if (read.on && 'error' in read) {
  console.error(`db-sim sign-in server: ${read.error}`)
  process.exit(1)
}
const bff = read.on && 'config' in read ? createBff({ config: read.config, fetch: (...a) => fetch(...a), now: () => Date.now() }) : null

async function toRequest(req: IncomingMessage): Promise<Request> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req as AsyncIterable<Buffer>) {
    size += c.length
    if (size > 16_384) throw new Error('body too large')
    chunks.push(c)
  }
  const headers = new Headers()
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
  const method = req.method ?? 'GET'
  return new Request(`http://bff${req.url ?? '/'}`, { method, headers, body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks) })
}

createServer(async (req, res) => {
  let out: Response
  try {
    const r = await toRequest(req)
    const path = new URL(r.url).pathname
    if (path === '/bff/healthz') out = new Response('ok\n')
    else out = bff ? await bff.handle(r) : new Response(JSON.stringify({ error: 'off' }), { status: 404, headers: { 'content-type': 'application/json' } })
  } catch {
    out = new Response(JSON.stringify({ error: 'bad_request' }), { status: 400, headers: { 'content-type': 'application/json' } })
  }
  const headers: Record<string, string | string[]> = {}
  out.headers.forEach((v, k) => {
    if (k === 'set-cookie') return
    headers[k] = v
  })
  const cookies = out.headers.getSetCookie()
  if (cookies.length) headers['set-cookie'] = cookies
  res.writeHead(out.status, headers)
  res.end(Buffer.from(await out.arrayBuffer()))
  if (out.status >= 500) console.error(`${req.method} ${(req.url ?? '').split('?')[0]} ${out.status}`)
}).listen(port, () => console.log(`db-sim sign-in server on :${port} (${bff ? 'UMS sign-in on' : 'off: AUTH_PROVIDER is not ums'})`))
