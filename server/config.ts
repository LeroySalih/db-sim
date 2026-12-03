// Settings for the sign-in server, all from the environment. Only AUTH_PROVIDER=ums turns it on.
// The client secret is read here and kept in memory: it is never logged, sent to the browser or written.

export interface BffConfig {
  /** The site's own origin, e.g. https://db-sim.mr-salih.org (Keycloak redirects back to <origin>/bff/callback). */
  publicOrigin: string
  /** Keycloak realm, e.g. https://auth.mr-salih.org/realms/mrsalih. */
  issuer: string
  clientId: string
  clientSecret: string
  /** UMS origin, e.g. https://ums.mr-salih.org (also the context token's `iss`). */
  umsOrigin: string
  /** The context token's `aud`. */
  audience: string
}

export type ReadConfig = { on: false } | { on: true; config: BffConfig } | { on: true; error: string }

const origin = (raw: string, name: string): string => {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    throw new Error(`${name} is not a URL`)
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw new Error(`${name} must be https`)
  return u.origin
}

export function readConfig(env: Record<string, string | undefined>): ReadConfig {
  const provider = (env.AUTH_PROVIDER ?? 'dino').trim().toLowerCase()
  if (provider !== 'ums') return { on: false }
  const v = (k: string, d?: string) => {
    const x = env[k]?.trim()
    if (x) return x
    if (d !== undefined) return d
    throw new Error(`${k} is not set`)
  }
  try {
    const issuerRaw = v('OIDC_ISSUER', 'https://auth.mr-salih.org/realms/mrsalih').replace(/\/+$/, '')
    origin(issuerRaw, 'OIDC_ISSUER')
    return {
      on: true,
      config: {
        publicOrigin: origin(v('PUBLIC_ORIGIN'), 'PUBLIC_ORIGIN'),
        issuer: issuerRaw,
        clientId: v('OIDC_CLIENT_ID', 'db-sim'),
        clientSecret: v('DB_SIM_OIDC_SECRET'),
        umsOrigin: origin(v('UMS_ORIGIN', 'https://ums.mr-salih.org'), 'UMS_ORIGIN'),
        audience: v('UMS_AUDIENCE', 'db-sim'),
      },
    }
  } catch (e) {
    return { on: true, error: (e as Error).message }
  }
}
