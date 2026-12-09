// @vitest-environment jsdom
// Plan 5 Task 5: lessons in the task sidebar: unit headings, the lesson text (sanitised again when
// shown), the success criteria checklist, self-check ticks (saved), and the dev-only content banner.
// The content is built in memory and passed to buildTaskSet (no files in content/ are used).
import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { IDBFactory } from 'fake-indexeddb'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildTaskSet, loadContent } from '../../src/content/load'
import { SANITIZE_LIMITS } from '../../src/content/sanitize'
import { buildExport, createMemoryStore, MAX_IMPORT_CHARS, REASON_TOO_LARGE, type SavedTask, type Store } from '../../src/storage'
import { openIdbStore } from '../../src/storage/idb'
import { builtInTaskSet } from '../../src/tasks'
import { startWorkspace } from '../../src/tasks/snapshot'
import type { TaskDef, TaskSet } from '../../src/tasks/types'
import { forgetLessonPanelState, LessonPanel } from '../../src/ui/tasks/LessonPanel'
import { TaskApp } from '../../src/ui/tasks/TaskApp'
import { TaskProvider } from '../../src/ui/tasks/TaskProvider'
import type { Workspace } from '../../src/workspace/types'

type User = ReturnType<typeof userEvent.setup>
type Json = Record<string, unknown>

// ---- content ------------------------------------------------------------------------------------

const GOOD_BODY =
  '<h3>Keys</h3><p>A <strong>primary key</strong> is <em>unique</em>.</p>' +
  '<ul><li>One</li><li>Two</li></ul>' +
  '<div class="lesson-tip">Tip text</div>' +
  '<p><img src="lesson-assets/3f2a9c1d-design-view.png" alt="Design view" width="200"></p>' +
  '<p><a href="https://example.com/keys">Read more</a></p>'

/** Smuggled into a content file by hand (the store would have refused it): removed when shown. */
const SMUGGLED =
  '<script>window.__pwned = 1</script>' +
  '<img src="x" onerror="window.__pwned = 2" alt="bad image">' +
  '<p onclick="window.__pwned = 3">Click text</p>' +
  '<a href="javascript:window.__pwned=4">Bad link</a>' +
  '<img src="https://evil.example/track.png" alt="tracker">' +
  '<iframe src="https://evil.example"></iframe>'

const criteria = [
  { id: 'loan-key', text: 'tblLoans has LoanID as its primary key.', checks: [{ id: 'pk', kind: 'primaryKey', table: 'tblLoans', fields: ['LoanID'] }] },
  {
    id: 'rule', text: 'Only prices from £0 to £50 can be entered.',
    checks: [{ id: 'r', kind: 'validationRule', table: 'tblBooks', field: 'Price', shouldPass: ['0', '10', '50'], shouldFail: ['-1', '50.01'] }],
  },
  {
    id: 'text', text: 'The validation text says what is allowed.',
    checks: [{ id: 't', kind: 'field', table: 'tblBooks', field: 'Price', expect: { validationText: 'Price must be between £0 and £50' } }],
  },
  { id: 'explain', text: 'I can explain why LoanID is a good key.', selfCheck: true },
]

const mixedLesson = (bodyHtml = GOOD_BODY): Json => ({
  id: 'keys-and-rules', unitId: 'basics', title: 'Keys and rules', order: 1, status: 'published', revision: 1,
  bodyHtml, hints: ['Open tblLoans in Design view.'],
  exercise: { start: { scenario: 'library', relationships: true, withoutKeys: ['tblLoans'] }, successCriteria: criteria },
})

const protoLesson = (): Json => ({
  id: 'tostring', unitId: 'proto', title: 'Prices', order: 1, status: 'published', revision: 1, bodyHtml: '', hints: [],
  exercise: { start: { scenario: 'library', relationships: true }, successCriteria: [criteria[2]] },
})

const units = {
  '/content/units/basics/unit.json': { id: 'basics', title: 'Keys & rules', order: 1, status: 'published', revision: 1 },
  '/content/units/proto/unit.json': { id: 'proto', title: 'constructor __proto__ toString', order: 2, status: 'published', revision: 1 },
}

function makeSet(extra: Record<string, unknown> = {}, body?: string): TaskSet {
  return buildTaskSet(
    builtInTaskSet,
    loadContent({
      ...units,
      '/content/units/basics/lessons/keys-and-rules.json': mixedLesson(body),
      '/content/units/proto/lessons/tostring.json': protoLesson(),
      ...extra,
    }),
  )
}

const LESSON = 'lesson:keys-and-rules'
const lessonTask = (ts: TaskSet) => ts.tasks.find((t) => t.id === LESSON)!

// ---- mounting -----------------------------------------------------------------------------------

async function seed(store: Store, ts: TaskSet, taskId: string, workspace: Workspace, extra: Partial<SavedTask> = {}) {
  await store.saveTask({ taskId, workspace, hintsShown: 0, passed: false, lastModified: '2026-12-01T10:00:00.000Z', ...extra })
  await store.saveMeta({ currentTaskId: taskId, events: [], taskSetId: ts.id, taskSetVersion: ts.version })
}

async function mount(ts: TaskSet, store: Store) {
  const user = userEvent.setup()
  const r = render(
    <TaskProvider taskSet={ts} store={store}>
      <TaskApp />
    </TaskProvider>,
  )
  const aside = await screen.findByRole('complementary', { name: 'Task sidebar' })
  await waitFor(() => expect(aside.querySelector('.ts')).not.toBeNull())
  return { user, ...r }
}

const sidebar = () => screen.getByRole('complementary', { name: 'Task sidebar' })
const sb = () => within(sidebar())
const taskButton = (n: number) => sb().getByRole('button', { name: new RegExp(`^Task ${n}: `) })

async function selectTask(user: User, n: number, total: number) {
  await user.click(taskButton(n))
  await sb().findByText(`Task ${n} of ${total}`)
}

const criteriaList = () => sb().getByRole('list', { name: 'Success criteria' })
/** The visually hidden status of the criterion with this text. */
function statusOf(text: string): string {
  const item = within(criteriaList())
    .getAllByRole('listitem')
    .find((li) => li.textContent?.includes(text))
  if (!item) throw new Error(`no criterion "${text}"`)
  return item.querySelector('.ts-sr-only')?.textContent ?? ''
}
const CHECKED = ['tblLoans has LoanID as its primary key.', 'Only prices from £0 to £50 can be entered.', 'The validation text says what is allowed.']

beforeEach(() => {
  try {
    localStorage.clear()
  } catch {
    /* ignore */
  }
  forgetLessonPanelState()
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  delete (window as { __pwned?: unknown }).__pwned
})

// ---- LessonPanel ----------------------------------------------------------------------------------

describe('LessonPanel', () => {
  const panelTask = (bodyHtml: string): TaskDef => {
    const t = lessonTask(makeSet())
    return { ...t, lesson: { ...t.lesson!, bodyHtml } }
  }

  it('renders the allowed HTML inside div.lesson-body, expanded by default', () => {
    const { container } = render(<LessonPanel task={panelTask(GOOD_BODY)} />)
    const toggle = screen.getByRole('button', { name: 'Lesson' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const body = container.querySelector('div.lesson-body')!
    expect(body).toBeVisible()
    expect(toggle).toHaveAttribute('aria-controls', body.id)
    expect(within(body as HTMLElement).getByRole('heading', { name: 'Keys' })).toBeInTheDocument()
    expect(body.querySelector('strong')?.textContent).toBe('primary key')
    expect(body.querySelectorAll('li')).toHaveLength(2)
    expect(body.querySelector('div.lesson-tip')?.textContent).toBe('Tip text')
    const link = within(body as HTMLElement).getByRole('link', { name: 'Read more' })
    expect(link).toHaveAttribute('href', 'https://example.com/keys')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('resolves lesson-assets images against the base URL and loads them lazily', () => {
    const { container, unmount } = render(<LessonPanel task={panelTask(GOOD_BODY)} />)
    const img = screen.getByRole('img', { name: 'Design view' })
    expect(img).toHaveAttribute('src', '/lesson-assets/3f2a9c1d-design-view.png')
    expect(img).toHaveAttribute('loading', 'lazy')
    expect(img).toHaveAttribute('width', '200')
    expect(container.querySelectorAll('img')).toHaveLength(1)
    unmount()
    vi.stubEnv('BASE_URL', '/practice/')
    render(<LessonPanel task={panelTask(GOOD_BODY)} />)
    expect(screen.getByRole('img', { name: 'Design view' })).toHaveAttribute('src', '/practice/lesson-assets/3f2a9c1d-design-view.png')
  })

  it('a small data: image is kept as it is', () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    render(<LessonPanel task={panelTask(`<p><img src="${png}" alt="dot"></p>`)} />)
    expect(screen.getByRole('img', { name: 'dot' })).toHaveAttribute('src', png)
  })

  it('render sanitises again: a script, event handlers, javascript: links, external images and iframes smuggled into a content file are removed', async () => {
    const ts = makeSet({}, `<p>Before</p>${SMUGGLED}<p>After</p>`)
    // The loader does not sanitise: the raw text reaches the task, and only the panel cleans it.
    expect(lessonTask(ts).lesson!.bodyHtml).toContain('<script>')
    const { container } = render(<LessonPanel task={lessonTask(ts)} />)
    const body = container.querySelector('div.lesson-body')!
    expect(body.textContent).toContain('Before')
    expect(body.textContent).toContain('After')
    expect(body.textContent).toContain('Click text')
    expect(body.innerHTML).not.toMatch(/<script|onerror|onclick|javascript:|<iframe|evil\.example/i)
    expect(body.querySelectorAll('img')).toHaveLength(0)
    expect(within(body as HTMLElement).getByText('Bad link')).not.toHaveAttribute('href')
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20))
    })
    expect((window as { __pwned?: unknown }).__pwned).toBeUndefined()
  })

  it('collapses and expands by keyboard; the body is hidden, not announced, while collapsed', async () => {
    const user = userEvent.setup()
    const { container } = render(<LessonPanel task={panelTask(GOOD_BODY)} />)
    const toggle = screen.getByRole('button', { name: 'Lesson' })
    toggle.focus()
    await user.keyboard('{Enter}')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(container.querySelector('div.lesson-body')).not.toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Keys' })).toBeNull()
    await user.keyboard(' ')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(container.querySelector('div.lesson-body')).toBeVisible()
  })

  it('the collapsed state is remembered for that lesson in this page session only', async () => {
    const user = userEvent.setup()
    const task = panelTask(GOOD_BODY)
    const r1 = render(<LessonPanel task={task} />)
    await user.click(screen.getByRole('button', { name: 'Lesson' }))
    r1.unmount()
    const r2 = render(<LessonPanel task={task} />)
    expect(screen.getByRole('button', { name: 'Lesson' })).toHaveAttribute('aria-expanded', 'false')
    r2.unmount()
    // Another lesson starts expanded; nothing is written to localStorage.
    render(<LessonPanel task={{ ...task, id: 'lesson:other' }} />)
    expect(screen.getByRole('button', { name: 'Lesson' })).toHaveAttribute('aria-expanded', 'true')
    expect(localStorage.length).toBe(0)
  })

  it('a lesson with an empty body (or only whitespace) shows nothing', () => {
    for (const body of ['', '   ']) {
      const { container, unmount } = render(<LessonPanel task={panelTask(body)} />)
      expect(container).toBeEmptyDOMElement()
      unmount()
    }
  })

  it('a task without a lesson shows nothing', () => {
    const { container } = render(<LessonPanel task={builtInTaskSet.tasks[0]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('text the sanitiser refuses shows a neutral line (no HTML) and warns in development', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { container } = render(<LessonPanel task={panelTask('<br>'.repeat(SANITIZE_LIMITS.maxTags + 1))} />)
    expect(container.innerHTML).toBe('<p class="ts-lesson-missing">This lesson\'s text could not be shown.</p>')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('lesson:keys-and-rules'))
  })
})

// ---- the sidebar ---------------------------------------------------------------------------------

describe('lessons in the task sidebar', () => {
  it('unit headings group the task list: "Guided practice" first, then the units in order', async () => {
    const ts = makeSet()
    await mount(ts, createMemoryStore(true))
    const list = sb().getByRole('group', { name: 'Tasks' })
    const groups = within(list).getAllByRole('group')
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['Guided practice', 'Keys & rules', 'constructor __proto__ toString'])
    expect(within(groups[0]).getAllByRole('button')).toHaveLength(19)
    expect(within(groups[1]).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Task 20: Keys and rules'])
    expect(within(groups[2]).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Task 21: Prices'])
    expect(groups[1]).toHaveTextContent('Keys & rules')
    expect(sb().getByText('Task 1 of 21')).toBeInTheDocument()
    expect(sb().getByText('0 of 21 done')).toBeInTheDocument()
  })

  it('Up/Down/Home/End move between tasks across unit headings', async () => {
    const ts = makeSet()
    const { user } = await mount(ts, createMemoryStore(true))
    taskButton(19).focus()
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(taskButton(20))
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(taskButton(21))
    await user.keyboard('{ArrowDown}') // stays on the last
    expect(document.activeElement).toBe(taskButton(21))
    await user.keyboard('{ArrowUp}{ArrowUp}')
    expect(document.activeElement).toBe(taskButton(19))
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(taskButton(21))
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(taskButton(1))
    await user.keyboard('{End}{Enter}')
    await sb().findByText('Task 21 of 21')
    await waitFor(() => expect(document.activeElement).toBe(taskButton(21)))
  })

  it('a lesson shows its title, body panel, criteria (not checked yet) and hints; no plain instructions', async () => {
    const ts = makeSet()
    const { user } = await mount(ts, createMemoryStore(true))
    await selectTask(user, 20, 21)
    expect(sb().getByRole('heading', { name: 'Keys and rules', level: 2 })).toBeInTheDocument()
    const toggle = sb().getByRole('button', { name: 'Lesson' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(sb().getByRole('heading', { name: 'Keys' })).toBeInTheDocument()
    // The panel comes before the criteria.
    expect(toggle.compareDocumentPosition(criteriaList()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    for (const text of CHECKED) expect(statusOf(text)).toBe('not checked yet')
    const items = within(criteriaList()).getAllByRole('listitem')
    expect(items).toHaveLength(4)
    expect(items[0]).toHaveTextContent('–')
    const tick = sb().getByRole('checkbox', { name: 'I can explain why LoanID is a good key.' })
    expect(tick).not.toBeChecked()
    await user.click(sb().getByRole('button', { name: 'Hint' }))
    expect(sidebar()).toHaveTextContent('Open tblLoans in Design view.')
  })

  it('after Check each criterion shows passed, not passed or couldn\'t be checked; switching task resets them', async () => {
    const ts = makeSet()
    const store = createMemoryStore(true)
    const ws = startWorkspace(lessonTask(ts))
    const price = ws.model.tables.find((t) => t.name === 'tblBooks')!.fields.find((f) => f.name === 'Price')!
    price.validationRule = '>>>' // cannot be checked
    price.validationText = 'Price must be between £0 and £50' // passes
    await seed(store, ts, LESSON, ws) // tblLoans has no key: fails
    const { user } = await mount(ts, store)
    expect(sb().getByText('Task 20 of 21')).toBeInTheDocument()
    await user.click(sb().getByRole('button', { name: 'Check' }))
    await sb().findByRole('list', { name: 'Check results' })
    await waitFor(() => expect(statusOf(CHECKED[0])).toBe('not passed'))
    expect(statusOf(CHECKED[1])).toBe("couldn't be checked")
    expect(statusOf(CHECKED[2])).toBe('passed')
    const items = within(criteriaList()).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('✗')
    expect(items[1]).toHaveTextContent('?')
    expect(items[2]).toHaveTextContent('✓')
    // Self-check criteria are not counted: the task is not passed.
    expect(taskButton(20)).not.toHaveAccessibleName(/done/)

    await selectTask(user, 1, 21)
    expect(sb().queryByRole('list', { name: 'Success criteria' })).toBeNull()
    await selectTask(user, 20, 21)
    for (const text of CHECKED) expect(statusOf(text)).toBe('not checked yet')
  })

  it('all checked criteria passing passes the lesson task even with the self-check unticked', async () => {
    const ts = makeSet()
    const store = createMemoryStore(true)
    const ws = startWorkspace(lessonTask(ts))
    ws.model.tables.find((t) => t.name === 'tblLoans')!.primaryKey = ['LoanID']
    const price = ws.model.tables.find((t) => t.name === 'tblBooks')!.fields.find((f) => f.name === 'Price')!
    price.validationRule = 'Between 0 And 50'
    price.validationText = 'Price must be between £0 and £50'
    await seed(store, ts, LESSON, ws)
    const { user } = await mount(ts, store)
    await user.click(sb().getByRole('button', { name: 'Check' }))
    expect(await sb().findByText('All checks passed ✓')).toBeInTheDocument()
    for (const text of CHECKED) expect(statusOf(text)).toBe('passed')
    expect(taskButton(20)).toHaveAccessibleName(/done$/)
  })

  it('a self-check tick is saved and survives a task switch and a reload (IndexedDB)', async () => {
    const ts = makeSet()
    const store = await openIdbStore()
    expect(store.available).toBe(true)
    await seed(store, ts, LESSON, startWorkspace(lessonTask(ts)))
    const { user, unmount } = await mount(ts, store)
    const name = 'I can explain why LoanID is a good key.'
    await user.click(sb().getByRole('checkbox', { name }))
    expect(sb().getByRole('checkbox', { name })).toBeChecked()
    await waitFor(async () => expect((await store.load())?.tasks[LESSON]?.selfChecks).toEqual(['explain']), { timeout: 3000 })
    await selectTask(user, 1, 21)
    await selectTask(user, 20, 21)
    expect(sb().getByRole('checkbox', { name })).toBeChecked()
    unmount()

    const again = await openIdbStore()
    const { user: user2, unmount: unmount2 } = await mount(ts, again)
    expect(sb().getByText('Task 20 of 21')).toBeInTheDocument()
    expect(sb().getByRole('checkbox', { name })).toBeChecked()
    // Unticking is saved too.
    await user2.click(sb().getByRole('checkbox', { name }))
    await waitFor(async () => expect((await again.load())?.tasks[LESSON]?.selfChecks ?? []).toEqual([]), { timeout: 3000 })
    unmount2()
  })

  it('progress for a lesson is kept when the lesson text changes (new task-set version, same id)', async () => {
    const ts = makeSet()
    const store = createMemoryStore(true)
    await seed(store, ts, LESSON, startWorkspace(lessonTask(ts)), { hintsShown: 1, selfChecks: ['explain'] })
    const edited = makeSet({}, '<p>New text</p>')
    expect(edited.version).not.toBe(ts.version)
    await mount(edited, store)
    expect(sb().getByText('Task 20 of 21')).toBeInTheDocument()
    expect(sb().getByText('New text')).toBeInTheDocument()
    expect(sb().getByRole('checkbox', { name: 'I can explain why LoanID is a good key.' })).toBeChecked()
    expect(sb().getByText('Hint 1 of 1')).toBeInTheDocument()
  })

  it('built-in tasks look as before: instructions, no lesson panel, no criteria', async () => {
    const ts = makeSet()
    await mount(ts, createMemoryStore(true))
    expect(sb().getByRole('heading', { name: 'Enter new members' })).toBeInTheDocument()
    expect(sidebar()).toHaveTextContent('Two new pupils have joined the library.')
    expect(sb().queryByRole('button', { name: 'Lesson' })).toBeNull()
    expect(sb().queryByRole('list', { name: 'Success criteria' })).toBeNull()
    expect(sidebar().querySelector('.lesson-body')).toBeNull()
  })

  it('with no content, the list has no unit headings (one plain list of the built-in tasks)', async () => {
    const ts = buildTaskSet(builtInTaskSet, { units: [], lessons: [], problems: [] })
    await mount(ts, createMemoryStore(true))
    expect(sb().queryByRole('group')).toBeNull()
    expect(within(sb().getByRole('list', { name: 'Tasks' })).getAllByRole('listitem')).toHaveLength(19)
  })

  it('a lesson with an empty body shows no lesson panel', async () => {
    const ts = makeSet()
    const { user } = await mount(ts, createMemoryStore(true))
    await selectTask(user, 21, 21)
    expect(sb().queryByRole('button', { name: 'Lesson' })).toBeNull()
    expect(statusOf('The validation text says what is allowed.')).toBe('not checked yet')
  })

  it('a lesson that fails to compile is skipped and the development banner lists it (with unreadable files)', async () => {
    const bad = mixedLesson()
    bad.id = 'bad-lesson'
    ;(bad.exercise as { successCriteria: unknown[] }).successCriteria = [
      { id: 'c', text: 'Broken', checks: [{ id: 'x', kind: 'recordCount', table: 'tblBooks', count: 'many' }] },
    ]
    const ts = makeSet({ '/content/units/basics/lessons/bad-lesson.json': bad, '/content/units/basics/lessons/broken.json': null })
    expect(ts.tasks.map((t) => t.id)).not.toContain('lesson:bad-lesson')
    await mount(ts, createMemoryStore(true))
    const banner = sb().getByRole('region', { name: 'Lesson files that could not be used' })
    expect(banner).toHaveTextContent('Development only')
    expect(banner).toHaveTextContent('content/units/basics/lessons/bad-lesson.json: the lesson could not be used')
    expect(banner).toHaveTextContent('content/units/basics/lessons/broken.json')
    expect(sb().getByText('Task 1 of 21')).toBeInTheDocument()
  })

  it('the banner is not shown in a production build', async () => {
    vi.stubEnv('DEV', false)
    const ts = makeSet({ '/content/units/basics/lessons/broken.json': null })
    await mount(ts, createMemoryStore(true))
    expect(sb().queryByRole('region', { name: 'Lesson files that could not be used' })).toBeNull()
  })
})

// ---- the lesson-* styles ------------------------------------------------------------------------

describe('lesson styles', () => {
  it('rules for the lesson text and lesson-* classes never position, overlay, cover or hide anything', () => {
    const css = readFileSync(resolve(__dirname, '../../src/ui/tasks/sidebar.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }))
    const lessonRules = rules.filter((r) => /\.lesson-/.test(r.selector))
    expect(lessonRules.length).toBeGreaterThan(5)
    for (const r of lessonRules) {
      const decls = r.body.split(';').map((d) => d.split(':').map((x) => x.trim())).filter((d) => d[0])
      for (const [p, v] of decls) {
        expect(p, `${r.selector} { ${p} }`).not.toMatch(/^(position|z-index|inset|top|left|right|bottom|transform|translate|scale|rotate|float|clip|clip-path|opacity|visibility|pointer-events|content|width|min-height|min-width|max-height)$/)
        if (p === 'display') expect(r.selector).toBe('.lesson-body[hidden]')
        if (p === 'height') expect(v).toBe('auto')
        if (p === 'max-width') expect(v).toBe('100%')
      }
      expect(r.body, r.selector).not.toMatch(/fixed|sticky|absolute|vh|vw|-\d/)
    }
    // Pictures fit the sidebar.
    expect(rules.find((r) => r.selector === '.lesson-body img')?.body.replace(/\s+/g, ' ').trim()).toBe('max-width: 100%; height: auto;')
  })
})

// ---- fix round 1 ---------------------------------------------------------------------------------

describe('lessons: review fixes', () => {
  it('(I1) unpublish -> reload -> a save -> republish: the lesson\'s events, work, pass and tick survive (IndexedDB)', async () => {
    const ts = makeSet()
    const store = await openIdbStore()
    const task = lessonTask(ts)
    const ws = startWorkspace(task)
    ws.model.tables.find((t) => t.name === 'tblLoans')!.primaryKey = ['LoanID']
    const price = ws.model.tables.find((t) => t.name === 'tblBooks')!.fields.find((f) => f.name === 'Price')!
    price.validationRule = 'Between 0 And 50'
    price.validationText = 'Price must be between £0 and £50'
    await seed(store, ts, LESSON, ws, { selfChecks: ['explain'] })
    const first = await mount(ts, store)
    await first.user.click(sb().getByRole('button', { name: 'Check' }))
    expect(await sb().findByText('All checks passed ✓')).toBeInTheDocument()
    await waitFor(async () => expect((await store.load())?.events.map((e) => e.taskId)).toEqual([LESSON]), { timeout: 3000 })
    first.unmount()

    // The teacher unpublishes the unit: the lesson is not in the set; the pupil takes a hint on task 1.
    const hidden = buildTaskSet(builtInTaskSet, loadContent({ ...units, '/content/units/proto/lessons/tostring.json': protoLesson() }))
    const s2 = await openIdbStore()
    const second = await mount(hidden, s2)
    expect(sb().getByText('Task 1 of 20')).toBeInTheDocument()
    expect(sb().queryByRole('button', { name: /^Task \d+: Keys and rules/ })).toBeNull()
    await second.user.click(sb().getByRole('button', { name: 'Hint' }))
    await waitFor(async () => expect((await s2.load())?.tasks.t01?.hintsShown).toBe(1), { timeout: 3000 })
    const mid = await s2.load()
    expect(mid?.events.map((e) => e.taskId)).toEqual([LESSON])
    expect(mid?.tasks[LESSON]?.passed).toBe(true)
    second.unmount()

    // Republished: all back.
    const s3 = await openIdbStore()
    const third = await mount(ts, s3)
    await selectTask(third.user, 20, 21)
    expect(taskButton(20)).toHaveAccessibleName(/done$/)
    expect(sb().getByRole('checkbox', { name: 'I can explain why LoanID is a good key.' })).toBeChecked()
    expect((await s3.load())?.events.map((e) => e.taskId)).toEqual([LESSON])
    third.unmount()
  })

  it('(m1) text the sanitiser refuses: pupils see a neutral line; the dev banner names the lesson and the reason', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ts = makeSet({}, '<br>'.repeat(SANITIZE_LIMITS.maxTags + 1))
    const { user } = await mount(ts, createMemoryStore(true))
    const banner = sb().getByRole('region', { name: 'Lesson files that could not be used' })
    expect(banner).toHaveTextContent(/lesson:keys-and-rules \(Keys and rules\): the text could not be shown: The text is too complicated/)
    await selectTask(user, 20, 21)
    expect(sb().getByText("This lesson's text could not be shown.")).toBeInTheDocument()
    expect(sb().queryByRole('button', { name: 'Lesson' })).toBeNull()
  })

  it('(m3) an unsafe base path is treated as "/"', () => {
    const t = lessonTask(makeSet())
    for (const [base, want] of [
      ['//evil.example/', '/lesson-assets/3f2a9c1d-design-view.png'],
      ['javascript:alert(1)//', '/lesson-assets/3f2a9c1d-design-view.png'],
      ['data:text/html,x/', '/lesson-assets/3f2a9c1d-design-view.png'],
      ['https://cdn.example/app/', 'https://cdn.example/app/lesson-assets/3f2a9c1d-design-view.png'],
      ['/app', '/app/lesson-assets/3f2a9c1d-design-view.png'],
      ['./', './lesson-assets/3f2a9c1d-design-view.png'],
    ]) {
      vi.stubEnv('BASE_URL', base)
      const { unmount } = render(<LessonPanel task={t} />)
      expect(screen.getByRole('img', { name: 'Design view' })).toHaveAttribute('src', want)
      unmount()
    }
  })
})

describe('lessons: review fixes round 2 (import and hidden lessons)', () => {
  const hiddenSet = () => buildTaskSet(builtInTaskSet, loadContent({ ...units, '/content/units/proto/lessons/tostring.json': protoLesson() }))
  const record = (ts: TaskSet, lastModified: string, hintsShown: number): SavedTask => ({
    taskId: LESSON, workspace: startWorkspace(lessonTask(ts)), hintsShown, passed: true, lastModified, selfChecks: ['explain'],
  })
  const backup = (hidden: TaskSet, rec: SavedTask) =>
    buildExport({ schemaVersion: 1, taskSetId: hidden.id, taskSetVersion: hidden.version, tasks: { [LESSON]: rec }, events: [], currentTaskId: 't01' })
  const dialog = () => screen.findByRole('dialog', { name: 'Database Practice' })

  async function importInto(older: boolean) {
    const full = makeSet()
    const hidden = hiddenSet()
    const store = createMemoryStore(true)
    // Only hidden-lesson work is saved (the lesson is unpublished now).
    await store.saveTask(record(full, '2026-12-02T12:00:00.000Z', 1))
    await store.saveMeta({ currentTaskId: 't01', events: [], taskSetId: hidden.id, taskSetVersion: hidden.version })
    const { user } = await mount(hidden, store)
    const file = new File([backup(hidden, record(full, older ? '2026-11-01T12:00:00.000Z' : '2026-12-03T12:00:00.000Z', 0))], 'p.json', { type: 'application/json' })
    await user.upload(sb().getByLabelText('Import progress file'), file)
    // The usual question appears: hidden-lesson work counts as progress.
    const d = await dialog()
    expect(d).toHaveTextContent('Replace your current progress with the progress in this file?')
    await user.click(within(d).getByRole('button', { name: 'Yes' }))
    await sb().findByText('Progress imported.')
    await waitFor(async () => expect((await store.load())?.tasks[LESSON]).toBeDefined())
    return (await store.load())!.tasks[LESSON]
  }

  it('an OLDER backup does not replace newer work on a hidden lesson', async () => {
    expect((await importInto(true)).hintsShown).toBe(1)
  })

  it('a NEWER backup does replace it', async () => {
    expect((await importInto(false)).hintsShown).toBe(0)
  })

  it('a file over 25 MB is refused before it is read', async () => {
    const ts = makeSet()
    const { user } = await mount(ts, createMemoryStore(true))
    const file = new File(['{}'], 'huge.json', { type: 'application/json' })
    Object.defineProperty(file, 'size', { value: MAX_IMPORT_CHARS + 1 })
    const text = vi.spyOn(file, 'text')
    await user.upload(sb().getByLabelText('Import progress file'), file)
    expect(await sb().findByText(`Progress not imported. ${REASON_TOO_LARGE}`)).toBeInTheDocument()
    expect(text).not.toHaveBeenCalled()
  })
})
