// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AccountControl } from '../../src/auth/AccountControl'
import { OFF, type AuthSnapshot, type DinoAuth } from '../../src/auth/client'
import { DinoProvider, useGroups } from '../../src/auth/react'

function fake(snap: AuthSnapshot) {
  const signIn = vi.fn()
  const signOut = vi.fn()
  const auth = { init: async () => {}, dispose: () => {}, getSnapshot: () => snap, subscribe: () => () => {}, signIn, signOut } as unknown as DinoAuth
  return { auth, signIn, signOut }
}
const user = (roles: string[], groupIds: string[] = []) => ({ sub: 'u', roles, groupIds, isTeacher: roles.includes('teacher') || roles.includes('admin') })

describe('AccountControl', () => {
  it('renders nothing when the feature is off', () => {
    const { container } = render(
      <DinoProvider auth={null}>
        <AccountControl />
      </DinoProvider>,
    )
    expect(container).toBeEmptyDOMElement()
  })
  it('with no DINO settings in the build the provider makes no network call', () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    render(
      <DinoProvider>
        <AccountControl />
      </DinoProvider>,
    )
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
  it('signed out: a Sign in button', () => {
    const f = fake({ ...OFF, status: 'signedOut' })
    render(<DinoProvider auth={f.auth}><AccountControl /></DinoProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with DINO' }))
    expect(f.signIn).toHaveBeenCalled()
  })
  it('shows a failed-sign-in notice', () => {
    render(<DinoProvider auth={fake({ ...OFF, status: 'signedOut', message: 'Please try again.' }).auth}><AccountControl /></DinoProvider>)
    expect(screen.getByRole('status')).toHaveTextContent('Please try again.')
  })
  it('a pupil sees their class and can sign out; no classes button', () => {
    const f = fake({ ...OFF, status: 'signedIn', user: user(['pupil'], ['10A']) })
    render(<DinoProvider auth={f.auth}><AccountControl /></DinoProvider>)
    expect(screen.getByText('Signed in · 10A')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'My classes' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(f.signOut).toHaveBeenCalled()
  })
  it('a teacher gets a classes panel with pupil counts', () => {
    const groups = [{ id: '10A', name: '10A', subject: 'ICT', yearGroup: '10', pupils: ['a', 'b'] }, { id: '11B', name: '11B', subject: null, yearGroup: null, pupils: ['c'] }]
    render(<DinoProvider auth={fake({ ...OFF, status: 'signedIn', user: user(['teacher']), groups, groupsStatus: 'ready' }).auth}><AccountControl /></DinoProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'My classes' }))
    const panel = screen.getByRole('region', { name: 'Your classes' })
    expect(panel).toHaveTextContent('10A · ICT · Year 10 — 2 pupils')
    expect(panel).toHaveTextContent('11B — 1 pupil')
  })
  it('useGroups exposes groups, ids and isTeacher', () => {
    let seen: ReturnType<typeof useGroups> | null = null
    function Probe() {
      seen = useGroups()
      return null
    }
    render(<DinoProvider auth={fake({ ...OFF, status: 'signedIn', user: user(['teacher'], ['x']), groupsStatus: 'ready' }).auth}><Probe /></DinoProvider>)
    expect(seen).toMatchObject({ isTeacher: true, groupIds: ['x'], status: 'ready', groups: [] })
  })
})
