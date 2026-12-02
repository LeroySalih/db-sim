import { beforeAll, describe, expect, it } from 'vitest'
import { verifyAccessToken } from '../../src/auth/jwt'
import { CONFIG, b64u, makeKeys, signJwt, type Keys } from './fakeDino'

const NOW = Date.UTC(2026, 11, 2, 10, 0, 0)
let keys: Keys
let other: Keys
beforeAll(async () => {
  keys = await makeKeys('k1')
  other = await makeKeys('k1')
})
const check = (t: string, jwks = [keys.jwk]) => verifyAccessToken(t, { config: CONFIG, jwks, now: NOW })

describe('verifyAccessToken', () => {
  it('accepts a good token and returns the claims we use', async () => {
    const v = await check(await signJwt(keys, NOW, { claims: { roles: ['teacher', 'pupil'], groups: [{ id: '10A' }, { id: '10B' }] } }))
    expect(v).toMatchObject({ sub: 'user-1', roles: ['teacher', 'pupil'], groupIds: ['10A', '10B'], sid: 'sid-1', scope: 'profile groups' })
    expect(v.exp).toBe(Math.floor(NOW / 1000) + 900)
  })
  it('groups default to none', async () => {
    expect((await check(await signJwt(keys, NOW, { omit: ['groups'] }))).groupIds).toEqual([])
  })
  it('refuses alg none and HS256, and a wrong typ', async () => {
    await expect(check(await signJwt(keys, NOW, { header: { alg: 'none' }, rawSignature: '' }))).rejects.toThrow()
    await expect(check(await signJwt(keys, NOW, { header: { alg: 'HS256' } }))).rejects.toThrow()
    await expect(check(await signJwt(keys, NOW, { header: { typ: 'JWT' } }))).rejects.toThrow()
  })
  it('refuses a wrong signature, an unknown kid, and garbage', async () => {
    await expect(check(await signJwt(keys, NOW, { key: other.privateKey }))).rejects.toThrow()
    await expect(check(await signJwt(keys, NOW, { header: { kid: 'nope' } }))).rejects.toThrow()
    await expect(check('a.b')).rejects.toThrow()
    await expect(check(`${b64u('{')}.${b64u('{}')}.x`)).rejects.toThrow()
  })
  it('refuses wrong aud, wrong iss, wrong client_id', async () => {
    await expect(check(await signJwt(keys, NOW, { claims: { aud: 'kerf-sabre' } }))).rejects.toThrow(/audience/i)
    await expect(check(await signJwt(keys, NOW, { claims: { iss: 'https://evil.test' } }))).rejects.toThrow(/issuer/i)
    await expect(check(await signJwt(keys, NOW, { claims: { client_id: 'kerf-editor' } }))).rejects.toThrow(/client/i)
  })
  it('accepts aud as an array containing ours', async () => {
    await expect(check(await signJwt(keys, NOW, { claims: { aud: ['x', 'db-sim'] } }))).resolves.toBeTruthy()
  })
  it('refuses expired and not-yet-valid tokens (30 s skew)', async () => {
    await expect(check(await signJwt(keys, NOW - 2000 * 1000))).rejects.toThrow(/expired/i)
    await expect(check(await signJwt(keys, NOW + 600 * 1000))).rejects.toThrow(/not valid yet|not yet/i)
    await expect(check(await signJwt(keys, NOW + 10 * 1000))).resolves.toBeTruthy()
  })
  it('refuses a service token and a missing sid or sub', async () => {
    await expect(check(await signJwt(keys, NOW, { claims: { token_use: 'service' } }))).rejects.toThrow()
    await expect(check(await signJwt(keys, NOW, { omit: ['token_use'] }))).rejects.toThrow()
    await expect(check(await signJwt(keys, NOW, { omit: ['sid'] }))).rejects.toThrow(/session/i)
    await expect(check(await signJwt(keys, NOW, { omit: ['sub'] }))).rejects.toThrow()
  })
})
