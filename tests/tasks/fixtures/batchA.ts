// Known-correct and known-wrong pupil states for tasks t01-t05. Each builder is pure:
// it takes the task's start workspace and returns a new {model,data} (the input is never mutated).
import type { CellValue, Field } from '../../../src/model/types'
import type { Workspace } from '../../../src/workspace/types'

export type State = { model: Workspace['model']; data: Workspace['data'] }
export type Build = (ws: Workspace) => State
export interface Wrong { name: string; build: Build; checkId: string; fragment: string }
export interface TaskFixture { correct: Build; equivalent?: { name: string; build: Build }[]; wrong: Wrong[] }

const copy = (ws: Workspace): State => structuredClone({ model: ws.model, data: ws.data })
const table = (s: State, name: string) => s.model.tables.find((t) => t.name === name)!
const field = (s: State, t: string, f: string) => table(s, t).fields.find((x) => x.name === f)!

type Member = Record<string, CellValue>
const addMembers = (rows: Member[]): Build => (ws) => {
  const s = copy(ws)
  const next = s.data.tblMembers.length
  rows.forEach((r, i) => s.data.tblMembers.push({ MemberID: next + i + 1, ...r }))
  return s
}
const PRIYA: Member = { FirstName: 'Priya', Surname: 'Nair', Year: 9, Email: 'priya.nair@stmarks.example' }
const DANIEL: Member = { FirstName: 'Daniel', Surname: 'Reid', Year: 11, Email: 'daniel.reid@stmarks.example' }

const setPk = (keys: string[]): Build => (ws) => {
  const s = copy(ws)
  table(s, 'tblLoans').primaryKey = keys
  return s
}

const addEmail = (patch: Partial<Field>): Build => (ws) => {
  const s = copy(ws)
  table(s, 'tblMembers').fields.push({ name: 'Email', type: 'ShortText', fieldSize: 50, ...patch })
  for (const r of s.data.tblMembers) r.Email = null
  return s
}

const priceField = (patch: Partial<Field>): Build => (ws) => {
  const s = copy(ws)
  Object.assign(field(s, 'tblBooks', 'Price'), patch)
  return s
}
const TEXT = 'Price must be between £0 and £50'

const mask = (m: string | undefined): Build => (ws) => {
  const s = copy(ws)
  field(s, 'tblMembers', 'CardNumber').inputMask = m
  return s
}

export const fixtures: Record<string, TaskFixture> = {
  t01: {
    correct: addMembers([PRIYA, DANIEL]),
    equivalent: [
      { name: 'new members entered in the other order, upper-case surname', build: addMembers([{ ...DANIEL, Surname: 'REID' }, PRIYA]) },
    ],
    wrong: [
      { name: 'only one member entered', build: addMembers([PRIYA]), checkId: 't01-count', fragment: 'should have' },
      { name: 'wrong year for Priya', build: addMembers([{ ...PRIYA, Year: 8 }, DANIEL]), checkId: 't01-priya', fragment: 'Priya Nair is not' },
      { name: 'email left blank for Daniel', build: addMembers([PRIYA, { ...DANIEL, Email: null }]), checkId: 't01-daniel', fragment: 'Daniel Reid is not' },
    ],
  },
  t02: {
    correct: setPk(['LoanID']),
    wrong: [
      { name: 'no primary key (untouched)', build: setPk([]), checkId: 't02-pk', fragment: 'no primary key' },
      { name: 'BookID chosen as the key', build: setPk(['BookID']), checkId: 't02-pk', fragment: 'BookID' },
      { name: 'compound key', build: setPk(['LoanID', 'BookID']), checkId: 't02-pk', fragment: 'LoanID and BookID' },
    ],
  },
  t03: {
    correct: addEmail({}),
    equivalent: [
      { name: 'field named in lower case, with Required explicitly No', build: (ws) => { const s = addEmail({ required: false })(ws); field(s, 'tblMembers', 'Email').name = 'email'; return s } },
    ],
    wrong: [
      { name: 'default size (255)', build: addEmail({ fieldSize: undefined }), checkId: 't03-field', fragment: 'Field size' },
      { name: 'Long Text instead of Short Text', build: addEmail({ type: 'LongText', fieldSize: undefined }), checkId: 't03-field', fragment: 'Short Text' },
      { name: 'Required set to Yes', build: addEmail({ required: true }), checkId: 't03-field', fragment: 'Required' },
      { name: 'no field added', build: (ws) => copy(ws), checkId: 't03-field', fragment: 'no field called' },
    ],
  },
  t04: {
    correct: priceField({ validationRule: 'Between 0 And 50', validationText: TEXT }),
    equivalent: [
      { name: '>=0 And <=50', build: priceField({ validationRule: '>=0 And <=50', validationText: TEXT }) },
      { name: 'trailing space in text, mixed case rule', build: priceField({ validationRule: '>=0 and <=50', validationText: TEXT + ' ' }) },
    ],
    wrong: [
      { name: 'rule >0 only', build: priceField({ validationRule: '>0', validationText: TEXT }), checkId: 't04-rule', fragment: 'accepts 50.01' },
      { name: 'rule <=50 only', build: priceField({ validationRule: '<=50', validationText: TEXT }), checkId: 't04-rule', fragment: 'accepts -1' },
      { name: 'boundary excluded: >0 And <50', build: priceField({ validationRule: '>0 And <50', validationText: TEXT }), checkId: 't04-rule', fragment: 'rejects 0' },
      { name: 'validation text missing', build: priceField({ validationRule: 'Between 0 And 50' }), checkId: 't04-text', fragment: 'Validation text' },
      { name: 'rule missing', build: priceField({ validationText: TEXT }), checkId: 't04-rule', fragment: 'no validation rule' },
    ],
  },
  t05: {
    correct: mask('>LL0000'),
    equivalent: [
      { name: 'mask without capitals', build: mask('LL0000') },
      { name: 'mask with letters stored with literals section', build: mask('LL0000;0;_') },
    ],
    wrong: [
      { name: 'no input mask', build: mask(undefined), checkId: 't05-mask', fragment: 'input mask' },
      { name: 'digits only', build: mask('000000'), checkId: 't05-mask', fragment: 'input mask' },
      { name: 'one letter then five digits', build: mask('L00000'), checkId: 't05-mask', fragment: 'input mask' },
    ],
  },
}
