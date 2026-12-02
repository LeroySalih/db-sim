import { describe, expect, it } from 'vitest'
import { buildAuthorizeUrl, parseCallback, redirectUriFor } from '../../src/auth/authorize'
import { challengeFor, randomToken } from '../../src/auth/pkce'
import { CONFIG } from './fakeDino'

describe('PKCE', () => {
  it('matches the RFC 7636 Appendix B vector', async () => {
    expect(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
  })
  it('makes unguessable url-safe tokens of at least 32 bytes', () => {
    const a = randomToken()
    const b = randomToken()
    expect(a).not.toBe(b)
    expect(a).toMatch(/^[A-Za-z0-9_-]{43,}$/)
  })
})

describe('authorize URL', () => {
  it('has every PKCE field and the exact redirect uri', () => {
    const u = new URL(buildAuthorizeUrl(CONFIG, 'https://db-sim.mr-salih.org/auth/callback', 'st', 'ch'))
    expect(u.origin + u.pathname).toBe('https://dino.test/oauth/authorize')
    expect(Object.fromEntries(u.searchParams)).toEqual({
      response_type: 'code', client_id: 'db-sim', redirect_uri: 'https://db-sim.mr-salih.org/auth/callback',
      code_challenge: 'ch', code_challenge_method: 'S256', state: 'st', scope: 'profile groups',
    })
  })
  it('redirect uri is the page origin plus /auth/callback', () => {
    expect(redirectUriFor('http://localhost:5173')).toBe('http://localhost:5173/auth/callback')
  })
})

const codeOf = (f: () => unknown) => {
  try {
    f()
  } catch (e) {
    return (e as { code?: string }).code
  }
  return undefined
}

describe('callback parsing', () => {
  it('returns the code when the state matches', () => {
    expect(parseCallback('?code=abc&state=s1', 's1')).toEqual({ code: 'abc' })
  })
  it('refuses a missing or mismatched state', () => {
    expect(codeOf(() => parseCallback('?code=abc', 's1'))).toBe('state')
    expect(codeOf(() => parseCallback('?code=abc&state=other', 's1'))).toBe('state')
    expect(codeOf(() => parseCallback('?code=abc&state=s1', null))).toBe('state')
  })
  it('turns access_denied and invalid_request into plain English', () => {
    expect(() => parseCallback('?error=access_denied&state=s1', 's1')).toThrow(/can't sign in|cancelled|not allowed/i)
    expect(() => parseCallback('?error=invalid_request&error_description=x&state=s1', 's1')).toThrow(/couldn't start|try again/i)
    expect(() => parseCallback('?error=weird&state=s1', 's1')).toThrow(/try again/i)
  })
  it('refuses a missing code', () => {
    expect(() => parseCallback('?state=s1', 's1')).toThrow(/code|try again/i)
  })
})
