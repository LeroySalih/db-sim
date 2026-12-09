// A fake Keycloak realm and a fake UMS for the sign-in server tests: real RS256 keys and JWTs, and a
// `fetch` that answers the endpoints the server calls. Never touches a network.
import { b64u, makeKeys, type Keys } from '../auth/fakeDino'
import type { BffConfig } from '../../server/config'

export const ISSUER = 'https://auth.test/realms/mrsalih'
export const UMS = 'https://ums.test'
export const SITE = 'https://db-sim.test'
export const CONFIG: BffConfig = { publicOrigin: SITE, issuer: ISSUER, clientId: 'db-sim', clientSecret: 'test-secret', umsOrigin: UMS, audience: 'db-sim' }

const enc = new TextEncoder()
export async function sign(keys: Keys, header: Record<string, unknown>, claims: Record<string, unknown>, key?: CryptoKey): Promise<string> {
  const input = `${b64u(JSON.stringify({ alg: 'RS256', kid: keys.jwk.kid, ...header }))}.${b64u(JSON.stringify(claims))}`
  const sig = b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key ?? keys.privateKey, enc.encode(input)))
  return `${input}.${sig}`
}

/** A context token as UMS makes it (testbed/ums/src/server.js), with overrides. */
export async function contextToken(keys: Keys, nowMs: number, o: { header?: Record<string, unknown>; claims?: Record<string, unknown>; omit?: string[]; key?: CryptoKey } = {}) {
  const iat = Math.floor(nowMs / 1000)
  const claims: Record<string, unknown> = {
    acct: 'acct-1', grp: 'grp-1', caps: [{ r: 'pupil', school: 'sch-1', classes: ['cls-10A'] }], ent: '2026-12-01T00:00:00Z', sid: 'kc-sid-1',
    iss: UMS, aud: 'db-sim', sub: 'person-1', iat, nbf: iat, exp: iat + 900, jti: 'j1', ...o.claims,
  }
  for (const k of o.omit ?? []) delete claims[k]
  return sign(keys, { typ: 'at+jwt', ...o.header }, claims, o.key)
}

export interface Person {
  personId: string
  groupId: string
  groupName: string
  caps: unknown[]
  given: string
  family: string
}

export interface FakeIdp {
  fetch: typeof fetch
  kcKeys: Keys
  umsKeys: Keys
  calls: { url: string; method: string; body: string; auth: string | null }[]
  state: {
    /** The persons (one per group) of whoever signs in. */
    persons: Person[]
    /** Last authorize request's nonce, put into the ID token. */
    nonce: string | null
    codeChallenge: string | null
    refreshTokens: Set<string>
    keycloakSessionEnded: boolean
    umsDown: boolean
    keycloakDown: boolean
    contextStatus: number
    /** UMS `error` code sent with a non-200 contextStatus. */
    contextError: string
    /** `notices` in the POST /v1/context answer. */
    notices: unknown[]
    /** Ids marked seen with POST /v1/me/notices/seen. */
    noticesSeen: string[]
    /** `licensed` per class id in GET /v1/me/classes (absent = null, the school hasn't chosen). */
    licensed: Record<string, boolean>
    meGroupsStatus: number
    meGroupsError: string
    /** Overrides for the next context tokens. */
    contextClaims: Record<string, unknown>
    idTokenClaims: Record<string, unknown>
    rt: number
  }
}

const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

export async function makeFakeIdp(now: () => number): Promise<FakeIdp> {
  const kcKeys = await makeKeys('kc1')
  const umsKeys = await makeKeys('ums1')
  const f: FakeIdp = {
    kcKeys,
    umsKeys,
    calls: [],
    state: {
      persons: [{ personId: 'person-1', groupId: 'grp-1', groupName: 'Westfield School', caps: [{ r: 'pupil', school: 'sch-1', classes: ['cls-10A'] }], given: 'Sara', family: 'Ahmed' }],
      nonce: null, codeChallenge: null, refreshTokens: new Set(), keycloakSessionEnded: false, umsDown: false, keycloakDown: false,
      contextStatus: 200, contextError: 'not_in_group', notices: [], noticesSeen: [], licensed: {}, meGroupsStatus: 200, meGroupsError: '', contextClaims: {}, idTokenClaims: {}, rt: 0,
    },
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      const method = init?.method ?? 'GET'
      const body = init?.body ? String(init.body) : ''
      const auth = new Headers(init?.headers).get('authorization')
      f.calls.push({ url: url.toString(), method, body, auth })
      const s = f.state
      const newRefresh = () => {
        const t = `kc-refresh-${++s.rt}`
        s.refreshTokens.add(t)
        return t
      }
      const accessToken = () => `kc-access-${s.rt}`

      if (url.origin === new URL(ISSUER).origin) {
        if (s.keycloakDown) throw new TypeError('fetch failed')
        const oidc = `${ISSUER}/protocol/openid-connect`
        if (url.pathname === '/realms/mrsalih/.well-known/openid-configuration')
          return json(200, { issuer: ISSUER, authorization_endpoint: `${oidc}/auth`, token_endpoint: `${oidc}/token`, jwks_uri: `${oidc}/certs`, end_session_endpoint: `${oidc}/logout` })
        if (url.toString() === `${oidc}/certs`) return json(200, { keys: [kcKeys.jwk] })
        if (url.toString() === `${oidc}/token` && method === 'POST') {
          const p = new URLSearchParams(body)
          if (p.get('client_id') !== 'db-sim' || p.get('client_secret') !== 'test-secret') return json(401, { error: 'unauthorized_client' })
          if (p.get('grant_type') === 'authorization_code') {
            const verifierHash = b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(p.get('code_verifier') ?? ''))))
            if (p.get('code') !== 'good-code' || verifierHash !== s.codeChallenge || p.get('redirect_uri') !== `${SITE}/bff/callback`) return json(400, { error: 'invalid_grant' })
            const iat = Math.floor(now() / 1000)
            const id = await sign(kcKeys, { typ: 'JWT' }, { iss: ISSUER, aud: 'db-sim', sub: 'kc-sub-1', iat, exp: iat + 300, nonce: s.nonce, sid: 'kc-sid-1', ...s.idTokenClaims })
            return json(200, { access_token: accessToken(), refresh_token: newRefresh(), id_token: id, expires_in: 300 })
          }
          if (p.get('grant_type') === 'refresh_token') {
            const rt = p.get('refresh_token') ?? ''
            if (s.keycloakSessionEnded || !s.refreshTokens.has(rt)) return json(400, { error: 'invalid_grant' })
            s.refreshTokens.delete(rt) // rotated
            return json(200, { access_token: accessToken(), refresh_token: newRefresh(), expires_in: 300 })
          }
          return json(400, { error: 'unsupported_grant_type' })
        }
        if (url.toString() === `${oidc}/logout` && method === 'POST') {
          const p = new URLSearchParams(body)
          if (p.get('client_secret') !== 'test-secret' || !s.refreshTokens.has(p.get('refresh_token') ?? '')) return json(400, { error: 'invalid_grant' })
          s.keycloakSessionEnded = true
          s.refreshTokens.clear()
          return json(204, null)
        }
        return json(404, { error: 'not_found' })
      }

      if (url.origin === UMS) {
        if (s.umsDown) throw new TypeError('fetch failed')
        if (url.pathname === '/.well-known/jwks.json') return json(200, { keys: [umsKeys.jwk] })
        const bearer = auth?.startsWith('Bearer ') ? auth.slice(7) : ''
        if (url.pathname === '/v1/me/groups') {
          if (!bearer.startsWith('kc-access-')) return json(401, { error: 'bad_token' })
          if (s.meGroupsStatus !== 200) return json(s.meGroupsStatus, { error: s.meGroupsError })
          return json(200, { groups: s.persons.map((p) => ({ group_id: p.groupId, name: p.groupName, kind: 'school', person_id: p.personId, schools: [{ id: 'sch', name: p.groupName, short_code: 'x' }], caps: p.caps })) })
        }
        if (url.pathname === '/v1/context' && method === 'POST') {
          if (!bearer.startsWith('kc-access-')) return json(401, { error: 'bad_token' })
          if (s.contextStatus !== 200) return json(s.contextStatus, { error: s.contextError })
          const gid = (JSON.parse(body) as { group_id?: string }).group_id
          const p = s.persons.find((x) => x.groupId === gid)
          if (!p) return json(403, { error: 'not_in_group' })
          const token = await contextToken(umsKeys, now(), { claims: { sub: p.personId, grp: p.groupId, caps: p.caps, ...s.contextClaims } })
          return json(200, { context_token: token, token_type: 'Bearer', expires_in: 900, notices: s.notices })
        }
        if (url.pathname === '/v1/me/notices/seen' && method === 'POST') {
          if (!bearer.startsWith('kc-access-')) return json(401, { error: 'bad_token' })
          const ids = (JSON.parse(body) as { ids: string[] }).ids
          s.noticesSeen.push(...ids)
          return json(200, { marked: ids.length })
        }
        // Context-token calls: check it is one of ours by its shape (the server verified it already).
        const p = s.persons.find(() => bearer.split('.').length === 3)
        if (!p) return json(401, { error: 'bad_token' })
        const sub = JSON.parse(Buffer.from(bearer.split('.')[1], 'base64url').toString()).sub as string
        const me = s.persons.find((x) => x.personId === sub)
        if (!me) return json(401, { error: 'bad_token' })
        if (url.pathname === '/v1/me/person') return json(200, { id: me.personId, given_name: me.given, family_name: me.family, group_name: me.groupName })
        if (url.pathname === '/v1/me/classes')
          return json(200, {
            classes: [
              { id: 'cls-10A', code: '10A', name: '10A ICT', subject: 'ICT', year_group: 10, role: 'teacher' },
              { id: 'cls-9B', code: '9B', name: '9B', subject: null, year_group: 9, role: 'pupil' },
            ].map((c) => ({ ...c, licensed: c.id in s.licensed ? s.licensed[c.id] : null })),
          })
        return json(404, { error: 'not_found' })
      }
      throw new TypeError(`unexpected host ${url.origin}`)
    }) as typeof fetch,
  }
  return f
}
