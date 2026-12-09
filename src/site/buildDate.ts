// The date this copy of the site was built, shown small in the footer, so a preview or a release can
// be told apart at a glance. Vite fills in __BUILD_DATE__ (YYYY-MM-DD, see vite.config.ts); tests run
// without it.
declare const __BUILD_DATE__: string | undefined

export const BUILD_DATE: string | undefined = typeof __BUILD_DATE__ === 'string' ? __BUILD_DATE__ : undefined

/** "Updated YYYY-MM-DD" from a YYYY-MM-DD date, or null without one. */
export function updatedLabel(iso: string | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '')
  return m ? `Updated ${m[1]}-${m[2]}-${m[3]}` : null
}
