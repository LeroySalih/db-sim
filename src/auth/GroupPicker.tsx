// UMS sign-in: an account with a person in several groups (schools) picks one. A context token is for
// one person in one group, so the choice decides whose work is opened. Group and school names only.
import { CURRENT_GROUP, PICK_GROUP_HEADING, PICK_GROUP_INTRO, SIGN_OUT_LABEL } from './messages'
import { useDinoSession } from './react'
import './account.css'

export function GroupPicker({ heading = PICK_GROUP_HEADING, intro = PICK_GROUP_INTRO }: { heading?: string; intro?: string | null }) {
  const s = useDinoSession()
  return (
    <section className="group-picker" aria-label={heading}>
      <h2>{heading}</h2>
      {intro && <p>{intro}</p>}
      {s.message && <p role="status">{s.message}</p>}
      <ul>
        {s.groupChoices.map((g) => (
          <li key={g.id}>
            <button type="button" className="account-btn" aria-current={g.id === s.currentGroup ? 'true' : undefined} onClick={() => s.chooseGroup(g.id)}>
              <strong>{g.name}</strong>
              {g.schools.length > 0 && g.schools.join(', ') !== g.name ? ` · ${g.schools.join(', ')}` : ''}
              {g.id === s.currentGroup ? ` (${CURRENT_GROUP})` : ''}
            </button>
          </li>
        ))}
      </ul>
      {s.status === 'choosingGroup' && (
        <p>
          <button type="button" className="account-btn" onClick={s.signOut}>
            {SIGN_OUT_LABEL}
          </button>
        </p>
      )}
    </section>
  )
}
