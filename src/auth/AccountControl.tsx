// The small account control in the title bar: "Sign in with DINO", or "Signed in as <name> · Sign out",
// and for teachers and admins a panel listing their DINO classes with pupil counts. Nothing is shown
// when the build has no DINO settings.
import { useState } from 'react'
import { GroupPicker } from './GroupPicker'
import {
  ANONYMOUS_WORK_HINT, CLASSES_BUTTON, CLASSES_HEADING, CLASSES_LOADING, CLASSES_NONE, CLASSES_UNAVAILABLE, PICK_GROUP_HEADING, UMS_CLASSES_NONE, pupilCount,
  SIGN_OUT_LABEL, signedInLabel, signedInTooltip, SIGNED_OUT_NOTE, SIGNING_IN, SWITCH_GROUP_BUTTON, SWITCH_GROUP_HEADING,
} from './messages'
import { useDinoSession } from './react'
import { PATHS } from '../site/route'
import './account.css'

export function AccountControl() {
  const s = useDinoSession()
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
        {notice ?? <span className="account-note">{SIGNED_OUT_NOTE}</span>}
        <button type="button" className="account-btn" onClick={() => s.signIn(PATHS.progress)} title={ANONYMOUS_WORK_HINT}>
          {s.signInLabel}
        </button>
      </div>
    )
  }
  // Only the name is shown. Classes (a pupil's from the token, a teacher's from /oauth/groups) and
  // roles go in the tooltip; teachers also have the "My classes" panel.
  // UMS: class names from UMS only (ids are never shown); DINO: as before.
  const classes = s.isTeacher ? s.groups.map((g) => g.name) : s.provider === 'ums' ? s.pupilClassNames : s.groupIds
  return (
    <div className="account" aria-label="Account" role="group">
      <span className="account-who" title={signedInTooltip(s.name, classes, s.roles)}>
        {signedInLabel(s.name)}
      </span>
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
            <p>{s.provider === 'ums' ? UMS_CLASSES_NONE : CLASSES_NONE}</p>
          ) : (
            <ul>
              {s.groups.map((g) => (
                <li key={g.id}>
                  <strong>{g.name}</strong>
                  {g.subject ? ` · ${g.subject}` : ''}
                  {g.yearGroup ? ` · Year ${g.yearGroup}` : ''}
                  {s.provider === 'dino' ? ` — ${pupilCount(g.pupils.length)}` : ''}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}
