// Placeholder: the lessons overview (each lesson with a link that opens it in the simulator) is being
// built separately and replaces this file.
import { SiteLayout } from './SiteLayout'
import { SiteLink } from './SiteLink'
import { PATHS } from './route'
import { OPEN_SIMULATOR } from './messages'

export function LessonsPage() {
  return (
    <SiteLayout current="lessons" title="Lessons">
      <section className="site-section">
        <div className="site-container">
          <span className="site-eyebrow">Lessons</span>
          <h1>Lessons</h1>
          <p className="site-lead" style={{ marginTop: 20 }}>
            The lesson list is coming soon. For now, open the simulator and choose a task from the task list.
          </p>
          <p style={{ marginTop: 28 }}>
            <SiteLink href={PATHS.app} className="site-btn">
              {OPEN_SIMULATOR}
            </SiteLink>
          </p>
        </div>
      </section>
    </SiteLayout>
  )
}
