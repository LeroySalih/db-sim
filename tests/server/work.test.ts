// Signed-in work on the server (server/store.ts through server/bff.ts): saving, loading, the school's
// data agreement (read_only), classes the school leaves out, exports by capacity, and deletion.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runAdmin } from '../../server/admin'
import { createBff } from '../../server/bff'
import { openWorkStore, type WorkStore } from '../../server/store'
import { CONFIG, makeFakeIdp, SITE, type FakeIdp } from './fakeIdp'

let now = Date.UTC(2026, 11, 9, 9, 0, 0)
let idp: FakeIdp
let store: WorkStore
let bff: ReturnType<typeof createBff>
let cookie = ''

beforeEach(async () => {
  now = Date.UTC(2026, 11, 9, 9, 0, 0)
  idp = await makeFakeIdp(() => now)
  store = openWorkStore(':memory:')
  bff = createBff({ config: CONFIG, fetch: idp.fetch, now: () => now, store })
  cookie = ''
})
afterEach(() => store.close())

async function req(path: string, init: RequestInit & { origin?: string | null } = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  if (cookie) headers.set('cookie', cookie)
  const method = init.method ?? 'GET'
  if (method !== 'GET' && init.origin !== null) headers.set('origin', init.origin ?? SITE)
  const res = await bff.handle(new Request(`${SITE}${path}`, { ...init, method, headers }))
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(';')
    cookie = /Max-Age=0/.test(c) ? '' : pair
  }
  return res
}
async function signIn() {
  cookie = ''
  const start = await req('/bff/login?returnTo=/app')
  const at = new URL(start.headers.get('location')!)
  idp.state.nonce = at.searchParams.get('nonce')
  idp.state.codeChallenge = at.searchParams.get('code_challenge')
  idp.state.keycloakSessionEnded = false
  await req(`/bff/callback?${new URLSearchParams({ code: 'good-code', state: at.searchParams.get('state')! })}`)
}
const task = (id: string, n = 1) => ({ taskId: id, workspace: { n }, hintsShown: 0, passed: n > 1, lastModified: '2026-12-09T09:00:00Z' })
const put = (path: string, body: unknown, o: { origin?: string | null } = {}) => req(path, { method: 'PUT', body: JSON.stringify(body), ...o })
const pupil = (id: string, classes: string[]) => ({ personId: id, groupId: 'grp-1', groupName: 'Westfield', caps: [{ r: 'pupil', school: 'sch-1', classes }], given: 'Sara', family: 'Example' })

describe('signed-in work is saved on the server', () => {
  it('saves and loads tasks and the meta record, keyed on the person id only', async () => {
    await signIn()
    expect(await (await req('/bff/work')).json()).toEqual({ work: null })
    expect((await put('/bff/work/tasks/t1', task('t1'))).status).toBe(200)
    expect((await put('/bff/work/meta', { currentTaskId: 't1', events: [] })).status).toBe(200)
    expect(await (await req('/bff/work')).json()).toEqual({ work: { tasks: { t1: task('t1') }, meta: { currentTaskId: 't1', events: [] } } })
    expect((await req('/bff/work/tasks/t1', { method: 'DELETE' })).status).toBe(200)
    expect(((await (await req('/bff/work')).json()) as { work: { tasks: object } }).work.tasks).toEqual({})
    await put('/bff/work/tasks/t2', task('t2'))
    expect((await req('/bff/work', { method: 'DELETE' })).status).toBe(200)
    expect(await (await req('/bff/work')).json()).toEqual({ work: null })
  })

  it('each person sees only their own work', async () => {
    await signIn()
    await put('/bff/work/tasks/t1', task('t1', 2))
    idp.state.persons = [pupil('person-2', ['cls-9B'])]
    await signIn()
    expect(await (await req('/bff/work')).json()).toEqual({ work: null })
  })

  it('signed out, another site, a bad task id or a mismatched body: refused', async () => {
    expect((await req('/bff/work')).status).toBe(401)
    await signIn()
    expect((await put('/bff/work/tasks/t1', task('t1'), { origin: 'https://evil.test' })).status).toBe(403)
    expect((await put('/bff/work/tasks/__proto__', task('__proto__'))).status).toBe(400)
    expect((await put('/bff/work/tasks/t1', task('t2'))).status).toBe(400)
    expect((await req('/bff/work/meta', { method: 'PUT', body: 'not json' })).status).toBe(400)
  })

  it('the store holds no names: only ids', async () => {
    await signIn()
    await (await req('/bff/classes')).json()
    await put('/bff/work/tasks/t1', task('t1'))
    const people = store.workOfSchool('grp-1', 'sch-1')
    expect(JSON.stringify(people)).not.toMatch(/Sara|Ahmed|Westfield|10A ICT/)
  })
})

describe("the school's data agreement and class choice", () => {
  it('read_only: every write is refused with school_read_only; reading and exporting still work', async () => {
    await signIn()
    await put('/bff/work/tasks/t1', task('t1'))
    idp.state.contextClaims = { data: 'read_only' }
    await signIn()
    expect(await (await put('/bff/work/tasks/t1', task('t1', 3))).json()).toEqual({ error: 'school_read_only' })
    expect((await put('/bff/work/tasks/t1', task('t1', 3))).status).toBe(403)
    expect((await put('/bff/work/meta', { currentTaskId: null, events: [] })).status).toBe(403)
    expect((await req('/bff/work', { method: 'DELETE' })).status).toBe(403)
    expect((await (await req('/bff/work')).json() as { work: { tasks: Record<string, { passed: boolean }> } }).work.tasks.t1.passed).toBe(false)
    expect((await req('/bff/export')).status).toBe(200)
  })

  it.each(['active', 'pilot', 'none'])('data %s: writes allowed', async (d) => {
    idp.state.contextClaims = { data: d }
    await signIn()
    expect((await put('/bff/work/tasks/t1', task('t1'))).status).toBe(200)
  })

  it('a pupil whose classes are all left out: writes refused with class_not_covered', async () => {
    idp.state.licensed = { 'cls-9B': false }
    await signIn()
    expect(await (await put('/bff/work/tasks/t1', task('t1'))).json()).toEqual({ error: 'class_not_covered' })
  })

  it('work is filed under the covered pupil classes only', async () => {
    idp.state.persons = [pupil('person-1', ['cls-9B', 'cls-8C'])]
    idp.state.licensed = { 'cls-9B': true }
    await signIn()
    await put('/bff/work/tasks/t1', task('t1'))
    expect(store.workOfSchool('grp-1', 'sch-1').map((p) => p.classIds)).toEqual([['cls-9B']])
  })
})

describe('exports (each audited, ids and counts only)', () => {
  async function seed() {
    idp.state.persons = [pupil('pupil-a', ['cls-9B'])]
    await signIn()
    await put('/bff/work/tasks/t1', task('t1'))
    idp.state.persons = [pupil('pupil-b', ['cls-9B'])]
    await signIn()
    await put('/bff/work/tasks/t1', task('t1', 2))
    idp.state.persons = [{ ...pupil('pupil-c', ['cls-7A']), caps: [{ r: 'pupil', school: 'sch-2', classes: ['cls-7A'] }] }]
    await signIn()
    await put('/bff/work/tasks/t1', task('t1'))
  }
  const people = async (r: Response) => ((await r.json()) as { people: { personId: string }[] }).people.map((p) => p.personId).sort()

  it('a pupil gets only their own work', async () => {
    await seed()
    const r = await req('/bff/export')
    expect(r.headers.get('content-disposition')).toMatch(/attachment/)
    expect(await people(r)).toEqual(['pupil-c'])
  })

  it("a teacher gets their own class only, never another class's", async () => {
    await seed()
    idp.state.persons = [{ personId: 'teacher-1', groupId: 'grp-1', groupName: 'W', caps: [{ r: 'teacher', school: 'sch-1', classes: ['cls-10A'] }], given: 'T', family: 'Q' }]
    await signIn()
    // cls-10A is the fake's teacher class; the pupils above are in cls-9B, so it is empty.
    expect(await people(await req('/bff/export?class=cls-10A'))).toEqual([])
    expect((await req('/bff/export?class=cls-9B')).status).toBe(403)
    expect((await req('/bff/export?school=sch-1')).status).toBe(403)
    idp.state.licensed = { 'cls-10A': false }
    await signIn()
    expect(await (await req('/bff/export?class=cls-10A')).json()).toEqual({ error: 'class_not_covered' })
  })

  it('a teacher of the class sees its pupils', async () => {
    await seed()
    idp.state.persons = [{ personId: 'teacher-2', groupId: 'grp-1', groupName: 'W', caps: [{ r: 'teacher', school: 'sch-1', classes: ['cls-9B'] }], given: 'T', family: 'Q' }]
    await signIn()
    // The fake UMS lists cls-10A as the taught class; mark cls-9B covered by listing it too.
    const realFetch = idp.fetch
    idp.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/v1/me/classes')) return new Response(JSON.stringify({ classes: [{ id: 'cls-9B', name: '9B', role: 'teacher', licensed: null }] }), { status: 200 })
      return realFetch(input, init)
    }) as typeof fetch
    bff = createBff({ config: CONFIG, fetch: idp.fetch, now: () => now, store })
    await signIn()
    expect(await people(await req('/bff/export?class=cls-9B'))).toEqual(['pupil-a', 'pupil-b'])
  })

  it('a school admin gets their whole school, not another school', async () => {
    await seed()
    idp.state.persons = [{ personId: 'admin-1', groupId: 'grp-1', groupName: 'W', caps: [{ r: 'school_admin', school: 'sch-1' }], given: 'A', family: 'D' }]
    await signIn()
    expect(await people(await req('/bff/export?school=sch-1'))).toEqual(['pupil-a', 'pupil-b'])
    expect((await req('/bff/export?school=sch-2')).status).toBe(403)
    expect(store.auditRows().map((r) => [r.capacity, r.target, r.count])).toContainEqual(['school_admin:school:sch-1', 'school:sch-1', 2])
  })
})

describe('admin commands delete everything for a person or a group, printing counts', () => {
  it('delete-person and delete-group', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dbsim-'))
    try {
      const s = openWorkStore(join(dir, 'db-sim.sqlite'))
      const scope = (p: string, g: string) => ({ personId: p, groupId: g, schoolId: 'sch-1', classIds: [] })
      s.saveTask(scope('p1', 'g1'), 't1', JSON.stringify(task('t1')))
      s.saveTask(scope('p1', 'g1'), 't2', JSON.stringify(task('t2')))
      s.saveMeta(scope('p1', 'g1'), JSON.stringify({ events: [] }))
      s.saveTask(scope('p2', 'g1'), 't1', JSON.stringify(task('t1')))
      s.saveTask(scope('p3', 'g2'), 't1', JSON.stringify(task('t1')))
      s.close()
      const lines: string[] = []
      expect(runAdmin(['delete-person', 'p1'], dir, (l) => lines.push(l))).toBe(0)
      expect(lines.pop()).toBe('deleted: people 1, saved tasks 2, progress records 1')
      expect(runAdmin(['delete-group', 'g1'], dir, (l) => lines.push(l))).toBe(0)
      expect(lines.pop()).toBe('deleted: people 1, saved tasks 1, progress records 0')
      expect(runAdmin(['counts'], dir, (l) => lines.push(l))).toBe(0)
      expect(lines.pop()).toBe('people 1, saved tasks 1')
      expect(runAdmin(['delete-person', "x'; drop"], dir, (l) => lines.push(l))).toBe(2)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
