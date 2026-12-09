// The small account control in the title bar: "Sign in" (and "Sign in with pupil card"), or
// "Signed in as <name> · Sign out", and for teachers a panel listing their classes that the school
// covers for db-sim. Nothing is shown when sign-in is off in this build.
import { useState } from 'react'
import { GroupPicker } from './GroupPicker'
import {
  CLASSES_BUTTON, CLASSES_HEADING, CLASSES_LOADING, CLASSES_NONE, CLASSES_UNAVAILABLE, GUEST_NOTE, PICK_GROUP_HEADING, PILOT_NOTE, PUPIL_CARD_LABEL,
  SIGN_IN_LABEL, SIGN_OUT_LABEL, signedInLabel, signedInTooltip, SIGNING_IN, SWITCH_GROUP_BUTTON, SWITCH_GROUP_HEADING,
} from './messages'
import { useSignIn } from './react'
import { PATHS } from '../site/route'
import './account.css'

export function AccountControl() {
  const s = useSignIn()
  const [open, setOpen] = useState(false)
  const [switching, setSwitching] = useState(false)
  if (!s.enabled) return null
  if (s.status === 'choosingGroup') {
    return (
      <div className="account" aria-label="Account" role="group">
        <span className="account-note">{PICK_GROUP_HEADING}</span>
        <section className="account-panel" aria-label={PICK_GROUP_HEADING}>
          <GroupPicker intro={null} />
        </section>
      </div>
    )
  }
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
        {notice ?? <span className="account-note">{GUEST_NOTE}</span>}
        <button type="button" className="account-btn" onClick={() => s.signIn(PATHS.progress)}>
          {SIGN_IN_LABEL}
        </button>
        <button type="button" className="account-btn" onClick={() => s.signInWithCard(PATHS.progress)}>
          {PUPIL_CARD_LABEL}
        </button>
      </div>
    )
  }
  // Only the name is shown. Class names (from UMS; ids are never shown) and roles go in the tooltip;
  // teachers also have the "My classes" panel.
  const classes = s.isTeacher ? s.groups.map((g) => g.name) : s.pupilClassNames
  return (
    <div className="account" aria-label="Account" role="group">
      <span className="account-who" title={signedInTooltip(s.name, classes, s.roles)}>
        {signedInLabel(s.name)}
      </span>
      {s.data === 'pilot' && (s.isTeacher || s.caps.some((c) => c.r === 'school_admin')) && <span className="account-note">{PILOT_NOTE}</span>}
      {s.isTeacher && (
        <button type="button" className="account-btn" aria-expanded={open} aria-controls="account-classes" onClick={() => { setOpen(!open); setSwitching(false) }}>
          {CLASSES_BUTTON}
        </button>
      )}
      {s.groupChoices.length > 1 && (
        <button type="button" className="account-btn" aria-expanded={switching} aria-controls="account-groups" onClick={() => { setSwitching(!switching); setOpen(false) }}>
          {SWITCH_GROUP_BUTTON}
        </button>
      )}
      <button type="button" className="account-btn" onClick={s.signOut}>
        {SIGN_OUT_LABEL}
      </button>
      {switching && s.groupChoices.length > 1 && (
        <section id="account-groups" className="account-panel">
          <GroupPicker heading={SWITCH_GROUP_HEADING} intro={null} />
        </section>
      )}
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
                  {g.yearGroup ? ` · Year ${g.yearGroup}` : ''}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}
