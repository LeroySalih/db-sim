// Drafted wording: every string is listed in docs/superpowers/plans/ui-wording-for-review.md ("Signing in with DINO").
export const SIGN_IN_LABEL = 'Sign in with DINO'
export const SIGN_OUT_LABEL = 'Sign out'
export const SIGNING_IN = 'Signing you in…'
export const SIGNED_IN = 'Signed in'
/** "Signed in as Leroy Salih", or just "Signed in" without a name. Classes are never listed here: a teacher can have dozens. */
export const signedInLabel = (name: string | null) => (name ? `${SIGNED_IN} as ${name}` : SIGNED_IN)
/** The tooltip on the signed-in label: the full name, then classes and roles. */
export const signedInTooltip = (name: string | null, classes: string[], roles: string[]) =>
  [signedInLabel(name), classes.length ? `Classes: ${classes.join(', ')}` : '', roles.length ? `Roles: ${roles.join(', ')}` : '']
    .filter(Boolean)
    .join('\n')
export const CLASSES_BUTTON = 'My classes'
export const CLASSES_HEADING = 'Your classes'
export const CLASSES_LOADING = 'Loading your classes…'
export const CLASSES_NONE = 'You have no classes in DINO yet.'
export const CLASSES_UNAVAILABLE = "We couldn't load your classes. Try again later."
export const pupilCount = (n: number) => (n === 1 ? '1 pupil' : `${n} pupils`)
export const UNREACHABLE = "We couldn't reach DINO, so you are working signed out for now. Your work is saved on this computer. Reload the page to try signing in again."
export const SIGNED_OUT_NOTE = 'Not signed in: your work is saved in this browser only.'
export const DENIED = "DINO says you can't sign in to this site with that account. If you think that is wrong, ask your teacher."
export const INVALID_REQUEST = "Sign-in couldn't start properly. Please try again."
export const GENERIC_FAILURE = "Sign-in didn't work. Please try again."
export const STATE_MISMATCH = "Sign-in didn't work because the page was opened in an unexpected way. Please try again."
export const TOKEN_REJECTED = "DINO's answer could not be trusted, so you are not signed in. Please try again."
export const SESSION_ENDED = 'Your DINO sign-in has ended. Please sign in again.'
export const ANONYMOUS_WORK_HINT =
  'Work you did before signing in stays in the signed-out workspace. To bring it with you: sign out, choose More → Export progress, sign in again, then choose More → Import progress.'
export const IMPORT_OTHER_USER_QUESTION =
  'This file was exported by a different DINO account. Import it into this account anyway? Your current work will be replaced.'
