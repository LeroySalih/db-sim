export interface DinoConfig {
  /** DINO's origin, no trailing slash (the token `iss`). */
  origin: string
  clientId: string
  audience: string
}

export type DinoRole = 'pupil' | 'teacher' | 'admin' | 'technician'

/** One of DINO's class groups, as `GET /oauth/groups` returns it (never names or emails of people). */
export interface DinoGroup {
  id: string
  name: string
  subject: string | null
  yearGroup: string | null
  /** User ids (`sub`) of the pupils in the class. */
  pupils: string[]
}

/** What we keep from a verified access token. */
export interface VerifiedToken {
  sub: string
  roles: string[]
  groupIds: string[]
  sid: string
  /** Seconds since the epoch. */
  exp: number
  scope: string
}

export class AuthError extends Error {
  readonly code: 'denied' | 'invalid_request' | 'state' | 'token' | 'ended' | 'unreachable'
  constructor(code: AuthError['code'], message: string) {
    super(message)
    this.name = 'AuthError'
    this.code = code
  }
}
