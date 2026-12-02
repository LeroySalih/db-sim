// A tiny in-test DINO: a generated RSA key signing real RS256 JWTs, and a `fetch` that answers the
// /oauth/* endpoints. Never talks to a network.
export const ORIGIN = 'https://dino.test'
export const CLIENT_ID = 'db-sim'
export const AUDIENCE = 'db-sim'
export const CONFIG = { origin: ORIGIN, clientId: CLIENT_ID, audience: AUDIENCE }

const enc = new TextEncoder()
export const b64u = (b: ArrayBuffer | Uint8Array | string): string => {
  const bytes = typeof b === 'string' ? enc.encode(b) : b instanceof Uint8Array ? b : new Uint8Array(b)
  let s = ''
  for (const x of bytes) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export interface Keys { privateKey: CryptoKey; jwk: JsonWebKey & { kid: string } }
export async function makeKeys(kid = 'k1'): Promise<Keys> {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
  const jwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey
  return { privateKey: pair.privateKey, jwk: { ...jwk, use: 'sig', alg: 'RS256', kid } }
}

export interface SignOpts {
  header?: Record<string, unknown>
  claims?: Record<string, unknown>
  /** Remove these claims. */
  omit?: string[]
  /** Sign with this key instead (wrong-signature tests). */
  key?: CryptoKey
  /** 'none': no signature; 'HS256': bogus header alg with an RS256 signature. */
  rawSignature?: string
}
export async function signJwt(keys: Keys, now: number, o: SignOpts = {}): Promise<string> {
  const iat = Math.floor(now / 1000)
  const claims: Record<string, unknown> = {
    token_use: 'user', iss: ORIGIN, sub: 'user-1', aud: AUDIENCE, iat, nbf: iat, exp: iat + 900, jti: 'j', sid: 'sid-1',
    client_id: CLIENT_ID, scope: 'profile groups', roles: ['pupil'], groups: [{ id: '10A' }], ...o.claims,
  }
  for (const k of o.omit ?? []) delete claims[k]
  const header = { alg: 'RS256', typ: 'at+jwt', kid: keys.jwk.kid, ...o.header }
  const input = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(claims))}`
  const sig = o.rawSignature ?? b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', o.key ?? keys.privateKey, enc.encode(input)))
  return `${input}.${sig}`
}

export interface FakeDino {
  fetch: typeof fetch
  keys: Keys
  calls: { url: string; method: string; body: string; auth: string | null }[]
  /** Refresh tokens that have been spent (presenting one again revokes the connection). */
  spent: Set<string>
  state: { current: string; revoked: boolean; unreachable: boolean; groupsStatus: number; groups: unknown; claims: Record<string, unknown>; code: string; tokenStatus: number; tokenError: string; name: string; userinfoStatus: number; now: () => number }
  /** What the next token response will say, for a given grant. */
  expectCodes: { code: string; verifier: string }[]
}

export async function makeFakeDino(now: () => number, claims: Record<string, unknown> = {}): Promise<FakeDino> {
  const keys = await makeKeys()
  let n = 0
  const d: FakeDino = {
    keys, calls: [], spent: new Set(), expectCodes: [],
    state: { current: 'rt-0', revoked: false, unreachable: false, groupsStatus: 200, groups: [], claims, code: 'good-code', tokenStatus: 200, tokenError: 'invalid_grant', name: 'Leroy Salih', userinfoStatus: 200, now },
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = init?.body ? String(init.body) : ''
      const headers = new Headers(init?.headers)
      d.calls.push({ url, method, body, auth: headers.get('authorization') })
      if (d.state.unreachable) throw new TypeError('Failed to fetch')
      const json = (status: number, v: unknown) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
      const path = url.replace(ORIGIN, '')
      if (path === '/oauth/jwks') return json(200, { keys: [keys.jwk] })
      if (path === '/oauth/token' && method === 'POST') {
        const p = new URLSearchParams(body)
        if (d.state.tokenStatus !== 200) return json(d.state.tokenStatus, { error: d.state.tokenError })
        if (p.get('client_id') !== CLIENT_ID) return json(400, { error: 'invalid_client' })
        if (p.get('grant_type') === 'authorization_code') {
          if (p.get('code') !== d.state.code || !p.get('code_verifier')) return json(400, { error: 'invalid_grant' })
        } else if (p.get('grant_type') === 'refresh_token') {
          const t = p.get('refresh_token')!
          if (d.spent.has(t)) { d.state.revoked = true; return json(400, { error: 'invalid_grant' }) }
          if (d.state.revoked || t !== d.state.current) return json(400, { error: 'invalid_grant' })
          d.spent.add(t)
        } else return json(400, { error: 'unsupported_grant_type' })
        d.state.current = `rt-${++n}`
        const access = await signJwt(keys, d.state.now(), { claims: d.state.claims })
        return json(200, { access_token: access, token_type: 'Bearer', expires_in: 900, refresh_token: d.state.current, scope: 'profile groups' })
      }
      if (path === '/oauth/revoke') { d.state.revoked = true; return new Response('', { status: 200 }) }
      if (path === '/oauth/userinfo') {
        if (!headers.get('authorization')?.startsWith('Bearer ')) return json(401, { error: 'invalid_token' })
        return json(d.state.userinfoStatus, d.state.userinfoStatus === 200 ? { sub: 'user-1', roles: ['admin'], name: d.state.name, email: 'secret@school.test' } : { error: 'invalid_token' })
      }
      if (path === '/oauth/groups') {
        if (!headers.get('authorization')?.startsWith('Bearer ')) return json(401, { error: 'invalid_token' })
        return json(d.state.groupsStatus, d.state.groupsStatus === 200 ? d.state.groups : { error: 'forbidden' })
      }
      return json(404, {})
    }) as typeof fetch,
  }
  return d
}
