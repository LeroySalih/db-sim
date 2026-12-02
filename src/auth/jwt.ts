// Verifies a DINO access token in the browser (docs/KERF-SSO.md, "The access token"). The browser
// trusts DINO anyway; the verification is the contract, and nothing from the token is used unverified.
import { AuthError, type DinoConfig, type VerifiedToken } from './types'
import { base64urlDecode } from './pkce'
import { TOKEN_REJECTED } from './messages'

const SKEW_S = 30
const dec = new TextDecoder()
const bad = (why: string) => new AuthError('token', `${TOKEN_REJECTED} (${why})`)

function part(s: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(dec.decode(base64urlDecode(s)))
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) return v as Record<string, unknown>
  } catch {
    /* fall through */
  }
  throw bad('unreadable')
}

export async function verifyAccessToken(
  token: string,
  opts: { config: DinoConfig; jwks: JsonWebKey[]; now: number },
): Promise<VerifiedToken> {
  const parts = token.split('.')
  if (parts.length !== 3) throw bad('shape')
  const header = part(parts[0])
  const claims = part(parts[1])
  // Pinned: RS256 only (never none, HS256), typ at+jwt.
  if (header.alg !== 'RS256') throw bad('algorithm')
  if (header.typ !== 'at+jwt') throw bad('type')
  const jwk = opts.jwks.find((k) => (k as { kid?: string }).kid === header.kid && k.kty === 'RSA' && (k.alg === undefined || k.alg === 'RS256') && (k.use === undefined || k.use === 'sig'))
  if (!jwk) throw bad('unknown key')
  let ok = false
  try {
    const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
    ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, base64urlDecode(parts[2]) as BufferSource, new TextEncoder().encode(`${parts[0]}.${parts[1]}`))
  } catch {
    ok = false
  }
  if (!ok) throw bad('signature')

  const nowS = Math.floor(opts.now / 1000)
  if (claims.iss !== opts.config.origin.replace(/\/+$/, '')) throw bad('issuer')
  const aud = claims.aud
  if (!(aud === opts.config.audience || (Array.isArray(aud) && aud.includes(opts.config.audience)))) throw bad('audience')
  if (typeof claims.exp !== 'number' || claims.exp + SKEW_S < nowS) throw bad('expired')
  if (typeof claims.nbf !== 'number' || claims.nbf - SKEW_S > nowS) throw bad('not valid yet')
  if (claims.token_use !== 'user') throw bad('token use')
  if (typeof claims.sid !== 'string' || !claims.sid) throw bad('no session')
  if (claims.client_id !== opts.config.clientId) throw bad('client')
  if (typeof claims.sub !== 'string' || !claims.sub) throw bad('no subject')
  const roles = Array.isArray(claims.roles) ? claims.roles.filter((r): r is string => typeof r === 'string') : []
  const groupIds = Array.isArray(claims.groups)
    ? claims.groups.flatMap((g) => (typeof g === 'object' && g !== null && typeof (g as { id?: unknown }).id === 'string' ? [(g as { id: string }).id] : []))
    : []
  return { sub: claims.sub, roles, groupIds, sid: claims.sid, exp: claims.exp, scope: typeof claims.scope === 'string' ? claims.scope : '' }
}
