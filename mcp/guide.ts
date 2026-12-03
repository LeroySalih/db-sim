// The authoring guide (resource guide://authoring) and the author_lesson prompt. The guide is generated
// from the same data the tools use (scenarios, describeCheckKinds, the sanitiser and content limits), so it
// cannot drift from them. Drafted wording: the section titles are listed in
// docs/superpowers/plans/ui-wording-for-review.md.
import { resolveStart, scenarios } from '../src/content/scenarios'
import { generateForm } from '../src/forms/generate'
import { generateReport } from '../src/reports/generate'
import { newWorkspace } from '../src/workspace/workspace'
import type { QueryDef } from '../src/model/types'
import { COMMON_CHECK_FIELDS, describeCheckKinds } from '../src/content/describe'
import { MAX_DATA_IMAGE_CHARS, SANITIZE_LIMITS } from '../src/content/sanitize'
import { LIMITS } from '../src/content/validate'
import { MAX_EXAMPLE_RECORDS } from '../src/content/validateLesson'
import { STORE_LIMITS } from './store'
import { TOUR_LIMITS, TOUR_ROLES } from '../src/tour/validate'

export const GUIDE_URI = 'guide://authoring'

/** The example walkthrough in the guide (tests check it passes set_walkthrough's validation). */
export const SAMPLE_WALKTHROUGH = [
  {
    id: 'right-click',
    target: { role: 'listitem', name: 'tblBooks', within: { role: 'navigation', name: 'Navigation Pane' } },
    text: 'Right-click **tblBooks** in the Navigation Pane on the left.',
    advance: { on: 'rightClick' },
    missing: 'Open the **Tables** group in the Navigation Pane (click its heading) to see **tblBooks**.',
  },
  { id: 'design-view', target: { role: 'menuitem', name: 'Design View' }, text: 'Choose **Design View** from the menu.' },
  {
    id: 'select-row',
    target: { role: 'rowheader', nth: 0, within: { role: 'grid', name: 'Fields of tblBooks' } },
    text: 'Click the small grey box to the left of **BookID**, to select that whole row.',
  },
  {
    id: 'primary-key',
    target: { role: 'button', name: 'Primary Key', within: { role: 'region', name: 'Ribbon' } },
    text: 'Click **Primary Key** on the ribbon.',
    missing: 'Click the **Table Design** tab at the top of the ribbon first.',
  },
]

const n = (x: number) => x.toLocaleString('en-GB')

/** Said after every publish or unpublish. */
export const PUBLISH_NOTE = 'Pupils see the change once the teacher commits and pushes the content files (content/units and public/lesson-assets) to the repository; the site is rebuilt from it.'

/** Notes that go with describe_check_kinds. */
export const CHECK_NOTES = [
  'Query and report checks only see the START database (the scenario as set by set_exercise_start) plus the scenario\'s data: their reference SQL cannot use a table or field that the pupil creates during the exercise. Check created tables and fields with tableExists, field, primaryKey or relationship checks instead.',
  'Every reference SQL is also run on the scenario\'s HIDDEN data, which has different IDs and awkward values: describe records by their values (Genre = \'Sci-Fi\'), never by their ID numbers.',
  'A criterion passes when all its checks pass. Each checked criterion must fail at the start and pass with the model answer (validate_lesson tells you).',
]

/** The fields every check has (describe.ts's text, except that set_success_criteria fills in a missing id). */
export const COMMON_FIELDS: Record<string, string> = {
  ...COMMON_CHECK_FIELDS,
  id: 'Optional in set_success_criteria (c1, c2, … are filled in when left out). A short id, unique in the lesson (the compiler renames it <criterionId>/<n>).',
}

/** Real, valid examples of the database shapes (made from the library scenario and the app's own generators). */
function shapeExamples() {
  const lib = resolveStart({ scenario: 'library', relationships: true })
  if (!lib.ok) throw new Error('library scenario')
  const { model, data } = lib.value
  const ws = newWorkspace(model, data)
  const query: QueryDef = {
    name: 'qrySciFi', sources: ['tblBooks'], joins: [], totals: false,
    columns: [
      { field: 'Title', table: 'tblBooks', show: true, criteria: [], sort: 'asc' },
      { field: 'Price', table: 'tblBooks', show: true, criteria: [] },
      { field: 'Genre', table: 'tblBooks', show: false, criteria: ['"Sci-Fi"'] },
    ],
  }
  return {
    table: model.tables.find(t => t.name === 'tblMembers') ?? model.tables[0],
    relationship: model.relationships[0],
    query,
    form: generateForm({ name: 'frmBooks', source: 'tblBooks', fields: ['Title', 'Price'], layout: 'columnar', title: 'Books' }, ws),
    report: generateReport({ name: 'rptBooks', source: 'tblBooks', fields: ['Title', 'Price'], groups: [], sort: [{ field: 'Title', dir: 'asc' }], summaries: [], layout: 'stepped', orientation: 'portrait', title: 'Books' }, ws),
    example: {
      lessonId: 'pet-names',
      model: {
        tables: [{ name: 'tblPets', fields: [{ name: 'PetID', type: 'AutoNumber' }, { name: 'PetName', type: 'ShortText', fieldSize: 50, required: true }], primaryKey: ['PetID'] }],
        relationships: [],
        queries: [],
      },
      data: { tblPets: [{ PetID: 1, PetName: 'Rex' }, { PetID: 2, PetName: 'Tibbles' }] },
    },
  }
}
export const GUIDE_EXAMPLES = shapeExamples()

/** The tags lesson text may use (the sanitiser's allow-list; tests check each one survives it). */
export const GUIDE_TAGS = ['p', 'br', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'strong', 'em', 'u', 'code', 'pre', 'blockquote',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img', 'a', 'span', 'div']

const json = (x: unknown) => '```json\n' + JSON.stringify(x, null, 2) + '\n```'

export interface GuideTool { name: string; title: string; description: string }

/** The guide as markdown. `tools` is the server's tool list (for the generated reference at the end). */
export function authoringGuide(tools: GuideTool[]): string {
  const s: string[] = []
  s.push(`# Authoring units and lessons for the database simulator

This server lets you, the teacher's assistant, write **units** (named groups of lessons) and **lessons** for the iGCSE ICT database simulator. A lesson has a title, text (HTML with pictures), hints, and ONE exercise that is marked automatically by its **success criteria**. Everything is saved as content files in the teacher's copy of the repository; nothing reaches pupils until a lesson and its unit are published AND the files are committed and pushed.`)

  s.push(`## Workflow

1. Read this guide, then call \`list_scenarios\` and \`get_scenario\` (the starting databases and their exact tables and fields) and \`describe_check_kinds\` (what checks can test).
2. Find or make the unit: \`list_units\`, \`get_unit\`, or \`create_unit\` (title, summary).
3. \`create_lesson\` in that unit with a title (and optionally the text). Use the returned \`lessonId\` from now on.
4. Write the text with \`update_lesson\` (\`bodyHtml\`, \`hints\`). Add pictures first with \`add_image\` and paste the returned \`html\`. Optionally add a Show me walkthrough with \`set_walkthrough\` (see "Walkthroughs").
5. Choose the starting database with \`set_exercise_start\`.
6. Write the success criteria and their checks with \`set_success_criteria\`.
7. Get the start database with \`get_start_workspace\`, apply the change the pupil must make, and send the result (the model answer) with \`set_example_solution\`.
8. \`validate_lesson\` and fix every problem it lists (warnings are worth a look but do not block).
9. \`publish_lesson\`, then \`publish_unit\` if the unit is still a draft.
10. Tell the teacher to commit and push the content files (see "Making it live").

Read a lesson back at any time with \`get_lesson\`.`)

  s.push(`## Units

- \`list_units\` lists every unit (id, title, status, revision, lessonCount); \`get_unit\` lists one unit's lessons (id, title, order, status, criteria count, whether a model answer is set). Pass \`validate: true\` to \`get_unit\` to dry-run every lesson.
- \`create_unit\` makes a draft unit at the end of the list. The id is made from the title (e.g. "Queries" → \`queries\`) and never changes, even if the title does: always use the \`unitId\` the result gives you.
- \`update_unit\` changes the title or summary (\`summary: ""\` removes it). Titles are at most ${LIMITS.title} characters and summaries at most ${LIMITS.summary}; two units cannot have the same title.
- \`reorder_units\` takes EVERY unit id in the new order; a list with a missing, unknown or repeated id is refused.
- \`delete_unit\` deletes the unit and all its lessons (and anything else in its folder). Call it first WITHOUT \`confirm\`: it changes nothing and returns what would be deleted, including unreadable files and any other files in the folder (\`otherFiles\`). Show that to the teacher, and only then call it again with \`confirm: true\`.
- Deleted unit and lesson ids are retired: they are listed in \`content/.deleted-ids.json\` and a new unit or lesson never gets them (a new "Intro" after a deleted "Intro" gets \`intro-2\`), because pupils' saved progress is kept by lesson id. Pupils who worked on a deleted lesson keep their progress in their browsers, but it is hidden.
- \`publish_unit\` shows the unit's published lessons to pupils; \`unpublish_unit\` hides the whole unit again (its lessons keep their own status).`)

  s.push(`## Lessons

- \`create_lesson\` makes a draft lesson at the end of a unit, with an empty exercise on the \`library\` scenario. Lesson ids are unique across ALL units; a second "Intro" gets \`intro-2\`.
- \`get_lesson\` returns the whole lesson, including the exercise and the model answer.
- \`update_lesson\` replaces the title, \`bodyHtml\` and/or \`hints\` (at most ${LIMITS.hints} hints of at most ${LIMITS.hint} characters each, shown to the pupil one at a time). These edits are allowed on published lessons too, and the lesson stays published (a published lesson cannot be left without text).
- \`reorder_lessons\` takes EVERY lesson id of the unit in the new order.
- \`delete_lesson\` works like \`delete_unit\`: without \`confirm: true\` it only says what would be deleted. Its id is retired (see Units).`)

  s.push(`## Walkthroughs ("Show me")

A lesson can have a **Show me** walkthrough: the screen is dimmed, one control is ringed in red and a card says what to do. It runs on a practice copy of the pupil's work, and everything done in it is undone when it ends (nothing is saved, counted as a Check or used up as a hint). Set it with \`set_walkthrough\` (\`steps: []\` removes it, and the lesson then has no Show me button). Without one, pupils see Hint but no Show me.

Each step (at most ${TOUR_LIMITS.steps}; text at most ${TOUR_LIMITS.text} characters, plain text with \`**bold**\`):

- \`id\`: a slug, unique in the walkthrough.
- \`target\` (leave out for a note): \`{ "role", "name"?, "match"?, "nth"?, "within"? }\`, the accessible role and the name a screen reader announces (case and spacing ignored). \`match\` is \`exact\` (default), \`prefix\` or \`contains\`; \`nth\` picks among several matches (0 = first); \`within\` is another target to look inside, so "Save" on the ribbon is \`{ "role": "button", "name": "Save", "within": { "role": "region", "name": "Ribbon" } }\`. Roles: ${TOUR_ROLES.join(', ')}. (\`{ "tour": "new-record" }\` rings a datasheet's new-record row.)
- \`text\`: what to do, saying where ("on the ribbon", "in the Navigation Pane").
- \`typed\`: text the pupil should type, shown in a box.
- \`advance\`: what moves on to the next step: \`{ "on": "click" }\` (the default with a target; also \`rightClick\`, \`doubleClick\`), \`{ "on": "input", "equals": "text" }\`, \`{ "on": "when", "condition": { "target", "is" } }\` (\`is\` is visible, hidden, enabled, selected, pressed, checked, unchecked or \`{ "value": "text" }\`), or \`{ "on": "next" }\` (only the Next button).
- \`skipIf\`: a condition; the step is skipped when it is already true (for example a ribbon tab already selected).
- \`missing\`: how to get to the target when it is not on the screen.

Useful targets: the Navigation Pane items (\`{ "role": "listitem", "name": "tblBooks", "within": { "role": "navigation", "name": "Navigation Pane" } }\`), ribbon tabs (\`{ "role": "tab", "name": "Create", "within": { "role": "region", "name": "Ribbon" } }\`), the right-click menu (\`{ "role": "menuitem", "name": "Design View" }\`), a table design's rows (\`{ "role": "rowheader", "nth": 0, "within": { "role": "grid", "name": "Fields of tblBooks" } }\`) and Check (\`{ "role": "button", "name": "Check", "within": { "role": "complementary", "name": "Task sidebar" } }\`).

Rules: one action per step; save before Check (Check only sees saved work); end with the Check button; after \`set_walkthrough\`, open the lesson in the simulator, press Show me and follow it to the end yourself, because the tools cannot see the screen.

The sample lesson's first steps:
${json(SAMPLE_WALKTHROUGH)}`)

  s.push(`## Lesson text (HTML)

The text is HTML. It is cleaned when you save it and again when a pupil's browser shows it. Only these tags are kept:
${GUIDE_TAGS.map(t => `\`<${t}>\``).join(', ')}.

- The lesson title is shown above the text as a heading (an \`<h2>\`), so use \`<h3>\` and \`<h4>\` for headings inside the text (an \`<h1>\` becomes an \`<h2>\`). Use \`<strong>\` and \`<em>\` (not \`<b>\`/\`<i>\`), \`<ul>\`/\`<ol>\` for steps, \`<table>\` with \`<thead>\`/\`<tbody>\`/\`<tr>\`/\`<th>\`/\`<td>\` for small tables, \`<code>\` for field names and typed values, \`<blockquote>\` for a tip.
- Attributes: \`class\` on any tag, but only class names that start with \`lesson-\` (e.g. \`class="lesson-tip"\`; at most ${SANITIZE_LIMITS.maxClassTokens} names and ${n(SANITIZE_LIMITS.maxClassChars)} characters); \`href\` on \`<a>\` (only https://, http:// or mailto: addresses of at most ${n(SANITIZE_LIMITS.maxUrlChars)} characters with no spaces or control characters inside; \`rel="noopener noreferrer"\` is added for you; \`target="_blank"\` is allowed); \`src\`, \`alt\`, \`width\`, \`height\` on \`<img>\`. No \`style\`, \`id\`, event handlers (\`onclick\`), scripts, forms, iframes or SVG.
- To show a literal angle bracket (for example a criterion such as \`&lt;50\` or a code sample), write \`&lt;\` and \`&gt;\`: a raw \`<\` followed by a letter counts as a tag.
- Limits (text over them is refused with the reason, and nothing is saved):
  - at most ${n(SANITIZE_LIMITS.maxChars)} characters (${n(SANITIZE_LIMITS.maxChars / 1024)} KB) before and after cleaning;
  - at most ${n(SANITIZE_LIMITS.maxTags)} tags (opening and closing tags both count) and ${n(SANITIZE_LIMITS.maxElements)} elements;
  - at most ${SANITIZE_LIMITS.maxDepth} levels of nesting, and not too much text deep inside nested elements (close each element when it ends);
  - at most ${SANITIZE_LIMITS.maxAttributes} attributes on one tag (a raw \`<\` before ordinary words can look like a tag with many attributes: write \`&lt;\`);
  - at most ${SANITIZE_LIMITS.maxDisallowedTags} tags that are removed with their content (\`<script>\`, \`<style>\`, \`<svg>\`, form controls …);
  - at most ${SANITIZE_LIMITS.maxImages} pictures in one lesson's text;
  - links and picture file names of at most ${n(SANITIZE_LIMITS.maxUrlChars)} characters, with no spaces inside; \`class\` as above.
- Anything that is not allowed is removed, the cleaned text is saved, and the result's \`warnings\` say what was removed or changed, for example "<b> changed to <strong>", "<script> element" or "onclick attribute": fix your HTML and send it again.`)

  s.push(`## Pictures

1. Call \`add_image\` with \`filename\`, \`dataBase64\` (the picture's bytes as base64) and \`alt\` (what the picture shows, for pupils who cannot see it).
2. Pictures are PNG, JPEG, GIF or WebP, at most ${n(STORE_LIMITS.assetBytes / (1024 * 1024))} MB each (${STORE_LIMITS.assets} pictures in all, in \`public/lesson-assets\`; when that is full, the teacher deletes unused files there). The type is decided by the bytes; SVG and other files are refused. Identical pictures are stored once. A lesson's text can show at most ${SANITIZE_LIMITS.maxImages} pictures.
3. The result gives \`url\` ("lesson-assets/…") and \`html\` (a ready \`<img>\` tag): put the \`html\` in \`bodyHtml\`.

Images in lesson text may only point at \`lesson-assets/…\` files from \`add_image\`, or be small \`data:image/png|jpeg|gif|webp;base64,…\` images of at most ${n(MAX_DATA_IMAGE_CHARS)} characters. Pictures from other websites are removed.

Pictures are public once pushed: every file in \`public/lesson-assets\` is copied into the built site, even if only a draft lesson uses it.

On a published lesson, new text whose picture does not exist (or does not start with lowercase \`lesson-assets/\`) is refused and nothing is saved; on a draft it is a warning.`)

  s.push(`## The exercise: the start database

Each lesson has ONE exercise. \`set_exercise_start\` chooses the database the pupil starts with:

- \`scenario\`: one of the scenarios below (\`list_scenarios\` gives the same list; \`get_scenario\` shows a scenario's tables, fields and sample records).
- \`relationships\`: true to keep the scenario's relationships, false to start without any (for lessons where pupils create them).
- \`tables\` (optional): keep only these tables. \`withoutKeys\` (optional): remove these tables' primary keys so the pupil sets them.
- \`savedQueries\`, \`forms\`, \`reports\` (optional): objects the pupil starts with (for example a query to fix), in the shapes under "Database shapes".

Scenarios:
${scenarios.map(sc => `- \`${sc.id}\` (${sc.title}): ${sc.description} Tables: ${sc.tables.join(', ')}.`).join('\n')}

Every scenario also has HIDDEN data with different IDs and awkward values. Checks are run on it too, so an answer that only works for the visible rows is caught.`)

  s.push(`## Writing success criteria for pupils

\`set_success_criteria\` replaces the whole list (at most ${LIMITS.criteria} criteria). Each criterion is shown to the pupil as a checklist item that ticks when its checks pass.

- Write \`text\` for the pupil (at most ${LIMITS.criterionText} characters): one observable outcome, in the words of the exam, e.g. "tblLoans has LoanID as its primary key." Avoid "correctly" and "properly": say what correct looks like.
- One criterion per thing the pupil does; give it the checks that decide it (ALL must pass). Use \`failMessage\` on a check to say, kindly and specifically, what to look at when it fails (don't give the answer away).
- A criterion with \`selfCheck: true\` (and no checks) is a tick-box the pupil ticks themselves, e.g. "I can explain why LoanID is a good key." It is not counted when marking.
- \`id\`s are optional: criterion ids are made from the text, check ids are c1, c2, … Every check is validated: a bad one is refused with its path, e.g. \`criteria[0].checks[1].expect.type\`.
- The result's \`warnings\` point out things such as names the start database does not have (fine for tables the pupil creates).
${CHECK_NOTES.map(x => `- ${x}`).join('\n')}`)

  s.push(`## Check kinds

\`describe_check_kinds\` returns this list as data. Fields every check has:
${Object.entries(COMMON_FIELDS).map(([k, v]) => `- \`${k}\`: ${v}`).join('\n')}

${describeCheckKinds().map(d => `### ${d.kind}

${d.purpose}

${Object.entries(d.fields).map(([k, v]) => `- \`${k}\`: ${v}`).join('\n')}

Example:
${json(d.example)}`).join('\n\n')}`)

  const ex = GUIDE_EXAMPLES
  s.push(`## Database shapes

Models (in \`get_scenario\`, \`get_start_workspace\` and \`set_example_solution\`) are \`{ tables, relationships, queries, forms?, reports? }\`; data is \`{ "<table name>": [ { "<field>": value, … }, … ] }\` (Yes/No values are true/false, dates are ISO text such as "2018-01-01", AutoNumber values are whole numbers).

A table and its fields (field \`type\` is one of ShortText, LongText, Number, Currency, DateTime, YesNo, AutoNumber; \`primaryKey\` lists field names):
${json(ex.table)}

A relationship:
${json(ex.relationship)}

A saved query (QueryDef: \`sources\` are table or query names; each column is a field of the design grid with \`show\`, \`criteria\` rows written as in the Criteria row, and optional \`sort\` and \`total\`; \`totals: true\` turns on the Total row):
${json(ex.query)}

A form (FormDef, as the Form Wizard makes it):
${json(ex.form)}

A report (ReportDef, as the Report Wizard makes it):
${json(ex.report)}`)

  s.push(`## The model answer

\`set_example_solution\` stores the database a pupil would end with after doing the exercise correctly: \`model\` (tables, relationships, queries, and optionally forms and reports) and \`data\` (the records of each table), at most ${n(MAX_EXAMPLE_RECORDS)} records in all. Make it like this: call \`get_start_workspace\` (pass \`includeData: true\` for every record), copy its \`model\` and \`data\`, apply the change the pupil must make, and send the result. Its shape is checked when you send it, with paths such as \`model.tables[0].fields[1].type\`. It is used only by validation and is never shown to pupils.

A complete (tiny) set_example_solution call:
${json(ex.example)}`)

  s.push(`## Validation and publishing

- \`validate_lesson\` changes nothing. It reports \`ok\`, \`problems\` (each one blocks publishing), \`atStart\` (each checked criterion must be "fail"), \`withExample\` (each must be "pass") and \`warnings\`. It checks that the lesson has text, that every check is well-formed, that nothing is already done at the start, that the model answer passes, and that every reference SQL runs on the visible AND hidden data (and does not pick records by ID number).
- \`publish_lesson\` runs the same validation and is refused, with the report, while there are problems. A lesson with no text ("Add the lesson text first.") cannot be published. A lesson in a draft unit is saved as published but stays hidden until \`publish_unit\`.
- A published lesson stays published when you edit it. Title, text and hints can always be changed. A change to its exercise (\`set_exercise_start\`, \`set_success_criteria\`, \`set_example_solution\`) is saved only if the lesson still validates; otherwise nothing is saved and the report comes back. To rework an exercise, \`unpublish_lesson\` first.
- \`unpublish_lesson\` hides the lesson again. Pupils' saved work is kept either way.
- A published lesson's new text must keep its pictures: a missing or wrong-case picture is refused (see Pictures).`)

  s.push(`## Making it live: commit and push

Publishing only changes files in the teacher's copy of the repository: \`content/units/<unit>/unit.json\`, \`content/units/<unit>/lessons/<lesson>.json\` and pictures in \`public/lesson-assets/\`. ${PUBLISH_NOTE} Remind the teacher to run \`npm test\` (it checks every published lesson the way \`validate_lesson\` does), then commit and push after publishing (for example: \`npm test\`, \`git add content public/lesson-assets\`, \`git commit -m "Add lesson …"\`, \`git push\`). \`git add content\` also includes \`content/.deleted-ids.json\` (the retired ids), which must be committed too.`)

  s.push(`## Errors, revisions and retries

- A refused call returns \`isError: true\` and \`{ "errors": [ { "path", "message" } ] }\`: the path names the field (e.g. \`criteria[0].checks[1].kind\`) and the message says how to fix it. Fix the input; do not just send the same call again.
- Every result echoes the stored id, revision and status. Ids are slugs (lowercase letters, digits and hyphens); they are never file paths and are never trimmed for you.
- Each unit and lesson has a \`revision\` that goes up by one on every change. Pass the revision you last read as \`expectedRevision\` on updates: if someone else changed it meanwhile, nothing is saved and the error has path \`revision\`. Only then: call \`get_lesson\` (or \`get_unit\`) again, re-apply your change to what you read, and send it with the new revision.
- The teacher may run another authoring server on the same repository (Claude Desktop and Claude Code at once). Saves are taken one at a time across servers, so no change is lost; if the other server is busy for more than a few seconds the call is refused ("Another authoring server … is saving a change right now"): just try again.`)

  s.push(`## Tool reference

${tools.map(t => `- \`${t.name}\` (${t.title}): ${t.description}`).join('\n')}`)

  return s.join('\n\n') + '\n'
}

export interface AuthorLessonArgs { unitTitle: string; learningGoal: string }

/** The author_lesson prompt: a short walk through the workflow with the tools. */
export function authorLessonPrompt({ unitTitle, learningGoal }: AuthorLessonArgs): string {
  return `Write one lesson for the database simulator, in the unit "${unitTitle}", so that pupils can: ${learningGoal}

Work through these steps with the authoring tools, and show me (the teacher) what you plan before saving anything big:
1. Read the resource ${GUIDE_URI}. Call list_scenarios and describe_check_kinds.
2. Call list_units. If a unit called "${unitTitle}" exists, use its id; otherwise create_unit with that title.
3. create_lesson in that unit with a short title. Use the lessonId it returns.
4. update_lesson with the lesson text as HTML (short paragraphs, <h3> headings, numbered steps) and two or three hints that get more specific. If a picture helps, add it with add_image and paste its html. Fix anything listed in "warnings".
5. set_exercise_start: choose the scenario and what the pupil starts with, so the task is NOT already done.
6. set_success_criteria: one pupil-friendly sentence per outcome, each with the checks that decide it; add a self-check item if useful.
7. set_example_solution: the database a pupil would end with after doing it right.
8. validate_lesson and fix every problem. Repeat until the report is ok.
9. publish_lesson (and publish_unit if the unit is a draft). Then remind me to commit and push the content files.`
}
