// Picks the sign-in for this build: school accounts (UmsAuth) when AUTH_PROVIDER=ums, otherwise none.
import type { AuthBackend } from './client'
import { signInEnabled } from './config'
import { createBrowserUmsAuth } from './ums'

/** The sign-in this build is set up for, or null (sign-in off: no buttons, no network). */
export function createConfiguredAuth(env: Record<string, unknown>): AuthBackend | null {
  return signInEnabled(env) ? createBrowserUmsAuth() : null
}
