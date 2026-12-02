// The lesson text in the task sidebar (Plan 5), in a collapsible section above the instructions.
//
// SAFETY: this is the ONLY place in the app that uses dangerouslySetInnerHTML. The stored lesson text
// was sanitised when it was written, but it is never trusted: it is sanitised again here, on every
// render, with the same allow-list (src/content/sanitize.ts). If the sanitiser refuses the text,
// nothing is shown. Only after sanitising are `lesson-assets/…` picture addresses (the only relative
// addresses the sanitiser accepts) given the site's base path; any other picture address that is not
// a data: image the sanitiser accepted is removed, so no address reaches the page unchecked.
import { useId, useMemo, useState } from 'react'
import { sanitizeLessonHtml } from '../../content/sanitize'
import type { TaskDef } from '../../tasks/types'

// Lessons the pupil has collapsed, remembered for this page session only (never stored).
const collapsedLessons = new Set<string>()

/** Forgets which lessons were collapsed (tests). */
export function forgetLessonPanelState() {
  collapsedLessons.clear()
}

const ASSET_SRC = /^lesson-assets\/[A-Za-z0-9][A-Za-z0-9._-]*$/
const DATA_SRC = /^data:image\/(?:png|jpeg|gif|webp);base64,/

/** The sanitised HTML with picture addresses resolved against the base path and lazy loading. */
function resolvePictures(html: string, base: string): string {
  if (!html.includes('<img')) return html
  const tpl = document.createElement('template') // inert: nothing here loads or runs
  tpl.innerHTML = html
  for (const img of Array.from(tpl.content.querySelectorAll('img'))) {
    const src = img.getAttribute('src') ?? ''
    if (ASSET_SRC.test(src) && !src.includes('..')) img.setAttribute('src', `${base.endsWith('/') ? base : `${base}/`}${src}`)
    else if (!DATA_SRC.test(src)) {
      img.remove()
      continue
    }
    img.setAttribute('loading', 'lazy')
  }
  return tpl.innerHTML
}

/** The lesson's text, sanitised again now; '' when there is none or the sanitiser refuses it. */
function lessonHtml(task: TaskDef, base: string): string {
  const raw = task.lesson?.bodyHtml ?? ''
  if (raw.trim() === '') return ''
  const clean = sanitizeLessonHtml(raw, { window })
  if (clean.error) {
    if (import.meta.env.DEV) console.warn(`The text of ${task.id} was not shown: ${clean.error}`)
    return ''
  }
  return clean.html.trim() === '' ? '' : resolvePictures(clean.html, base)
}

export function LessonPanel({ task }: { task: TaskDef }) {
  const base = import.meta.env.BASE_URL
  const html = useMemo(() => lessonHtml(task, base), [task, base])
  const [expanded, setExpanded] = useState(() => !collapsedLessons.has(task.id))
  const bodyId = useId()
  if (!html) return null

  const toggle = () => {
    const next = !expanded
    if (next) collapsedLessons.delete(task.id)
    else collapsedLessons.add(task.id)
    setExpanded(next)
  }
  return (
    <div className="ts-lesson">
      <button type="button" className="ts-lesson-toggle" aria-expanded={expanded} aria-controls={bodyId} onClick={toggle}>
        <span className="ts-lesson-chevron" aria-hidden="true">
          {expanded ? '▾' : '▸'}
        </span>
        Lesson
      </button>
      <div id={bodyId} className="lesson-body" hidden={!expanded} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  )
}
