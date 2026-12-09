// Wording for sign-in (school accounts through UMS). Never names the systems behind it.
export const SIGN_IN_LABEL = 'Sign in'
export const PUPIL_CARD_LABEL = 'Sign in with pupil card'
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
export const CLASSES_NONE = 'You have no classes in Database Practice yet.'
export const CLASSES_UNAVAILABLE = "We couldn't load your classes. Try again later."
export const STATE_MISMATCH = "Sign-in didn't work because the page was opened in an unexpected way. Please try again."
export const GENERIC_FAILURE = "Sign-in didn't work. Please try again."

export const PICK_GROUP_HEADING = 'Which school or group?'
export const PICK_GROUP_INTRO = 'Your account is in more than one. Choose the one to work in now. You can switch later.'
export const SWITCH_GROUP_BUTTON = 'Switch group'
export const SWITCH_GROUP_HEADING = 'Your groups'
export const CURRENT_GROUP = 'current'
export const DENIED = "You can't sign in to this site with that account. If you think that is wrong, ask your teacher."
export const NO_GROUP = "Your sign-in worked, but your account isn't in a school or class yet. Ask your teacher."
export const ENDED = 'Your sign-in has ended. Please sign in again.'
export const UNREACHABLE = "We couldn't reach the sign-in service, so you are working as a guest for now. Reload the page to try again."

/** UMS refusals (dino-ums docs/integration/05-errors.md), in the guide's words with this app's name. */
export const REFUSAL_TEXT: Record<string, string> = {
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

/** The sign-in server's message codes (server/bff.ts MessageCode) in words. */
export function signInMessage(code: string | null): string | null {
  switch (code) {
    case null:
      return null
    case 'denied':
      return DENIED
    case 'state':
      return STATE_MISMATCH
    case 'no_group':
      return NO_GROUP
    case 'ended':
      return ENDED
    case 'unreachable':
      return UNREACHABLE
    default:
      return REFUSAL_TEXT[code] ?? GENERIC_FAILURE
  }
}

// ---- The school's data agreement and the classes it covers ----
export const READ_ONLY_BANNER = "Your school's agreement with mr-salih.org has ended. You can look at and download work, but not change it."
export const NO_AGREEMENT_BANNER = 'Your school needs to sign its data agreement in UMS first.'
export const NOT_COVERED = "Your school hasn't added your class to Database Practice. Ask your teacher."
export const PILOT_NOTE = 'Pilot'
export const NOTICES_HEADING = 'About your account'
export const NOTICES_CLOSE = 'OK'

// ---- Where work is kept ----
export const GUEST_NOTE = 'Nothing is saved on this computer. Download your work before you close the page.'
export const SIGNED_IN_SAVED_NOTE = 'Your work is saved to your school account.'
export const LEAVE_WARNING = 'You have work that is not downloaded. Leave anyway?'
export const IMPORT_OTHER_USER_QUESTION =
  'This file was exported by a different account. Import it into this account anyway? Your current work will be replaced.'
