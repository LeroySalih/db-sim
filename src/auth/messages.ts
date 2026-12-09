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

// ---- School sign-in (AUTH_PROVIDER=ums): Keycloak + UMS. Same tone; never names the systems behind it. ----
export const UMS_SIGN_IN_LABEL = 'Sign in'
export const signInLabelFor = (provider: 'dino' | 'ums') => (provider === 'ums' ? UMS_SIGN_IN_LABEL : SIGN_IN_LABEL)
export const PICK_GROUP_HEADING = 'Which school or group?'
export const PICK_GROUP_INTRO = 'Your account is in more than one. Choose the one to work in now. You can switch later.'
export const SWITCH_GROUP_BUTTON = 'Switch group'
export const SWITCH_GROUP_HEADING = 'Your groups'
export const CURRENT_GROUP = 'current'
export const UMS_CLASSES_NONE = 'You have no classes in this group yet.'
export const UMS_DENIED = "You can't sign in to this site with that account. If you think that is wrong, ask your teacher."
export const UMS_NO_GROUP = "Your sign-in worked, but your account isn't in a school or class yet. Ask your teacher."
/** UMS refusals (dino-ums docs/integration/05-errors.md), in the guide's words with this app's name. */
export const UMS_REFUSAL_TEXT: Record<string, string> = {
  unknown_client: "Sign-in isn't set up for Database Practice yet.",
  signup_required: "Your account isn't finished. Ask your teacher.",
  account_not_active: 'Your account is switched off. Ask your school.',
  app_holds_no_personal_data: "Sign-in isn't set up for Database Practice yet.",
  no_school: "Your account isn't in a school that uses mr-salih.org apps.",
  school_data_expired: "Your school's account has closed.",
  school_agreement_required: "Your school hasn't finished setting up yet. Ask your teacher.",
  app_not_enabled: "Your school hasn't switched on Database Practice yet. Ask your school admin.",
  app_access_pending: "Database Practice hasn't let your account in yet.",
  app_access_revoked: 'Database Practice no longer lets your account in.',
}
export const UMS_ENDED = 'Your sign-in has ended. Please sign in again.'
export const UMS_UNREACHABLE = "We couldn't reach the sign-in service, so you are working signed out for now. Your work is saved on this computer. Reload the page to try again."

/** The server's message codes (server/bff.ts MessageCode) in words. */
export function umsMessage(code: string | null): string | null {
  switch (code) {
    case null:
      return null
    case 'denied':
      return UMS_DENIED
    case 'state':
      return STATE_MISMATCH
    case 'no_group':
      return UMS_NO_GROUP
    case 'ended':
      return UMS_ENDED
    case 'unreachable':
      return UMS_UNREACHABLE
    default:
      return UMS_REFUSAL_TEXT[code] ?? GENERIC_FAILURE
  }
}
