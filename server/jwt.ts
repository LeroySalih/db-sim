// RS256 JWT verification with WebCrypto (no libraries): the UMS context token and Keycloak's ID token.
// Pinned to RS256 (never `none`, never HS256), the key must come from the issuer's key set by `kid`,
// and iss, aud, exp and nbf are checked with 30 seconds of clock skew. Never logs a token.
import { parseCaps, type Capacity } from '../src/auth/caps.ts'

export const SKEW_S = 30

export class TokenError extends Error {
  constructor(why: string) {
    super(`token rejected: ${why}`)
    this.name = 'TokenError'
  }
}

export interface Jwk {
  kty?: string
  kid?: string
  alg?: string
  use?: string
  n?: string
  e?: string
}

export interface VerifyOpts {
  issuer: string
  audience: string
  /** Milliseconds since the epoch. */
  now: number
  /** Required header `typ`, when the issuer sets one (UMS: `at+jwt`). */
  typ?: string
  /** UMS context tokens must carry `nbf`; Keycloak ID tokens do not. */
  requireNbf?: boolean
}

function b64urlBytes(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new TokenError('unreadable')
  return new Uint8Array(Buffer.from(s, 'base64url'))
}

function part(s: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(b64urlBytes(s)))
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) return v as Record<string, unknown>
  } catch {
    /* fall through */
  }
  throw new TokenError('unreadable')
}

/** The header's `kid`, to know whether the key set needs fetching again. Throws on a malformed token. */
export function headerKid(token: string): string | undefined {
  const h = part(token.split('.')[0] ?? '')
  return typeof h.kid === 'string' ? h.kid : undefined
}

/** Verifies signature and the standard claims; returns all claims. */
export async function verifyJwt(token: string, jwks: readonly Jwk[], o: VerifyOpts): Promise<Record<string, unknown>> {
  const parts = token.split('.')
  if (parts.length !== 3) throw new TokenError('shape')
  const header = part(parts[0])
  const claims = part(parts[1])
  if (header.alg !== 'RS256') throw new TokenError('algorithm')
  if (o.typ !== undefined && header.typ !== o.typ) throw new TokenError('type')
  const jwk = jwks.find((k) => k.kid === header.kid && k.kty === 'RSA' && (k.alg === undefined || k.alg === 'RS256') && (k.use === undefined || k.use === 'sig'))
  if (!jwk || !jwk.n || !jwk.e) throw new TokenError('unknown key')
  let ok = false
  try {
    const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
    ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(parts[2]) as BufferSource, new TextEncoder().encode(`${parts[0]}.${parts[1]}`))
  } catch {
    ok = false
  }
  if (!ok) throw new TokenError('signature')

  const nowS = Math.floor(o.now / 1000)
  if (claims.iss !== o.issuer) throw new TokenError('issuer')
  const aud = claims.aud
  if (!(aud === o.audience || (Array.isArray(aud) && aud.includes(o.audience)))) throw new TokenError('audience')
  if (typeof claims.exp !== 'number' || claims.exp + SKEW_S < nowS) throw new TokenError('expired')
  if (claims.nbf !== undefined || o.requireNbf) {
    if (typeof claims.nbf !== 'number' || claims.nbf - SKEW_S > nowS) throw new TokenError('not valid yet')
  }
  return claims
}

/** What db-sim keeps from a verified UMS context token. */
export interface ContextClaims {
  /** UMS person_id. All of a user's work is keyed on this (dino user ids became person_ids). */
  sub: string
  /** group_id */
  grp: string
  caps: Capacity[]
  exp: number
  /** Keycloak session id. */
  sid: string | null
  /** The school's data agreement state. Missing or unknown (an older UMS) counts as active. */
  data: DataState
}

export type DataState = 'active' | 'pilot' | 'none' | 'read_only'
export const dataStateOf = (x: unknown): DataState => (x === 'pilot' || x === 'none' || x === 'read_only' ? x : 'active')

/** A UMS context token: RS256, typ at+jwt, iss = the UMS origin, aud = db-sim, exp and nbf required. */
export async function verifyContextToken(token: string, jwks: readonly Jwk[], o: { issuer: string; audience: string; now: number }): Promise<ContextClaims> {
  const c = await verifyJwt(token, jwks, { ...o, typ: 'at+jwt', requireNbf: true })
  if (typeof c.sub !== 'string' || !c.sub) throw new TokenError('no subject')
  if (typeof c.grp !== 'string' || !c.grp) throw new TokenError('no group')
  if (!Array.isArray(c.caps)) throw new TokenError('no capacities')
  return { sub: c.sub, grp: c.grp, caps: parseCaps(c.caps), exp: c.exp as number, sid: typeof c.sid === 'string' ? c.sid : null, data: dataStateOf(c.data) }
}

/** Keycloak's ID token from the code exchange: signature, iss, aud (our client id), exp and our nonce. */
export async function verifyIdToken(token: string, jwks: readonly Jwk[], o: { issuer: string; clientId: string; nonce: string; now: number }): Promise<{ sub: string; sid: string | null }> {
  const c = await verifyJwt(token, jwks, { issuer: o.issuer, audience: o.clientId, now: o.now })
  if (typeof c.nonce !== 'string' || c.nonce !== o.nonce) throw new TokenError('nonce')
  if (typeof c.sub !== 'string' || !c.sub) throw new TokenError('no subject')
  return { sub: c.sub, sid: typeof c.sid === 'string' ? c.sid : null }
}
