import { AuthError, type DinoConfig } from './types'
import { DENIED, GENERIC_FAILURE, INVALID_REQUEST, STATE_MISMATCH } from './messages'

export const CALLBACK_PATH = '/auth/callback'
/** Scopes asked for: `groups` (class ids, and /oauth/groups) and `profile` (the display name, shown and never stored). */
export const SCOPE = 'profile groups'

export const redirectUriFor = (pageOrigin: string) => `${pageOrigin}${CALLBACK_PATH}`

export function buildAuthorizeUrl(config: DinoConfig, redirectUri: string, state: string, challenge: string): string {
  const u = new URL('/oauth/authorize', config.origin)
  u.search = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    scope: SCOPE,
  }).toString()
  return u.toString()
}

/**
 * Reads DINO's redirect. The state must be present and equal to the one we stored; a mismatch is
 * refused before anything else is looked at (the code is never used).
 */
export function parseCallback(search: string, expectedState: string | null): { code: string } {
  const p = new URLSearchParams(search)
  const state = p.get('state')
  if (!expectedState || !state || state !== expectedState) throw new AuthError('state', STATE_MISMATCH)
  const error = p.get('error')
  if (error) {
    if (error === 'access_denied') throw new AuthError('denied', DENIED)
    if (error === 'invalid_request') throw new AuthError('invalid_request', INVALID_REQUEST)
    throw new AuthError('invalid_request', GENERIC_FAILURE)
  }
  const code = p.get('code')
  if (!code) throw new AuthError('invalid_request', GENERIC_FAILURE)
  return { code }
}
