// The frame around the landing, About and Lessons pages: a header with the site name and navigation,
// the page, and a footer that links back to www.mr-salih.org. Layout and type follow mr-salih.org
// (serif display headings, pill buttons, wide sections); the colours are Database Practice's own.
import { SchoolNotices } from '../auth/SchoolNotices'
import '@fontsource-variable/inter'
import '@fontsource-variable/fraunces'
import { useEffect, type ReactNode } from 'react'
import { useSignIn } from '../auth/react'
import { SiteLink } from './SiteLink'
import { BUILD_DATE, updatedLabel } from './buildDate'
import { PATHS } from './route'
import {
  BACK_TO_HOME_SITE, HOME_SITE_LABEL, HOME_SITE_URL, NAV_ABOUT, NAV_HOME, NAV_LESSONS, NAV_PROGRESS, OPEN_SIMULATOR, SITE_NAME, SITE_TAGLINE,
} from './messages'
import './site.css'

export type SitePage = 'home' | 'about' | 'lessons' | 'progress'

const NAV: { page: SitePage; href: string; label: string }[] = [
  { page: 'home', href: PATHS.home, label: NAV_HOME },
  { page: 'lessons', href: PATHS.lessons, label: NAV_LESSONS },
  { page: 'about', href: PATHS.about, label: NAV_ABOUT },
]
/** Shown after Lessons while someone is signed in. */
const PROGRESS_NAV = { page: 'progress' as const, href: PATHS.progress, label: NAV_PROGRESS }

/** The database mark: a small table grid, drawn in the accent colour. */
export function SiteMark() {
  return (
    <svg className="site-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect x="2" y="4" width="28" height="24" rx="5" fill="currentColor" />
      <path d="M2 12h28M2 20h28M12 12v16" stroke="var(--site-surface)" strokeWidth="2" fill="none" />
    </svg>
  )
}

export function SiteLayout({ current, title, children }: { current: SitePage; title?: string; children: ReactNode }) {
  const signedIn = useSignIn().status === 'signedIn'
  const nav = signedIn ? [NAV[0], NAV[1], PROGRESS_NAV, NAV[2]] : NAV
  useEffect(() => {
    document.title = title ? `${title} · ${SITE_NAME}` : SITE_NAME
  }, [title])
  return (
    <div className="site">
      <a className="site-skip" href="#site-main">
        Skip to content
      </a>
      <header className="site-header">
        <div className="site-container site-header-inner">
          <SiteLink href={PATHS.home} className="site-brand">
            <SiteMark />
            <span>
              <span className="site-brand-name">{SITE_NAME}</span>
              <span className="site-brand-tag">{SITE_TAGLINE}</span>
            </span>
          </SiteLink>
          <nav className="site-nav" aria-label="Site">
            {nav.map((n) => (
              <SiteLink key={n.page} href={n.href} aria-current={n.page === current ? 'page' : undefined}>
                {n.label}
              </SiteLink>
            ))}
            <a href={HOME_SITE_URL}>{HOME_SITE_LABEL}</a>
          </nav>
          <SiteLink href={PATHS.app} className="site-btn site-btn--small site-header-cta">
            {OPEN_SIMULATOR}
          </SiteLink>
        </div>
      </header>
      <SchoolNotices />
      <main id="site-main" className="site-main">
        {children}
      </main>
      <footer className="site-footer">
        <div className="site-container">
          <div className="site-footer-top">
            <div className="site-footer-brand">
              <SiteMark />
              <div>
                <p className="site-footer-name">{SITE_NAME}</p>
                <p className="site-footer-tag">Practice for Edexcel iGCSE ICT databases</p>
              </div>
            </div>
            <ul className="site-footer-cols">
              <li>
                <strong>Build</strong>
                <span>Tables and relationships</span>
              </li>
              <li>
                <strong>Ask</strong>
                <span>Queries and criteria</span>
              </li>
              <li>
                <strong>Present</strong>
                <span>Forms and reports</span>
              </li>
            </ul>
          </div>
          <div className="site-footer-bottom">
            <nav className="site-footer-nav" aria-label="Footer">
              <SiteLink href={PATHS.home}>{NAV_HOME}</SiteLink>
              <SiteLink href={PATHS.lessons}>{NAV_LESSONS}</SiteLink>
              <SiteLink href={PATHS.about}>{NAV_ABOUT}</SiteLink>
              <SiteLink href={PATHS.app}>{OPEN_SIMULATOR}</SiteLink>
            </nav>
            <a className="site-footer-home" href={HOME_SITE_URL}>
              ← {BACK_TO_HOME_SITE}
            </a>
            {updatedLabel(BUILD_DATE) && <p className="site-footer-updated">{updatedLabel(BUILD_DATE)}</p>}
          </div>
        </div>
      </footer>
    </div>
  )
}
