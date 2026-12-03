import type { DinoConfig } from './types'

/** Build-time settings (Vite inlines them). No `VITE_DINO_ORIGIN` = sign-in is off: no buttons, no network calls. */
export function readDinoConfig(env: Record<string, unknown>): DinoConfig | null {
  const raw = typeof env.VITE_DINO_ORIGIN === 'string' ? env.VITE_DINO_ORIGIN.trim() : ''
  if (!raw) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return null
  const pick = (k: string, d: string) => (typeof env[k] === 'string' && (env[k] as string).trim() ? (env[k] as string).trim() : d)
  return { origin: url.origin, clientId: pick('VITE_DINO_CLIENT_ID', 'db-sim'), audience: pick('VITE_DINO_AUDIENCE', 'db-sim') }
}

/**
 * Which sign-in the build uses: AUTH_PROVIDER (baked in as VITE_AUTH_PROVIDER). `ums` = the school
 * identity service through this site's sign-in server (/bff/); anything else = DINO as before.
 */
export function readAuthProvider(env: Record<string, unknown>): 'dino' | 'ums' {
  const raw = typeof env.VITE_AUTH_PROVIDER === 'string' ? env.VITE_AUTH_PROVIDER.trim().toLowerCase() : ''
  return raw === 'ums' ? 'ums' : 'dino'
}
