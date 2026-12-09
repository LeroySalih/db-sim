/**
 * Is sign-in on in this build? AUTH_PROVIDER (baked in as VITE_AUTH_PROVIDER) = `ums`: sign in with a
 * school account through this site's sign-in server (/bff/). Anything else: sign-in is off (no
 * buttons, no network calls) and everyone works as a guest.
 */
export function signInEnabled(env: Record<string, unknown>): boolean {
  const raw = typeof env.VITE_AUTH_PROVIDER === 'string' ? env.VITE_AUTH_PROVIDER.trim().toLowerCase() : ''
  return raw === 'ums'
}
