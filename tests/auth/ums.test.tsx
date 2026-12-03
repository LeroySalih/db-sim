// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AccountControl } from '../../src/auth/AccountControl'
import { GroupPicker } from '../../src/auth/GroupPicker'
import { UMS_ENDED } from '../../src/auth/messages'
import { DinoProvider } from '../../src/auth/react'
import { UmsAuth } from '../../src/auth/ums'

const NOW = Date.UTC(2026, 11, 3, 9, 0, 0)
const exp = Math.floor(NOW / 1000) + 900

function make(responses: Record<string, unknown | ((init?: RequestInit) => unknown)>) {
  const calls: { url: string; init?: RequestInit }[] = []
  const navigate = vi.fn()
  const timers: { fn: () => void; ms: number }[] = []
  const fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const r = responses[url]
    const body = typeof r === 'function' ? (r as (i?: RequestInit) => unknown)(init) : r
    if (body instanceof Response) return body
    if (body === undefined) throw new TypeError('fetch failed')
    return new Response(JSON.stringify(body), { status: 200 })
  }) as unknown as typeof globalThis.fetch
  const auth = new UmsAuth({
    fetch, now: () => NOW, navigate,
    location: () => ({ pathname: '/lessons', search: '?u=1' }),
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length },
    clearTimer: () => {},
  })
  return { auth, calls, navigate, timers }
}

const pupil = { status: 'signedIn', sub: 'person-1', grp: 'grp-1', exp, name: 'Sara Ahmed', caps: [{ r: 'pupil', school: 's', classes: ['10A'] }], groups: [] }

describe('UmsAuth (browser side)', () => {
  it('signed in: the user is the UMS person_id; pupil classes come from the pupil capacity; no tokens in the page', async () => {
    const { auth, timers } = make({ '/bff/session': pupil })
    await auth.init()
    const s = auth.getSnapshot()
    expect(s.status).toBe('signedIn')
    expect(s.user).toEqual({ sub: 'person-1', roles: ['pupil'], groupIds: ['10A'], isTeacher: false })
    expect(s.name).toBe('Sara Ahmed')
    expect(s.currentGroup).toBe('grp-1')
    // Asks the server again 90 s before the context token expires.
    expect(timers.at(-1)!.ms).toBe((900 - 90) * 1000)
  })

  it('a teacher capacity: isTeacher, and classes are loaded', async () => {
    const { auth } = make({
      '/bff/session': { ...pupil, caps: [{ r: 'teacher', school: 's', classes: ['10A'] }, { r: 'pupil', school: 's', classes: ['12B'] }] },
      '/bff/classes': { classes: [{ id: 'c1', name: '10A ICT', subject: 'ICT', yearGroup: '10' }] },
    })
    await auth.init()
    await vi.waitFor(() => expect(auth.getSnapshot().groupsStatus).toBe('ready'))
    const s = auth.getSnapshot()
    expect(s.user?.isTeacher).toBe(true)
    expect(s.user?.groupIds).toEqual(['12B']) // the pupil capacity's classes only
    expect(s.groups).toEqual([{ id: 'c1', name: '10A ICT', subject: 'ICT', yearGroup: '10', pupils: [] }])
  })

  it('several groups: choosingGroup, then POST /bff/group', async () => {
    const groups = [{ id: 'g1', name: 'Westfield', schools: ['Westfield'] }, { id: 'g2', name: 'Al Noor', schools: [] }]
    const { auth, calls } = make({ '/bff/session': { status: 'choosingGroup', groups }, '/bff/group': { ...pupil, grp: 'g2', groups } })
    await auth.init()
    expect(auth.getSnapshot()).toMatchObject({ status: 'choosingGroup', groupChoices: groups, user: null })
    await auth.chooseGroup('g2')
    expect(JSON.parse(String(calls.find((c) => c.url === '/bff/group')!.init!.body))).toEqual({ group_id: 'g2' })
    expect(auth.getSnapshot()).toMatchObject({ status: 'signedIn', currentGroup: 'g2' })
  })

  it('signed out with a reason', async () => {
    const { auth } = make({ '/bff/session': { status: 'signedOut', message: 'ended' } })
    await auth.init()
    expect(auth.getSnapshot()).toMatchObject({ status: 'signedOut', message: UMS_ENDED })
  })

  it('server unreachable: works signed out and tries again', async () => {
    const { auth, timers } = make({ '/bff/session': new Response('{}', { status: 503 }) })
    await auth.init()
    expect(auth.getSnapshot().status).toBe('unreachable')
    expect(timers.at(-1)!.ms).toBe(30_000)
  })

  it('sign in goes to /bff/login with a same-site return path', async () => {
    const { auth, navigate } = make({})
    await auth.signIn()
    expect(navigate).toHaveBeenCalledWith('/bff/login?returnTo=%2Flessons%3Fu%3D1')
    await auth.signIn('https://evil.test/')
    expect(navigate).toHaveBeenLastCalledWith('/bff/login?returnTo=%2Fapp')
  })

  it('sign out: POST /bff/logout; follows an https end-session redirect if the server gives one', async () => {
    const { auth, calls, navigate } = make({ '/bff/session': pupil, '/bff/logout': { status: 'signedOut', redirect: 'https://auth.test/logout?x=1' } })
    await auth.init()
    await auth.signOut()
    expect(calls.at(-1)).toMatchObject({ url: '/bff/logout', init: { method: 'POST' } })
    expect(auth.getSnapshot().status).toBe('signedOut')
    expect(navigate).toHaveBeenCalledWith('https://auth.test/logout?x=1')
  })
})

describe('the signed-in tooltip (UMS)', () => {
  it("lists a pupil's class names from UMS, never class ids", async () => {
    const { auth } = make({
      '/bff/session': { ...pupil, caps: [{ r: 'pupil', school: 's', classes: ['6b8327bd-e2fe-4182-b0d7-51041ae97553'] }] },
      '/bff/classes': { classes: [], pupilClasses: [{ id: '6b8327bd-e2fe-4182-b0d7-51041ae97553', name: '10A ICT' }] },
    })
    await auth.init()
    await vi.waitFor(() => expect(auth.getSnapshot().groupsStatus).toBe('ready'))
    render(<DinoProvider auth={auth}><AccountControl /></DinoProvider>)
    const title = screen.getByText('Signed in as Sara Ahmed').getAttribute('title')!
    expect(title).toContain('Classes: 10A ICT')
    expect(title).not.toMatch(/6b8327bd/)
  })
  it('before the names arrive (or if UMS fails), no classes line rather than ids', async () => {
    const { auth } = make({ '/bff/session': { ...pupil, caps: [{ r: 'pupil', school: 's', classes: ['6b8327bd'] }] }, '/bff/classes': new Response('{}', { status: 502 }) })
    await auth.init()
    await vi.waitFor(() => expect(auth.getSnapshot().groupsStatus).toBe('unavailable'))
    render(<DinoProvider auth={auth}><AccountControl /></DinoProvider>)
    expect(screen.getByText('Signed in as Sara Ahmed').getAttribute('title')).not.toMatch(/6b8327bd|Classes/)
  })
})

describe('group picker and account control (UMS)', () => {
  const groups = [{ id: 'g1', name: 'Westfield', schools: ['Westfield'] }, { id: 'g2', name: 'Al Noor', schools: ['Al Noor Girls'] }]
  it('lists the groups and picks one', async () => {
    const { auth } = make({ '/bff/session': { status: 'choosingGroup', groups }, '/bff/group': { ...pupil, grp: 'g2', groups } })
    const spy = vi.spyOn(auth, 'chooseGroup')
    await auth.init()
    render(<DinoProvider auth={auth}><GroupPicker /></DinoProvider>)
    expect(screen.getByRole('heading', { name: 'Which school or group?' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Al Noor · Al Noor Girls/ }))
    expect(spy).toHaveBeenCalledWith('g2')
  })
  it('signed in with several groups: "Switch group" in the title bar; "Sign in" wording when signed out', async () => {
    const { auth } = make({ '/bff/session': { ...pupil, grp: 'g1', groups } })
    await auth.init()
    render(<DinoProvider auth={auth}><AccountControl /></DinoProvider>)
    expect(screen.getByText('Signed in as Sara Ahmed')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Switch group' }))
    expect(screen.getByRole('button', { name: /Westfield \(current\)/ })).toHaveAttribute('aria-current', 'true')

    const out = make({ '/bff/session': { status: 'signedOut' } })
    await out.auth.init()
    render(<DinoProvider auth={out.auth}><AccountControl /></DinoProvider>)
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })
})
