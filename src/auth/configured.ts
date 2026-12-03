// Picks the sign-in for this build: AUTH_PROVIDER=ums (UmsAuth) or DINO (DinoAuth, when VITE_DINO_ORIGIN is set).
import { createBrowserAuth, type AuthBackend } from './client'
import { readAuthProvider, readDinoConfig } from './config'
import { createBrowserUmsAuth } from './ums'

/** The sign-in this build is set up for, or null (no settings: no buttons, no network). */
export function createConfiguredAuth(env: Record<string, unknown>): AuthBackend | null {
  if (readAuthProvider(env) === 'ums') return createBrowserUmsAuth()
  const config = readDinoConfig(env)
  return config ? createBrowserAuth(config) : null
}
