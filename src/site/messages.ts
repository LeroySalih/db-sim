// Wording for the landing, About, Lessons and Progress pages (UK English).
export const SITE_NAME = 'Database Practice'
export const SITE_TAGLINE = 'iGCSE ICT databases'
export const HOME_SITE_URL = 'https://www.mr-salih.org'
export const HOME_SITE_LABEL = 'mr-salih.org'
export const BACK_TO_HOME_SITE = 'Back to mr-salih.org'
export const NAV_HOME = 'Home'
export const NAV_LESSONS = 'Lessons'
export const NAV_ABOUT = 'About'
export const OPEN_SIMULATOR = 'Open the simulator'
export const ENTER_WITHOUT_SIGNING_IN = 'Enter without signing in'
export const SIGNED_OUT_SAVE_NOTE = 'Signed in, your work is saved to your school account. As a guest, nothing is saved on this computer: download your work before you close the page.'
export const NAV_PROGRESS = 'My progress'
export const SEE_PROGRESS = 'See your progress'
export const PROGRESS_LOADING = 'Loading your progress…'
export const PROGRESS_SIGNED_OUT = 'Sign in to see which lessons you have completed.'
export const PROGRESS_UNAVAILABLE = "Your progress couldn't be loaded, so every lesson shows as not started. Try again later."
export const PROGRESS_SAVED = 'Your progress is saved to your school account.'
export const STATUS_LABEL = { done: 'Completed', started: 'Started', notStarted: 'Not started' } as const
export const progressSummary = (done: number, total: number) => `You have completed ${done} of ${total} lessons.`
export const unitSummary = (done: number, total: number) => `${done} of ${total} completed`
