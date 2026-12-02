// Smoke test of `npm run mcp` as a client launches it: spawn `tsx mcp/server.ts --root <tmp>`, speak raw
// JSON-RPC (initialize, tools/list, create_unit, create_lesson, a validate_lesson that starts the check
// worker), then close stdin. stdout must hold JSON-RPC frames only, the server must exit by itself with
// code 0, and no check worker may be left running. (macOS and Linux: the process tree is read with ps.)
import { describe, expect, it } from 'vitest'
import * as os from 'node:os'
import * as path from 'node:path'
import * as fsp from 'node:fs/promises'
import { execFileSync, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Data = any

/** Every process below `pid`, with its command line. */
function descendants(pid: number): { pid: number; command: string }[] {
  const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,command='], { encoding: 'utf8' })
    .split('\n')
    .map(l => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l))
    .filter((m): m is RegExpExecArray => m !== null)
    .map(m => ({ pid: Number(m[1]), ppid: Number(m[2]), command: m[3] }))
  const out: { pid: number; command: string }[] = []
  const todo = [pid]
  while (todo.length) {
    const p = todo.pop()!
    for (const r of rows) if (r.ppid === p) { out.push({ pid: r.pid, command: r.command }); todo.push(r.pid) }
  }
  return out
}

const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }

describe('stdio smoke test', () => {
  it.skipIf(process.platform === 'win32')('answers JSON-RPC on stdout only and exits on stdin close with no worker left', async () => {
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'access-sim-smoke-'))
    const tsx = path.join(REPO, 'node_modules/.bin/tsx')
    const child = spawn(tsx, ['mcp/server.ts', '--root', tmp], { cwd: REPO, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, LESSON_ROOT: '' } })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (d: string) => { stdout += d })
    child.stderr.on('data', (d: string) => { stderr += d })
    const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(r => child.once('exit', (code, signal) => r({ code, signal })))
    const send = (msg: unknown) => child.stdin.write(JSON.stringify(msg) + '\n')
    const waitFor = async (id: number) => {
      const until = Date.now() + 30_000
      while (Date.now() < until) {
        const line = stdout.split('\n').find(l => l.trim() && (JSON.parse(l) as { id?: number }).id === id)
        if (line) return JSON.parse(line) as { id: number; result?: Data; error?: unknown }
        await new Promise(r => setTimeout(r, 25))
      }
      throw new Error(`no response ${id}; stdout=${stdout}; stderr=${stderr}`)
    }
    let workers: number[] = []
    try {
      send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1.0.0' } } })
      expect((await waitFor(1)).result.serverInfo.name).toBe('access-sim-lessons')
      send({ jsonrpc: '2.0', method: 'notifications/initialized' })
      send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
      const names = ((await waitFor(2)).result.tools as { name: string }[]).map(t => t.name)
      expect(names).toEqual(expect.arrayContaining(['create_unit', 'create_lesson', 'add_image', 'validate_lesson', 'publish_lesson']))
      send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_unit', arguments: { title: 'Smoke test' } } })
      expect((await waitFor(3)).result.structuredContent).toMatchObject({ unitId: 'smoke-test', status: 'draft' })
      send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'create_lesson', arguments: { unitId: 'smoke-test', title: 'First lesson', bodyHtml: '<p>Hello.</p>' } } })
      expect((await waitFor(4)).result.structuredContent).toMatchObject({ lessonId: 'first-lesson' })
      send({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'set_success_criteria', arguments: { lessonId: 'first-lesson', criteria: [{ text: 'tblLoans has LoanID as its primary key.', checks: [{ kind: 'primaryKey', table: 'tblLoans', fields: ['LoanID'] }] }] } } })
      expect((await waitFor(5)).result.isError).not.toBe(true)
      // Starts the check worker (a dry run).
      send({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'validate_lesson', arguments: { lessonId: 'first-lesson' } } })
      expect((await waitFor(6)).result.structuredContent.report).toBeDefined()
      workers = descendants(child.pid!).filter(p => /checkWorker/.test(p.command)).map(p => p.pid)
      expect(workers.length, `no check worker found below ${child.pid}`).toBeGreaterThan(0)
      await fsp.stat(path.join(tmp, 'content/units/smoke-test/lessons/first-lesson.json'))

      // Closing stdin ends the server by itself.
      child.stdin.end()
      const end = await Promise.race([exited, new Promise<null>(r => setTimeout(() => r(null), 15_000))])
      expect(end, `the server did not exit after stdin closed; stderr=${stderr}`).not.toBeNull()
      expect(end).toEqual({ code: 0, signal: null })
      const until = Date.now() + 5_000
      while (workers.some(alive) && Date.now() < until) await new Promise(r => setTimeout(r, 50))
      expect(workers.filter(alive), 'check worker left running').toEqual([])

      // Every byte on stdout is part of a JSON-RPC frame, one per line.
      expect(stdout.endsWith('\n')).toBe(true)
      const lines = stdout.split('\n').slice(0, -1)
      expect(lines).toHaveLength(6)
      for (const l of lines) expect(JSON.parse(l)).toMatchObject({ jsonrpc: '2.0' })
      expect(stderr).toMatch(/ready on stdio/)
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      for (const w of workers) if (alive(w)) process.kill(w, 'SIGKILL')
      await fsp.rm(tmp, { recursive: true, force: true })
    }
  }, 60_000)
})
