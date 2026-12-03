// The lessons page (/lessons): every unit and lesson in order, each outlined, with a link that opens
// that lesson in the simulator (`/app?task=<id>`).
import { contentUnits, taskSet } from '../tasks'
import { outlineLessons, type LessonOutline } from './lessons'
import { OPEN_SIMULATOR } from './messages'
import { PATHS } from './route'
import { SiteLayout } from './SiteLayout'
import { SiteLink } from './SiteLink'
import './lessons.css'

const units = outlineLessons(taskSet, contentUnits)
const total = units.reduce((n, u) => n + u.lessons.length, 0)
const anchor = (id: string) => `unit-${id.replace(/[^A-Za-z0-9_-]/g, '-')}`

function LessonCard({ lesson }: { lesson: LessonOutline }) {
  const headingId = `lesson-${lesson.number}`
  return (
    <li className="site-card lp-card" aria-labelledby={headingId}>
      <div className="lp-card-top">
        <span className="site-card-icon lp-num" aria-hidden="true">
          {lesson.number}
        </span>
        <span className="lp-skill">{lesson.skill}</span>
      </div>
      <h3 id={headingId}>
        <span className="lp-sr">Lesson {lesson.number}: </span>
        {lesson.title}
      </h3>
      <p className="lp-summary">{lesson.summary}</p>
      <SiteLink className="site-btn site-btn--small lp-open" href={lesson.href} aria-label={`Start lesson ${lesson.number}: ${lesson.title}`}>
        Start lesson
      </SiteLink>
    </li>
  )
}

export function LessonsPage() {
  return (
    <SiteLayout current="lessons" title="Lessons">
      <section className="site-section lp-intro">
        <div className="site-container">
          <span className="site-eyebrow">Lessons</span>
          <h1>Practise databases, one skill at a time</h1>
          <p className="site-lead lp-lead">
            {total} lessons for iGCSE ICT, from entering records to building reports. Each one opens the simulator with its own
            database, gives you hints when you need them and tells you when you've got it right.
          </p>
          {units.length > 1 && (
            <nav className="lp-jump" aria-label="Units">
              {units.map((u) => (
                <a key={u.id} className="site-btn site-btn--outline site-btn--small" href={`#${anchor(u.id)}`}>
                  {u.title}
                </a>
              ))}
            </nav>
          )}
        </div>
      </section>
      {units.map((u) => (
        <section key={u.id} id={anchor(u.id)} className="site-section site-section--tight lp-unit" aria-labelledby={`${anchor(u.id)}-h`}>
          <div className="site-container">
            <div className="site-section-head">
              <h2 id={`${anchor(u.id)}-h`}>{u.title}</h2>
              {u.summary && <p>{u.summary}</p>}
            </div>
            <ol className="lp-grid">
              {u.lessons.map((l) => (
                <LessonCard key={l.id} lesson={l} />
              ))}
            </ol>
          </div>
        </section>
      ))}
      <section className="site-section site-section--tight">
        <div className="site-container lp-free">
          <h2>Just want to explore?</h2>
          <p className="site-lead">Open the simulator and carry on where you left off.</p>
          <SiteLink href={PATHS.app} className="site-btn">
            {OPEN_SIMULATOR}
          </SiteLink>
        </div>
      </section>
    </SiteLayout>
  )
}
