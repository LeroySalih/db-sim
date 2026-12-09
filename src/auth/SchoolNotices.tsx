// What the school's setup means for the signed-in person, shown on every page (dino-ums
// docs/integration): the read-only banner when the school's agreement has ended, the no-agreement
// banner for staff, "your class isn't covered" for a pupil, and the sign-in notices (once, then
// marked seen). Notice text is shown and dropped: never stored or logged.
import { useEffect, useId, useRef } from 'react'
import { NO_AGREEMENT_BANNER, NOT_COVERED, NOTICES_CLOSE, NOTICES_HEADING, READ_ONLY_BANNER } from './messages'
import { useSignIn } from './react'
import './account.css'

export function SchoolBanner() {
  const s = useSignIn()
  if (s.status !== 'signedIn') return null
  const text = s.data === 'read_only' ? READ_ONLY_BANNER : s.data === 'none' ? NO_AGREEMENT_BANNER : s.notCovered ? NOT_COVERED : null
  if (!text) return null
  return (
    <div className="school-banner" role="status">
      {text}
    </div>
  )
}

export function NoticesDialog() {
  const s = useSignIn()
  const titleId = useId()
  const ref = useRef<HTMLButtonElement>(null)
  const open = s.status === 'signedIn' && s.notices.length > 0
  useEffect(() => {
    if (open) ref.current?.focus()
  }, [open])
  if (!open) return null
  const close = () => s.noticesSeen(s.notices.map((n) => n.id))
  return (
    <div className="dialog-backdrop">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <div className="dialog-title" id={titleId}>
          {NOTICES_HEADING}
        </div>
        <div className="dialog-body">
          <ul className="notice-list">
            {s.notices.map((n) => (
              <li key={n.id}>{n.text}</li>
            ))}
          </ul>
        </div>
        <div className="dialog-buttons">
          <button ref={ref} type="button" onClick={close}>
            {NOTICES_CLOSE}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Both, for a page. */
export function SchoolNotices() {
  return (
    <>
      <SchoolBanner />
      <NoticesDialog />
    </>
  )
}
