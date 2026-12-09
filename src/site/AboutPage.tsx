// About Database Practice: who it is for, how it works, what happens to pupils' work, and who made it.
import { SiteLayout } from './SiteLayout'
import { SiteLink } from './SiteLink'
import { PATHS } from './route'
import { HOME_SITE_URL, OPEN_SIMULATOR } from './messages'
import './about.css'

export function AboutPage() {
  return (
    <SiteLayout current="about" title="About">
      <section className="about-hero">
        <div className="site-container">
          <span className="site-eyebrow">About</span>
          <h1>A safe place to practise databases</h1>
          <p className="site-lead about-lead">
            Database Practice is a free practice site for pupils studying Edexcel iGCSE ICT. It works like a desktop database
            program, so you can rehearse the skills the course examines anywhere, on any computer with a web browser.
          </p>
        </div>
      </section>

      <section className="site-section">
        <div className="site-container site-grid site-grid--2">
          <article className="site-card">
            <h2 className="about-card-title">Who it is for</h2>
            <p>
              Pupils preparing for the database parts of iGCSE ICT, and the teachers who set their work. Each lesson builds on
              the last, from entering records to building reports, and every task checks your database and tells you what to
              fix.
            </p>
          </article>
          <article className="site-card">
            <h2 className="about-card-title">How it works</h2>
            <p>
              Everything runs in your browser: there is nothing to install and no software licence to buy. Tables, queries,
              forms and reports behave as they do in the real program, with UK dates (dd/mm/yyyy) and £ currency.
            </p>
          </article>
          <article className="site-card">
            <h2 className="about-card-title">Your work</h2>
            <p>
              Signed in, your work is saved to your school account, so it is there on any computer. As a guest, nothing is
              saved on the computer you use: use More → Export progress to download your work before you close the page, and
              Import progress to carry on later.
            </p>
          </article>
          <article className="site-card">
            <h2 className="about-card-title">Signing in</h2>
            <p>
              Signing in with your school account is optional. Your work is then kept for you on a server in Saudi Arabia,
              under your school's agreement, keyed on your account's id and class ids only. Your name is shown to you but
              never stored. Your teacher and your school can download your work.
            </p>
          </article>
        </div>
      </section>

      <section className="site-section site-section--tight">
        <div className="site-container">
          <div className="about-maker">
            <div>
              <span className="site-eyebrow">Made by</span>
              <h2>Mr Salih</h2>
              <p>
                Teacher of Technology: Design &amp; Technology, Computer Science and ICT. Database Practice is one of the tools
                built for his pupils.
              </p>
            </div>
            <div className="about-maker-actions">
              <a className="site-btn" href={HOME_SITE_URL}>
                Visit mr-salih.org
              </a>
              <SiteLink href={PATHS.app} className="site-btn site-btn--outline">
                {OPEN_SIMULATOR}
              </SiteLink>
            </div>
          </div>
          <p className="about-small">
            Database Practice is an independent teaching tool. It is not made or endorsed by any software company or exam board.
          </p>
        </div>
      </section>
    </SiteLayout>
  )
}
