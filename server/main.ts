// Runs the sign-in server: `node --experimental-strip-types server/main.ts` (Node 22, no npm packages).
// nginx sends /bff/ here. With AUTH_PROVIDER other than "ums" it only answers /bff/healthz.
// Logs carry the method, path (never the query, which holds the sign-in code) and status, nothing else.
// Signed-in pupils' work is kept in DB_SIM_DATA_DIR/db-sim.sqlite (server/store.ts).
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import { join } from 'node:path'
import { createBff } from './bff.ts'
import { readConfig } from './config.ts'
import { openWorkStore, type WorkStore } from './store.ts'

const port = Number(process.env.PORT ?? 8090)
const read = readConfig(process.env)

if (read.on && 'error' in read) {
  console.error(`db-sim sign-in server: ${read.error}`)
  process.exit(1)
}
// Signed-in pupils' work: one SQLite file in DB_SIM_DATA_DIR (a Docker volume on the server).
const dataDir = process.env.DB_SIM_DATA_DIR?.trim() || '/data'
let store: WorkStore | null = null
if (read.on && 'config' in read) {
  mkdirSync(dataDir, { recursive: true })
  store = openWorkStore(join(dataDir, 'db-sim.sqlite'))
}
const bff = read.on && 'config' in read ? createBff({ config: read.config, fetch: (...a) => fetch(...a), now: () => Date.now(), store }) : null

/** A copy of the work file each day in <data>/backups (the last 7 are kept), next to the live one. */
const BACKUPS_KEPT = 7
function backup() {
  if (!store) return
  try {
    const dir = join(dataDir, 'backups')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, `db-sim-${new Date().toISOString().slice(0, 10)}.sqlite`)
    rmSync(file, { force: true })
    store.backupTo(file)
    const old = readdirSync(dir).filter((f) => /^db-sim-\d{4}-\d{2}-\d{2}\.sqlite$/.test(f)).sort().slice(0, -BACKUPS_KEPT)
    for (const f of old) rmSync(join(dir, f), { force: true })
  } catch {
    console.error('db-sim sign-in server: backup failed')
  }
}
if (store) {
  setTimeout(backup, 60_000).unref()
  setInterval(backup, 24 * 60 * 60_000).unref()
}

/** Saved work (one task as JSON is at most 2 MB; meta at most 4 MB) may be large; everything else is small. */
const bodyLimit = (url: string | undefined) => ((url ?? '').startsWith('/bff/work') ? 5 * 1024 * 1024 : 16_384)

async function toRequest(req: IncomingMessage): Promise<Request> {
  const chunks: Buffer[] = []
  let size = 0
  const limit = bodyLimit(req.url)
  for await (const c of req as AsyncIterable<Buffer>) {
    size += c.length
    if (size > limit) throw new Error('body too large')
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
