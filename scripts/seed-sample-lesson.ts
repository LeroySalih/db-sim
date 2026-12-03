// Seeds the sample unit and lesson THROUGH THE REAL AUTHORING TOOLS: it starts `tsx mcp/server.ts`
// and talks to it over stdio with the MCP SDK's client, exactly as Claude Desktop or Claude Code would.
// The committed files under content/units/sample-primary-keys and public/lesson-assets were made by it.
//
//   npx tsx scripts/seed-sample-lesson.ts [--root <folder>] [--replace]
//
// --root      content root (default: this repository). tests/mcp/seedSample.test.ts uses a temporary folder.
// --replace   remove the sample unit's folder first if it already exists. It is removed directly, not with
//             delete_unit: delete_unit retires the ids (content/.deleted-ids.json), and re-seeding makes the
//             SAME lesson again, so it must keep its ids (and pupils' progress on it).
//
// Every step stops the script with the tool's own error if it is refused. The lesson wording is drafted
// by the builder for the teacher to review (docs/superpowers/plans/ui-wording-for-review.md).
import * as path from 'node:path'
import { readFileSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PICTURE = path.join(REPO, 'scripts/seed-assets/primary-key-design-view.png')

export const SAMPLE_UNIT_ID = 'sample-primary-keys'
export const SAMPLE_LESSON_ID = 'choose-a-primary-key'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Data = any

export interface SeedResult {
  unitId: string
  lessonId: string
  imageUrl: string
  /** The final validate_lesson report (ok must be true). */
  report: Data
  /** Every tool called, in order. */
  calls: string[]
}

const bodyHtml = (img: string) => [
  '<h3>What is a primary key?</h3>',
  '<p>A <strong>primary key</strong> is the field that picks out one record in a table. No two records can have the same value in it, and it can never be left empty.</p>',
  '<p>In the picture, <strong>LoanID</strong> is the primary key of <strong>tblLoans</strong>: Design view shows a key symbol next to it. Your copy of tblLoans already has this key, so you can open it and look.</p>',
  img,
  '<h3>Your task</h3>',
  '<ol>',
  '<li>Open <strong>tblBooks</strong> in Design view and make <strong>BookID</strong> its primary key.</li>',
  '<li>Open <strong>tblMembers</strong> in Design view and make <strong>MemberID</strong> its primary key.</li>',
  '<li>Save each table, then press <strong>Check</strong>.</li>',
  '</ol>',
  '<p>Why not <strong>Surname</strong>? Two members can have the same surname, so a surname cannot pick out one member.</p>',
].join('')

const HINTS = [
  'Right-click the table in the Navigation Pane and choose Design View.',
  'Click the row of the field, then click Primary Key on the Table Design tab. A key symbol appears next to the field.',
  'Save the table (Ctrl+S) before you press Check. Do the same for the other table.',
]

const CRITERIA = [
  { id: 'books-key', text: 'tblBooks has BookID as its primary key.', checks: [{ id: 'c1', kind: 'primaryKey', table: 'tblBooks', fields: ['BookID'] }] },
  { id: 'members-key', text: 'tblMembers has MemberID as its primary key.', checks: [{ id: 'c2', kind: 'primaryKey', table: 'tblMembers', fields: ['MemberID'] }] },
  { id: 'explain', text: 'I can explain why a primary key must be unique and never empty.', selfCheck: true },
]

// The "Show me" walkthrough (src/tour/types.ts), written as plain JSON the way an authoring client sends it.
// e2e/lessons-tour.spec.ts follows it in the browser, acting only on the ringed element, to a passing Check.
const ribbon = { role: 'region', name: 'Ribbon' }
const navPane = { role: 'navigation', name: 'Navigation Pane' }

function setKeySteps(p: string, table: string, field: string, first: boolean) {
  const grid = { role: 'grid', name: `Fields of ${table}` }
  const designTab = { role: 'tab', name: 'Table Design', within: ribbon }
  return [
    {
      id: `${p}-right-click`,
      target: { role: 'listitem', name: table, within: navPane },
      text: `Right-click **${table}** in the Navigation Pane on the left.`,
      advance: { on: 'rightClick' },
      missing: `Open the **Tables** group in the Navigation Pane (click its heading) to see **${table}**.`,
    },
    {
      id: `${p}-design-view`,
      target: { role: 'menuitem', name: 'Design View' },
      text: 'Choose **Design View** from the menu.',
      missing: `Right-click **${table}** in the Navigation Pane to open its menu.`,
    },
    {
      id: `${p}-select-row`,
      target: { role: 'rowheader', nth: 0, within: grid },
      text: `Click the small grey box to the left of **${field}**, to select that whole row.`,
      missing: `The design of **${table}** is not open. Right-click **${table}** in the Navigation Pane and choose **Design View**.`,
    },
    ...(first ? [] : [{
      id: `${p}-design-tab`,
      target: designTab,
      text: 'Click the **Table Design** tab at the top of the ribbon.',
      skipIf: { target: designTab, is: 'selected' },
    }]),
    {
      id: `${p}-primary-key`,
      target: { role: 'button', name: 'Primary Key', within: ribbon },
      text: 'Click **Primary Key** on the ribbon. A key symbol appears next to the field.',
      missing: 'Click the **Table Design** tab at the top of the ribbon first.',
    },
    { id: `${p}-file-tab`, target: { role: 'tab', name: 'File', within: ribbon }, text: 'Click the **File** tab to find Save.' },
    {
      id: `${p}-save`,
      target: { role: 'button', name: 'Save', within: ribbon },
      text: `Click **Save**, so that the change to ${table} is kept. (The keys Ctrl and S do the same.) Check only sees what has been saved.`,
      missing: 'Click the **File** tab on the ribbon to find Save.',
    },
  ]
}

const WALKTHROUGH = [
  ...setKeySteps('books', 'tblBooks', 'BookID', true),
  ...setKeySteps('members', 'tblMembers', 'MemberID', false),
  {
    id: 'check',
    target: { role: 'button', name: 'Check', within: { role: 'complementary', name: 'Task sidebar' } },
    text: 'Both tables now have a key. Press **Check** to see whether the practice copy is right. This Check is not recorded.',
    missing: 'Open the task sidebar on the right (the « button), then press **Check**.',
  },
]

class SeedError extends Error {}

/** Runs the whole authoring workflow against a fresh server on `root`; closes the server at the end. */
export async function seedSampleLesson(root: string, opts: { replace?: boolean } = {}): Promise<SeedResult> {
  const tsx = path.join(REPO, 'node_modules/.bin/tsx')
  const transport = new StdioClientTransport({
    command: tsx,
    args: [path.join(REPO, 'mcp/server.ts'), '--root', root],
    cwd: REPO,
    stderr: 'pipe',
    env: { ...process.env, LESSON_ROOT: '' } as Record<string, string>,
  })
  const client = new Client({ name: 'seed-sample-lesson', version: '1.0.0' })
  const calls: string[] = []
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<Data> => {
    calls.push(name)
    const r = await client.callTool({ name, arguments: args })
    if (r.isError) throw new SeedError(`${name} was refused: ${JSON.stringify(r.structuredContent ?? r.content, null, 2)}`)
    return r.structuredContent
  }

  await client.connect(transport)
  try {
    const units = await call('list_units')
    if ((units.units as { id: string }[]).some(u => u.id === SAMPLE_UNIT_ID)) {
      if (!opts.replace) throw new SeedError(`The unit "${SAMPLE_UNIT_ID}" already exists under ${root}. Run with --replace to delete it and seed it again.`)
      rmSync(path.join(root, 'content', 'units', SAMPLE_UNIT_ID), { recursive: true })
    }
    const scenarios = await call('list_scenarios')
    if (!(scenarios.scenarios as { id: string }[]).some(s => s.id === 'library')) throw new SeedError('The "library" scenario is missing.')
    await call('describe_check_kinds')

    // 1. Unit (the id comes from the first title and stays; the title is then changed).
    const unit = await call('create_unit', { title: 'Sample primary keys', summary: 'A sample unit made with the authoring tools: choosing and setting primary keys.' })
    if (unit.unitId !== SAMPLE_UNIT_ID) throw new SeedError(`create_unit gave the id "${unit.unitId}", expected "${SAMPLE_UNIT_ID}".`)
    await call('update_unit', { unitId: SAMPLE_UNIT_ID, title: 'Primary keys (sample)' })

    // 2. Lesson, picture and text.
    const lesson = await call('create_lesson', { unitId: SAMPLE_UNIT_ID, title: 'Choose a primary key' })
    if (lesson.lessonId !== SAMPLE_LESSON_ID) throw new SeedError(`create_lesson gave the id "${lesson.lessonId}", expected "${SAMPLE_LESSON_ID}".`)
    const image = await call('add_image', {
      filename: 'primary-key-design-view.png',
      dataBase64: readFileSync(PICTURE).toString('base64'),
      alt: 'tblLoans in Design view: the Primary Key button on the Table Design tab, and a key symbol next to the LoanID field.',
    })
    await call('update_lesson', { lessonId: SAMPLE_LESSON_ID, bodyHtml: bodyHtml(image.html as string), hints: HINTS })
    await call('set_walkthrough', { lessonId: SAMPLE_LESSON_ID, steps: WALKTHROUGH })

    // 3. Exercise: the library without relationships (they need the keys) and with no key on tblBooks or tblMembers.
    await call('set_exercise_start', { lessonId: SAMPLE_LESSON_ID, scenario: 'library', relationships: false, withoutKeys: ['tblBooks', 'tblMembers'] })
    await call('set_success_criteria', { lessonId: SAMPLE_LESSON_ID, criteria: CRITERIA })

    // 4. Model answer: the start database with the two keys set.
    const start = await call('get_start_workspace', { lessonId: SAMPLE_LESSON_ID, includeData: true })
    const model = structuredClone(start.model) as { tables: { name: string; primaryKey: string[] }[] }
    for (const [table, key] of [['tblBooks', 'BookID'], ['tblMembers', 'MemberID']] as const) {
      const t = model.tables.find(x => x.name === table)
      if (!t) throw new SeedError(`The start has no ${table}.`)
      t.primaryKey = [key]
    }
    await call('set_example_solution', { lessonId: SAMPLE_LESSON_ID, model, data: start.data })

    // 5. Validate, publish the lesson and the unit.
    const validated = await call('validate_lesson', { lessonId: SAMPLE_LESSON_ID })
    if (!validated.report.ok) throw new SeedError(`validate_lesson found problems: ${JSON.stringify(validated.report, null, 2)}`)
    await call('publish_lesson', { lessonId: SAMPLE_LESSON_ID })
    await call('publish_unit', { unitId: SAMPLE_UNIT_ID })
    const unitCheck = await call('get_unit', { unitId: SAMPLE_UNIT_ID, validate: true })
    if (unitCheck.status !== 'published' || (unitCheck.lessons as { validation: string }[]).some(l => l.validation !== 'ok')) {
      throw new SeedError(`get_unit does not show a published unit whose lessons all validate: ${JSON.stringify(unitCheck, null, 2)}`)
    }
    return { unitId: SAMPLE_UNIT_ID, lessonId: SAMPLE_LESSON_ID, imageUrl: image.url as string, report: validated.report, calls }
  } finally {
    await client.close()
  }
}

function parseArgs(argv: string[]): { root: string; replace: boolean } {
  let root = REPO
  let replace = false
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--replace') replace = true
    else if (argv[i] === '--root' && argv[i + 1]) root = path.resolve(argv[++i])
    else if (argv[i].startsWith('--root=')) root = path.resolve(argv[i].slice('--root='.length))
    else {
      process.stderr.write('Usage: npx tsx scripts/seed-sample-lesson.ts [--root <folder>] [--replace]\n')
      process.exit(2)
    }
  }
  return { root, replace }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { root, replace } = parseArgs(process.argv.slice(2))
  seedSampleLesson(root, { replace }).then(
    r => {
      process.stdout.write(`Seeded unit "${r.unitId}", lesson "${r.lessonId}" and ${r.imageUrl} under ${root} (${r.calls.length} tool calls). Commit content/ and public/lesson-assets/ to publish.\n`)
    },
    e => {
      process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`)
      process.exit(1)
    },
  )
}
