// The lesson text in the task sidebar (Plan 5), in a collapsible section above the instructions.
//
// SAFETY: this is the ONLY place in the app that uses dangerouslySetInnerHTML. The stored lesson text
// was sanitised when it was written, but it is never trusted: it is sanitised again here, on every
// render, with the same allow-list (src/content/sanitize.ts). If the sanitiser refuses the text,
// nothing is shown. Only after sanitising are `lesson-assets/…` picture addresses (the only relative
// addresses the sanitiser accepts) given the site's base path; any other picture address that is not
// a data: image the sanitiser accepted is removed, so no address reaches the page unchecked.
import { useEffect, useId, useMemo, useState } from 'react'
import { sanitizeLessonHtml } from '../../content/sanitize'
import type { TaskDef, TaskSet } from '../../tasks/types'

// Drafted wording (docs/superpowers/plans/ui-wording-for-review.md, "Lessons in the app").
export const TEXT_NOT_SHOWN = "This lesson's text could not be shown."
export const renderProblem = (task: TaskDef, reason: string) => `${task.id} (${task.title}): the text could not be shown: ${reason}`

// Lessons the pupil has collapsed, remembered for this page session only (never stored).
const collapsedLessons = new Set<string>()

/** Forgets which lessons were collapsed (tests). */
export function forgetLessonPanelState() {
  collapsedLessons.clear()
}

const ASSET_SRC = /^lesson-assets\/[A-Za-z0-9][A-Za-z0-9._-]*$/
const DATA_SRC = /^data:image\/(?:png|jpeg|gif|webp);base64,/

/**
 * The base path for pictures: the configured one, unless it could point somewhere other than this site's
 * own folders or an http(s) address (`//host`, `javascript:`, `data:` …), in which case "/". Ends with "/".
 */
export function safeBase(base: string | undefined): string {
  const b = typeof base === 'string' && base !== '' ? base : '/'
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(b)
  // oxlint-disable-next-line no-control-regex -- control characters are exactly what is refused here
  if (b.startsWith('//') || b.startsWith('\\') || /[\u0000-\u001f\s\\]/.test(b) || (scheme && !/^https?$/i.test(scheme[1]))) return '/'
  return b.endsWith('/') ? b : `${b}/`
}

/** The sanitised HTML with picture addresses resolved against the base path and lazy loading. */
function resolvePictures(html: string, base: string): string {
  if (!html.includes('<img')) return html
  const tpl = document.createElement('template') // inert: nothing here loads or runs
  tpl.innerHTML = html
  for (const img of Array.from(tpl.content.querySelectorAll('img'))) {
    const src = img.getAttribute('src') ?? ''
    if (ASSET_SRC.test(src) && !src.includes('..')) img.setAttribute('src', `${base}${src}`)
    else if (!DATA_SRC.test(src)) {
      img.remove()
      continue
    }
    img.setAttribute('loading', 'lazy')
  }
  return tpl.innerHTML
}

/** The lesson's text, sanitised again now: '' when there is none; `error` when the sanitiser refuses it. */
function lessonHtml(task: TaskDef, base: string): { html: string; error?: string } {
  const raw = task.lesson?.bodyHtml ?? ''
  if (raw.trim() === '') return { html: '' }
  const clean = sanitizeLessonHtml(raw, { window })
  if (clean.error) return { html: '', error: clean.error }
  return { html: clean.html.trim() === '' ? '' : resolvePictures(clean.html, base) }
}

// Development only: which lessons' text the sanitiser refuses at render time (for the banner), once per set.
const renderProblemsBySet = new WeakMap<TaskSet, string[]>()
export function lessonRenderProblems(taskSet: TaskSet): string[] {
  let found = renderProblemsBySet.get(taskSet)
  if (!found) {
    found = taskSet.tasks.flatMap((t) => {
      if (!t.lesson) return []
      const r = lessonHtml(t, '/')
      return r.error ? [renderProblem(t, r.error)] : []
    })
    renderProblemsBySet.set(taskSet, found)
  }
  return found
}

export function LessonPanel({ task }: { task: TaskDef }) {
  const base = safeBase(import.meta.env.BASE_URL)
  const { html, error } = useMemo(() => lessonHtml(task, base), [task, base])
  const [expanded, setExpanded] = useState(() => !collapsedLessons.has(task.id))
  const bodyId = useId()
  useEffect(() => {
    if (error && import.meta.env.DEV) console.warn(`The text of ${task.id} was not shown: ${error}`)
  }, [error, task.id])
  if (error) {
    return <p className="ts-lesson-missing">{TEXT_NOT_SHOWN}</p>
  }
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
