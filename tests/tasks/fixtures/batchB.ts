// Known-correct and known-wrong pupil states for tasks t06-t09. Each builder is pure:
// it takes the task's start workspace and returns a new {model,data} (the input is never mutated).
import type { CellValue, Field, Relationship } from '../../../src/model/types'
import type { Workspace } from '../../../src/workspace/types'

export type State = { model: Workspace['model']; data: Workspace['data'] }
export type Build = (ws: Workspace) => State
export interface Wrong { name: string; build: Build; checkId: string; fragment: string }
export interface TaskFixture { correct: Build; equivalent?: { name: string; build: Build }[]; wrong: Wrong[] }

const copy = (ws: Workspace): State => structuredClone({ model: ws.model, data: ws.data })
const table = (s: State, name: string) => s.model.tables.find((t) => t.name === name)!

// ---- t06: Genre combo box ----
export const GENRES = ['Fantasy', 'Sci-Fi', 'Mystery', 'Biography', 'History', 'Cooking', 'Science', 'Poetry', 'Adventure', 'Romance']
const genreLookup = (values: string[] | undefined): Build => (ws) => {
  const s = copy(ws)
  const f = table(s, 'tblBooks').fields.find((x) => x.name === 'Genre')!
  if (values) f.lookupValues = values
  return s
}

// ---- t07: tblAuthors ----
const authorsTable = (fields: Field[], primaryKey: string[]): Build => (ws) => {
  const s = copy(ws)
  s.model.tables.push({ name: 'tblAuthors', fields, primaryKey })
  s.data.tblAuthors = []
  return s
}
const AUTHOR_FIELDS = (): Field[] => [
  { name: 'AuthorID', type: 'AutoNumber' },
  { name: 'AuthorName', type: 'ShortText', fieldSize: 50 },
  { name: 'Country', type: 'ShortText', fieldSize: 30 },
  { name: 'Born', type: 'DateTime' },
]
const authorsWith = (name: string, patch: Partial<Field>, pk = ['AuthorID']): Build =>
  authorsTable(AUTHOR_FIELDS().map((f) => (f.name === name ? { ...f, ...patch } : f)), pk)

// ---- t08: valid members ----
type Member = Record<string, CellValue>
const addMembers = (rows: Member[]): Build => (ws) => {
  const s = copy(ws)
  const next = s.data.tblMembers.length
  rows.forEach((r, i) => s.data.tblMembers.push({ MemberID: next + i + 1, ...r }))
  return s
}
const ZAINAB: Member = { FirstName: 'Zainab', Surname: 'Malik', Year: 7, Email: 'zainab.malik@stmarks.example' }
const OLIVER: Member = { FirstName: 'Oliver', Surname: 'Grant', Year: 13, Email: 'oliver.grant@stmarks.example' }

// ---- t09: relationships ----
const rel = (id: string, one: [string, string], many: [string, string], enforce: boolean): Relationship => ({
  id, oneTable: one[0], oneField: one[1], manyTable: many[0], manyField: many[1],
  enforceIntegrity: enforce, cascadeUpdate: false, cascadeDelete: false,
})
const BOOKS = (e: boolean) => rel('r1', ['tblBooks', 'BookID'], ['tblLoans', 'BookID'], e)
const MEMBERS = (e: boolean) => rel('r2', ['tblMembers', 'MemberID'], ['tblLoans', 'MemberID'], e)
const rels = (...r: Relationship[]): Build => (ws) => {
  const s = copy(ws)
  s.model.relationships = r
  return s
}

export const fixtures: Record<string, TaskFixture> = {
  t06: {
    correct: genreLookup(GENRES),
    equivalent: [
      { name: 'list entered with Required and Indexed set explicitly to their defaults', build: (ws) => { const s = genreLookup(GENRES)(ws); Object.assign(table(s, 'tblBooks').fields.find((x) => x.name === 'Genre')!, { required: false, indexed: 'No' }); return s } },
    ],
    wrong: [
      { name: 'no lookup list (untouched)', build: genreLookup(undefined), checkId: 't06-genre', fragment: 'combo box' },
      { name: 'one genre missing', build: genreLookup(GENRES.slice(0, 9)), checkId: 't06-genre', fragment: 'combo box' },
      { name: 'genres in a different order', build: genreLookup([...GENRES].reverse()), checkId: 't06-genre', fragment: 'combo box' },
    ],
  },
  t07: {
    correct: authorsTable(AUTHOR_FIELDS(), ['AuthorID']),
    equivalent: [
      { name: 'field names in lower case', build: authorsTable(AUTHOR_FIELDS().map((f) => ({ ...f, name: f.name.toLowerCase() })), ['authorid']) },
    ],
    wrong: [
      { name: 'no table created', build: (ws) => copy(ws), checkId: 't07-table', fragment: 'no table called' },
      { name: 'Born is Short Text', build: authorsWith('Born', { type: 'ShortText', fieldSize: 30 }), checkId: 't07-born', fragment: 'Date/Time' },
      { name: 'AuthorID is Number not AutoNumber', build: authorsWith('AuthorID', { type: 'Number', fieldSize: 'LongInteger' }), checkId: 't07-authorid', fragment: 'AutoNumber' },
      { name: 'no primary key', build: authorsTable(AUTHOR_FIELDS(), []), checkId: 't07-pk', fragment: 'no primary key' },
      { name: 'Name left at 255 characters', build: authorsWith('AuthorName', { fieldSize: undefined }), checkId: 't07-name', fragment: 'Field size' },
    ],
  },
  t08: {
    correct: addMembers([ZAINAB, OLIVER]),
    equivalent: [
      { name: 'other order, upper-case surnames', build: addMembers([{ ...OLIVER, Surname: 'GRANT' }, { ...ZAINAB, Surname: 'MALIK' }]) },
    ],
    wrong: [
      { name: 'only one record added', build: addMembers([ZAINAB]), checkId: 't08-count', fragment: 'should have' },
      { name: 'Year 14 slipped past the rule', build: addMembers([ZAINAB, { ...OLIVER, Year: 14 }]), checkId: 't08-valid', fragment: 'break' },
      { name: 'Zainab entered in the wrong year', build: addMembers([{ ...ZAINAB, Year: 8 }, OLIVER]), checkId: 't08-zainab', fragment: 'Zainab Malik is not' },
    ],
  },
  t09: {
    correct: rels(BOOKS(true), MEMBERS(true)),
    equivalent: [
      { name: 'relationships made in the other order, with cascade options on', build: rels({ ...MEMBERS(true), cascadeUpdate: true }, { ...BOOKS(true), cascadeDelete: true }) },
    ],
    wrong: [
      { name: 'no relationships (untouched)', build: rels(), checkId: 't09-books', fragment: 'no relationship between' },
      { name: 'only books to loans made', build: rels(BOOKS(true)), checkId: 't09-members', fragment: 'tblMembers.MemberID' },
      { name: 'members to loans without integrity', build: rels(BOOKS(true), MEMBERS(false)), checkId: 't09-members', fragment: 'should enforce referential integrity' },
      { name: 'books to loans reversed', build: rels(rel('r1', ['tblLoans', 'BookID'], ['tblBooks', 'BookID'], true), MEMBERS(true)), checkId: 't09-books', fragment: 'wrong way round' },
    ],
  },
}
