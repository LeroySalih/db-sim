// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AccountControl } from '../../src/auth/AccountControl'
import { GroupPicker } from '../../src/auth/GroupPicker'
import { ENDED } from '../../src/auth/messages'
import { SignInProvider } from '../../src/auth/react'
import { SchoolNotices } from '../../src/auth/SchoolNotices'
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
  it('signed in: the user is the UMS person_id; pupil classes are the covered ones from the server; no tokens in the page', async () => {
    const { auth, timers } = make({ '/bff/session': pupil, '/bff/classes': { classes: [], pupilClasses: [{ id: '10A', name: '10A' }], notCovered: false } })
    await auth.init()
    const s = auth.getSnapshot()
    expect(s.status).toBe('signedIn')
    expect(s.user).toMatchObject({ sub: 'person-1', roles: ['pupil'], isTeacher: false })
    await vi.waitFor(() => expect(auth.getSnapshot().user?.groupIds).toEqual(['10A']))
    expect(s.name).toBe('Sara Ahmed')
    expect(s.currentGroup).toBe('grp-1')
    // Asks the server again 90 s before the context token expires.
    expect(timers.at(-1)!.ms).toBe((900 - 90) * 1000)
  })

  it('a teacher capacity: isTeacher, and classes are loaded', async () => {
    const { auth } = make({
      '/bff/session': { ...pupil, caps: [{ r: 'teacher', school: 's', classes: ['10A'] }, { r: 'pupil', school: 's', classes: ['12B'] }] },
      '/bff/classes': { classes: [{ id: 'c1', name: '10A ICT', subject: 'ICT', yearGroup: '10' }], pupilClasses: [{ id: '12B', name: '12B' }] },
    })
    await auth.init()
    await vi.waitFor(() => expect(auth.getSnapshot().groupsStatus).toBe('ready'))
    const s = auth.getSnapshot()
    expect(s.user?.isTeacher).toBe(true)
    expect(s.user?.groupIds).toEqual(['12B']) // the pupil classes only, never the taught ones
    expect(s.groups).toEqual([{ id: 'c1', name: '10A ICT', subject: 'ICT', yearGroup: '10' }])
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
    expect(auth.getSnapshot()).toMatchObject({ status: 'signedOut', message: ENDED })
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
    render(<SignInProvider auth={auth}><AccountControl /></SignInProvider>)
    const title = screen.getByText('Signed in as Sara Ahmed').getAttribute('title')!
    expect(title).toContain('Classes: 10A ICT')
    expect(title).not.toMatch(/6b8327bd/)
  })
  it('before the names arrive (or if UMS fails), no classes line rather than ids', async () => {
    const { auth } = make({ '/bff/session': { ...pupil, caps: [{ r: 'pupil', school: 's', classes: ['6b8327bd'] }] }, '/bff/classes': new Response('{}', { status: 502 }) })
    await auth.init()
    await vi.waitFor(() => expect(auth.getSnapshot().groupsStatus).toBe('unavailable'))
    render(<SignInProvider auth={auth}><AccountControl /></SignInProvider>)
    expect(screen.getByText('Signed in as Sara Ahmed').getAttribute('title')).not.toMatch(/6b8327bd|Classes/)
  })
})

describe('group picker and account control (UMS)', () => {
  const groups = [{ id: 'g1', name: 'Westfield', schools: ['Westfield'] }, { id: 'g2', name: 'Al Noor', schools: ['Al Noor Girls'] }]
  it('lists the groups and picks one', async () => {
    const { auth } = make({ '/bff/session': { status: 'choosingGroup', groups }, '/bff/group': { ...pupil, grp: 'g2', groups } })
    const spy = vi.spyOn(auth, 'chooseGroup')
    await auth.init()
    render(<SignInProvider auth={auth}><GroupPicker /></SignInProvider>)
    expect(screen.getByRole('heading', { name: 'Which school or group?' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Al Noor · Al Noor Girls/ }))
    expect(spy).toHaveBeenCalledWith('g2')
  })
  it('signed in with several groups: "Switch group" in the title bar; "Sign in" wording when signed out', async () => {
    const { auth } = make({ '/bff/session': { ...pupil, grp: 'g1', groups } })
    await auth.init()
    render(<SignInProvider auth={auth}><AccountControl /></SignInProvider>)
    expect(screen.getByText('Signed in as Sara Ahmed')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Switch group' }))
    expect(screen.getByRole('button', { name: /Westfield \(current\)/ })).toHaveAttribute('aria-current', 'true')

    const out = make({ '/bff/session': { status: 'signedOut' } })
    await out.auth.init()
    render(<SignInProvider auth={out.auth}><AccountControl /></SignInProvider>)
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })
})

describe('the school: refusals, data agreement, notices, covered classes, pupil card', () => {
  it.each([
    ['app_not_enabled', "Your school hasn't switched on Database Practice yet. Ask your school admin."],
    ['signup_required', "Your account isn't finished. Ask your teacher."],
    ['no_school', "Your account isn't in a school that uses mr-salih.org apps."],
    ['school_data_expired', "Your school's account has closed."],
    ['school_agreement_required', "Your school hasn't finished setting up yet. Ask your teacher."],
    ['account_not_active', 'Your account is switched off. Ask your school.'],
    ['app_access_pending', "Database Practice hasn't let your account in yet."],
    ['app_access_revoked', 'Database Practice no longer lets your account in.'],
  ])('%s is shown in its own words, with no sign-up link', async (code, text) => {
    const { auth } = make({ '/bff/session': { status: 'signedOut', message: code } })
    await auth.init()
    const { container } = render(<SignInProvider auth={auth}><AccountControl /></SignInProvider>)
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(container.innerHTML).not.toMatch(/sign.?up|\/join|create account/i)
  })

  it('signed out: "Sign in" and "Sign in with pupil card"; the card asks the server for the PIN form', async () => {
    const { auth, navigate } = make({ '/bff/session': { status: 'signedOut' } })
    await auth.init()
    render(<SignInProvider auth={auth}><AccountControl /></SignInProvider>)
    expect(screen.getByText('Nothing is saved on this computer. Download your work before you close the page.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with pupil card' }))
    expect(navigate).toHaveBeenCalledWith('/bff/login?returnTo=%2Fprogress&card=1')
  })

  it.each([
    ['read_only', "Your school's agreement with mr-salih.org has ended. You can look at and download work, but not change it."],
    ['none', 'Your school needs to sign its data agreement in UMS first.'],
  ])('data %s: a banner on the page', async (data, text) => {
    const { auth } = make({ '/bff/session': { ...pupil, data }, '/bff/classes': { classes: [], pupilClasses: [] } })
    await auth.init()
    render(<SignInProvider auth={auth}><SchoolNotices /></SignInProvider>)
    expect(screen.getByRole('status')).toHaveTextContent(text)
  })

  it('active or pilot: no banner', async () => {
    for (const data of ['active', 'pilot', undefined]) {
      const { auth } = make({ '/bff/session': { ...pupil, data }, '/bff/classes': { classes: [], pupilClasses: [] } })
      await auth.init()
      const { container, unmount } = render(<SignInProvider auth={auth}><SchoolNotices /></SignInProvider>)
      expect(container.querySelector('.school-banner')).toBeNull()
      unmount()
    }
  })

  it('a pupil whose classes are all left out sees "ask your teacher"', async () => {
    const { auth } = make({ '/bff/session': pupil, '/bff/classes': { classes: [], pupilClasses: [], notCovered: true } })
    await auth.init()
    await vi.waitFor(() => expect(auth.getSnapshot().notCovered).toBe(true))
    render(<SignInProvider auth={auth}><SchoolNotices /></SignInProvider>)
    expect(screen.getByRole('status')).toHaveTextContent("Your school hasn't added your class to Database Practice. Ask your teacher.")
  })

  it('notices are shown once in a dialog; closing it marks them seen', async () => {
    const notices = [{ id: 'n-1', text: 'Your teacher (Tom Q.) reset your password on 2026-12-05.' }]
    const { auth, calls } = make({ '/bff/session': { ...pupil, notices }, '/bff/classes': { classes: [], pupilClasses: [] }, '/bff/notices/seen': { marked: true } })
    await auth.init()
    render(<SignInProvider auth={auth}><SchoolNotices /></SignInProvider>)
    expect(screen.getByRole('dialog')).toHaveTextContent('Your teacher (Tom Q.) reset your password')
    fireEvent.click(screen.getByRole('button', { name: 'OK' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    const seen = calls.find((c) => c.url === '/bff/notices/seen')!
    expect(JSON.parse(String(seen.init!.body))).toEqual({ ids: ['n-1'] })
  })
})
