// The lessons page (/lessons): every unit and lesson in order, each outlined, with a link that opens
// that lesson in the simulator (`/app?task=<id>`).
import { contentUnits, taskSet } from '../tasks'
import { CURRICULUM, PLANNED_TOTAL, STATUS_LABEL, type PlannedLesson, type PlannedUnit } from './curriculum'
import { outlineLessons, taskHref, type LessonOutline } from './lessons'
import { OPEN_SIMULATOR } from './messages'
import { PATHS } from './route'
import { SiteLayout } from './SiteLayout'
import { SiteLink } from './SiteLink'
import './lessons.css'

const units = outlineLessons(taskSet, contentUnits)
const total = units.reduce((n, u) => n + u.lessons.length, 0)
const anchor = (id: string) => `unit-${id.replace(/[^A-Za-z0-9_-]/g, '-')}`
const taskById = new Map(taskSet.tasks.map((t) => [t.id, t]))

function PlannedCard({ lesson, code }: { lesson: PlannedLesson; code: string }) {
  const headingId = `plan-${code.replace('.', '-')}`
  const current = (lesson.existing ?? []).flatMap((id) => {
    const t = taskById.get(id)
    return t ? [t] : []
  })
  return (
    <li className="site-card lp-card lp-plan" aria-labelledby={headingId}>
      <div className="lp-card-top">
        <span className="site-card-icon lp-num lp-code" aria-hidden="true">
          {code}
        </span>
        <span className={`lp-status lp-status--${lesson.status}`}>{STATUS_LABEL[lesson.status]}</span>
      </div>
      <h3 id={headingId}>
        <span className="lp-sr">Planned lesson {code}: </span>
        {lesson.title}
      </h3>
      <p className="lp-spec">Spec {lesson.spec.join(', ')}</p>
      <dl className="lp-parts">
        <dt>Part 1: Walkthrough</dt>
        <dd>{lesson.walkthrough}</dd>
        <dt>Part 2: On your own</dt>
        <dd>{lesson.onYourOwn}</dd>
        {lesson.theory && (
          <>
            <dt>Exam question</dt>
            <dd>{lesson.theory}</dd>
          </>
        )}
        {lesson.needs && (
          <>
            <dt>Simulator needs</dt>
            <dd>{lesson.needs}</dd>
          </>
        )}
      </dl>
      {current.length > 0 && (
        <p className="lp-current">
          Today:{' '}
          {current.map((t, i) => (
            <span key={t.id}>
              {i > 0 && ', '}
              <SiteLink href={taskHref(t.id)}>{t.title}</SiteLink>
            </span>
          ))}
        </p>
      )}
    </li>
  )
}

function PlannedUnitSection({ unit, index }: { unit: PlannedUnit; index: number }) {
  const id = `plan-${unit.id}`
  return (
    <section id={id} className="site-section site-section--tight lp-unit" aria-labelledby={`${id}-h`}>
      <div className="site-container">
        <div className="site-section-head">
          <h2 id={`${id}-h`}>
            {index + 1}. {unit.title}
          </h2>
          <p>{unit.summary}</p>
        </div>
        <ol className="lp-grid">
          {unit.lessons.map((l, i) => (
            <PlannedCard key={l.title} lesson={l} code={`${index + 1}.${i + 1}`} />
          ))}
        </ol>
      </div>
    </section>
  )
}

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
      <section className="site-section site-section--tight lp-proposal" aria-labelledby="plan-h">
        <div className="site-container">
          <span className="site-eyebrow">Draft for review</span>
          <h2 id="plan-h">Proposed structure</h2>
          <p className="site-lead lp-lead">
            {PLANNED_TOTAL} lessons in five units, following the 4IT1 specification (6.2) and the Paper 2 past papers. Each lesson
            has two parts: a walkthrough that shows every step, then a task to do on your own. Nothing below has been built yet;
            where a current lesson covers the same skill it is linked.
          </p>
          <nav className="lp-jump" aria-label="Proposed units">
            {CURRICULUM.map((u, i) => (
              <a key={u.id} className="site-btn site-btn--outline site-btn--small" href={`#plan-${u.id}`}>
                {i + 1}. {u.title}
              </a>
            ))}
          </nav>
        </div>
      </section>
      {CURRICULUM.map((u, i) => (
        <PlannedUnitSection key={u.id} unit={u} index={i} />
      ))}
      <section className="site-section site-section--tight" aria-labelledby="now-h">
        <div className="site-container">
          <span className="site-eyebrow">Available now</span>
          <h2 id="now-h">Lessons you can open today</h2>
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
