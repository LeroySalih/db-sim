// The front page: what the site is for, and the two ways in, signing in with a school account or going straight
// into the simulator without signing in.
import { GroupPicker } from '../auth/GroupPicker'
import { SIGN_IN_LABEL, SIGN_OUT_LABEL, SIGNING_IN, signedInLabel } from '../auth/messages'
import { useSignIn } from '../auth/react'
import { SiteLayout } from './SiteLayout'
import { SiteLink } from './SiteLink'
import { PATHS } from './route'
import { ENTER_WITHOUT_SIGNING_IN, NAV_LESSONS, OPEN_SIMULATOR, SEE_PROGRESS, SIGNED_OUT_SAVE_NOTE } from './messages'
import './landing.css'

const FEATURES: { mark: string; title: string; text: string }[] = [
  { mark: 'T', title: 'Tables and validation', text: 'Design tables, choose data types, set a primary key and add validation rules, input masks and lookup lists.' },
  { mark: 'R', title: 'Relationships', text: 'Link tables in the Relationships window and enforce referential integrity, with the 1 and ∞ symbols you see in the exam.' },
  { mark: 'Q', title: 'Queries', text: 'Build queries in the design grid with criteria, sorting, calculated fields, totals and parameters, then check the SQL.' },
  { mark: 'F', title: 'Forms', text: 'Make a quick form or use the Form Wizard, then arrange labels, text boxes and combo boxes in Design view.' },
  { mark: 'P', title: 'Reports', text: 'Group, sort and total records with the Report Wizard, then preview the printed A4 pages.' },
  { mark: '✓', title: 'Instant feedback', text: 'Every task checks your database and tells you exactly what is right and what still needs work.' },
]

/** The ways in, which depend on whether sign-in is on in this build and on who is signed in. */
function WaysIn() {
  const s = useSignIn()
  if (!s.enabled) {
    return (
      <div className="landing-actions">
        <SiteLink href={PATHS.app} className="site-btn">
          {OPEN_SIMULATOR}
        </SiteLink>
        <SiteLink href={PATHS.lessons} className="site-btn site-btn--outline">
          {NAV_LESSONS}
        </SiteLink>
      </div>
    )
  }
  if (s.status === 'loading') {
    return (
      <p className="landing-note" role="status">
        {SIGNING_IN}
      </p>
    )
  }
  if (s.status === 'choosingGroup') return <GroupPicker />
  if (s.status === 'signedIn') {
    return (
      <>
        <div className="landing-actions">
          <SiteLink href={PATHS.progress} className="site-btn">
            {SEE_PROGRESS}
          </SiteLink>
          <SiteLink href={PATHS.app} className="site-btn site-btn--outline">
            {OPEN_SIMULATOR}
          </SiteLink>
          <button type="button" className="site-btn site-btn--outline" onClick={() => s.signOut()}>
            {SIGN_OUT_LABEL}
          </button>
        </div>
        <p className="landing-note">{signedInLabel(s.name)}</p>
      </>
    )
  }
  return (
    <>
      <div className="landing-actions">
        <button type="button" className="site-btn" onClick={() => s.signIn(PATHS.progress)}>
          {SIGN_IN_LABEL}
        </button>
        <SiteLink href={PATHS.app} className="site-btn site-btn--outline">
          {ENTER_WITHOUT_SIGNING_IN}
        </SiteLink>
      </div>
      {s.message ? (
        <p className="landing-note" role="status">
          {s.message}
        </p>
      ) : (
        <p className="landing-note">{SIGNED_OUT_SAVE_NOTE}</p>
      )}
    </>
  )
}

/** A small picture of a table in Datasheet view, drawn with HTML (decorative). */
function DatasheetPicture() {
  const rows = [
    ['1', 'Holes', 'Sachar', '2003', true],
    ['2', 'Wonder', 'Palacio', '2012', false],
    ['3', 'Skellig', 'Almond', '1998', true],
    ['4', 'Pig-Heart Boy', 'Blackman', '1997', true],
  ] as const
  return (
    <div className="landing-picture" aria-hidden="true">
      <div className="landing-sheet">
        <div className="landing-sheet-tab">Books</div>
        <table>
          <thead>
            <tr>
              <th>BookID</th>
              <th>Title</th>
              <th>Author</th>
              <th>Year</th>
              <th>On loan</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([id, title, author, year, loan]) => (
              <tr key={id}>
                <td>{id}</td>
                <td>{title}</td>
                <td>{author}</td>
                <td>{year}</td>
                <td>
                  <span className={`landing-check${loan ? ' is-on' : ''}`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="landing-query">
        <span className="landing-query-label">Criteria</span>
        <code>&gt;=2000</code>
        <span className="landing-query-label">Sort</span>
        <code>Ascending</code>
      </div>
    </div>
  )
}

export function LandingPage() {
  return (
    <SiteLayout current="home">
      <section className="landing-hero">
        <div className="site-container landing-hero-inner">
          <div>
            <span className="site-eyebrow">Edexcel iGCSE ICT · Databases</span>
            <h1>
              Practise databases,
              <br />
              <em>one step at a time.</em>
            </h1>
            <p className="site-lead landing-lead">
              Build tables, link them, ask questions with queries and present your data in forms and reports, all in your
              browser. Guided tasks check your work as you go.
            </p>
            <WaysIn />
          </div>
          <DatasheetPicture />
        </div>
      </section>

      <section className="landing-band" aria-label="At a glance">
        <ul className="site-container landing-stats">
          <li>
            <strong>5</strong>
            <span>areas of database work</span>
          </li>
          <li>
            <strong>0</strong>
            <span>things to install</span>
          </li>
          <li>
            <strong>dd/mm/yyyy</strong>
            <span>UK dates and £ currency</span>
          </li>
          <li>
            <strong>✓</strong>
            <span>checks on every task</span>
          </li>
        </ul>
      </section>

      <section className="site-section">
        <div className="site-container">
          <div className="site-section-head">
            <span className="site-eyebrow">What you can practise</span>
            <h2>Everything the database questions ask of you</h2>
            <p>The simulator works like the desktop database program you use in lessons, so what you practise here carries straight over.</p>
          </div>
          <div className="site-grid">
            {FEATURES.map((f) => (
              <article key={f.title} className="site-card">
                <span className="site-card-icon" aria-hidden="true">
                  {f.mark}
                </span>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section site-section--tight">
        <div className="site-container">
          <div className="landing-cta">
            <div>
              <h2>Not sure where to start?</h2>
              <p>The lessons page sets out each lesson in order, with a link straight into the simulator.</p>
            </div>
            <SiteLink href={PATHS.lessons} className="site-btn">
              See the lessons
            </SiteLink>
          </div>
          <blockquote className="landing-quote">Design it. Build it. Check it. Make it better.</blockquote>
        </div>
      </section>
    </SiteLayout>
  )
}
