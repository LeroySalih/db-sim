// The small account control in the title bar: "Sign in with DINO", or "Signed in as <name> · Sign out",
// and for teachers and admins a panel listing their DINO classes with pupil counts. Nothing is shown
// when the build has no DINO settings.
import { useState } from 'react'
import {
  ANONYMOUS_WORK_HINT, CLASSES_BUTTON, CLASSES_HEADING, CLASSES_LOADING, CLASSES_NONE, CLASSES_UNAVAILABLE, pupilCount,
  SIGN_IN_LABEL, SIGN_OUT_LABEL, signedInLabel, signedInTooltip, SIGNED_OUT_NOTE, SIGNING_IN,
} from './messages'
import { useDinoSession } from './react'
import './account.css'

export function AccountControl() {
  const s = useDinoSession()
  const [open, setOpen] = useState(false)
  if (!s.enabled) return null
  if (s.status === 'loading') {
    return (
      <div className="account" role="status">
        {SIGNING_IN}
      </div>
    )
  }
  const notice = s.message && (
    <span className="account-note" role="status">
      {s.message}
    </span>
  )
  if (s.status !== 'signedIn') {
    return (
      <div className="account" aria-label="Account" role="group">
        {notice ?? <span className="account-note">{SIGNED_OUT_NOTE}</span>}
        <button type="button" className="account-btn" onClick={() => s.signIn()} title={ANONYMOUS_WORK_HINT}>
          {SIGN_IN_LABEL}
        </button>
      </div>
    )
  }
  // Only the name is shown. Classes (a pupil's from the token, a teacher's from /oauth/groups) and
  // roles go in the tooltip; teachers also have the "My classes" panel.
  const classes = s.isTeacher ? s.groups.map((g) => g.name) : s.groupIds
  return (
    <div className="account" aria-label="Account" role="group">
      <span className="account-who" title={signedInTooltip(s.name, classes, s.roles)}>
        {signedInLabel(s.name)}
      </span>
      {s.isTeacher && (
        <button type="button" className="account-btn" aria-expanded={open} aria-controls="account-classes" onClick={() => setOpen(!open)}>
          {CLASSES_BUTTON}
        </button>
      )}
      <button type="button" className="account-btn" onClick={s.signOut}>
        {SIGN_OUT_LABEL}
      </button>
      {s.isTeacher && open && (
        <section id="account-classes" className="account-panel" aria-label={CLASSES_HEADING}>
          <h2>{CLASSES_HEADING}</h2>
          {s.groupsStatus === 'loading' || s.groupsStatus === 'idle' ? (
            <p role="status">{CLASSES_LOADING}</p>
          ) : s.groupsStatus === 'unavailable' ? (
            <p role="status">{CLASSES_UNAVAILABLE}</p>
          ) : s.groups.length === 0 ? (
            <p>{CLASSES_NONE}</p>
          ) : (
            <ul>
              {s.groups.map((g) => (
                <li key={g.id}>
                  <strong>{g.name}</strong>
                  {g.subject ? ` · ${g.subject}` : ''}
                  {g.yearGroup ? ` · Year ${g.yearGroup}` : ''} — {pupilCount(g.pupils.length)}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}
