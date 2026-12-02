import { describe, expect, it } from 'vitest'
import { generateForm, sourceFields, uniqueObjectName } from '../../src/forms/generate'
import type { FormControl, FormDef, QueryDef, Table } from '../../src/model/types'
import { starterLibrary } from '../../src/starter/library'
import type { Workspace } from '../../src/workspace/types'
import { newWorkspace } from '../../src/workspace/workspace'

const tblPets: Table = {
  name: 'tblPets',
  fields: [
    { name: 'PetID', type: 'AutoNumber' },
    { name: 'PetName', type: 'ShortText' },
    { name: 'Species', type: 'ShortText', lookupValues: ['Cat', 'Dog', 'Rabbit'] },
    { name: 'Notes', type: 'LongText' },
    { name: 'Weight', type: 'Number' },
    { name: 'Fee', type: 'Currency' },
    { name: 'Born', type: 'DateTime' },
    { name: 'Insured', type: 'YesNo' },
  ],
  primaryKey: ['PetID'],
}

const qryCats: QueryDef = {
  name: 'qryCats',
  sources: ['tblPets'],
  joins: [],
  columns: [
    { field: 'PetName', table: 'tblPets', show: true, criteria: [] },
    { field: 'Species', table: 'tblPets', show: true, criteria: ["'Cat'"] },
    { field: 'Insured', table: 'tblPets', show: true, criteria: [] },
  ],
  totals: false,
}

function ws(): Workspace {
  const base = newWorkspace(starterLibrary.model, starterLibrary.data)
  return {
    ...base,
    model: { ...base.model, tables: [...base.model.tables, tblPets], queries: [qryCats] },
    data: { ...base.data, tblPets: [] },
    autoCounters: { ...base.autoCounters, tblPets: 0 },
  }
}

const all = (def: FormDef): FormControl[] => [...def.header.controls, ...def.detail.controls, ...def.footer.controls]
const byName = (def: FormDef, name: string) => all(def).find((c) => c.name === name)

describe('generateForm: columnar', () => {
  const def = generateForm({ name: 'frmPets', source: 'tblPets', fields: ['PetName', 'Species', 'Insured'], layout: 'columnar' }, ws())

  it('is a single form 400 wide on the source, with the title in the Form Header', () => {
    expect(def.name).toBe('frmPets')
    expect(def.source).toBe('tblPets')
    expect(def.defaultView).toBe('single')
    expect(def.width).toBe(400)
    expect(def.header.height).toBe(48)
    expect(def.header.controls).toHaveLength(1)
    const title = def.header.controls[0]
    expect(title.kind).toBe('label')
    expect(title.caption).toBe('frmPets')
    expect(title.style).toMatchObject({ bold: true, fontSize: 16 })
    expect(def.footer).toEqual({ height: 0, controls: [] })
  })

  it('places a label at x 16 (w 120) and a bound control at x 144 per field, 32px apart', () => {
    expect(def.detail.height).toBe(16 + 32 * 3)
    const lbl = ['lblPetName', 'lblSpecies', 'lblInsured'].map((n) => byName(def, n)!)
    expect(lbl.map((l) => l.kind)).toEqual(['label', 'label', 'label'])
    expect(lbl.map((l) => l.caption)).toEqual(['PetName', 'Species', 'Insured'])
    expect(lbl.map((l) => [l.rect.x, l.rect.w])).toEqual([
      [16, 120],
      [16, 120],
      [16, 120],
    ])
    expect(lbl[1].rect.y - lbl[0].rect.y).toBe(32)
    expect(lbl[2].rect.y - lbl[1].rect.y).toBe(32)

    const txt = byName(def, 'txtPetName')!
    expect(txt).toMatchObject({ kind: 'textbox', source: 'PetName', rect: { x: 144, w: 220, y: lbl[0].rect.y } })
  })

  it('a Yes/No field gets a check box (w 24), a lookup field a combo box with the field’s values', () => {
    const chk = byName(def, 'chkInsured')!
    expect(chk).toMatchObject({ kind: 'checkbox', source: 'Insured', rect: { x: 144, w: 24 } })
    const cbo = byName(def, 'cboSpecies')!
    expect(cbo).toMatchObject({ kind: 'combobox', source: 'Species', rect: { x: 144, w: 220 }, rowSource: ['Cat', 'Dog', 'Rabbit'] })
    // copied, not shared with the table
    expect(cbo.rowSource).not.toBe(tblPets.fields[2].lookupValues)
  })

  it('uses the given title', () => {
    const t = generateForm({ name: 'frmPets', source: 'tblPets', fields: ['PetName'], layout: 'columnar', title: 'Our Pets' }, ws())
    expect(t.header.controls[0].caption).toBe('Our Pets')
  })
})

describe('generateForm: tabular', () => {
  const fields = ['PetName', 'Notes', 'Weight', 'Fee', 'Born', 'Insured']
  const def = generateForm({ name: 'frmPetList', source: 'tblPets', fields, layout: 'tabular' }, ws())

  it('is a continuous form; labels sit in the Form Header beneath the title, aligned with the detail controls', () => {
    expect(def.defaultView).toBe('continuous')
    expect(def.detail.height).toBe(28)
    const title = def.header.controls[0]
    expect(title.caption).toBe('frmPetList')
    const labels = def.header.controls.slice(1)
    expect(labels.map((l) => l.caption)).toEqual(fields)
    for (const l of labels) expect(l.rect.y).toBeGreaterThanOrEqual(title.rect.y + title.rect.h)
    expect(def.header.height).toBeGreaterThanOrEqual(Math.max(...labels.map((l) => l.rect.y + l.rect.h)))
    const controls = def.detail.controls
    expect(controls.map((c) => c.source)).toEqual(fields)
    expect(controls.map((c) => c.rect.x)).toEqual(labels.map((l) => l.rect.x))
    for (const c of controls) expect(c.rect.y + c.rect.h).toBeLessThanOrEqual(28)
  })

  it('column widths come from the field type', () => {
    const labels = def.header.controls.slice(1)
    expect(labels.map((l) => l.rect.w)).toEqual([120, 160, 80, 90, 100, 60])
    // columns do not overlap, left to right
    for (let i = 1; i < labels.length; i++) expect(labels[i].rect.x).toBeGreaterThanOrEqual(labels[i - 1].rect.x + labels[i - 1].rect.w)
    expect(def.width).toBeGreaterThanOrEqual(labels[labels.length - 1].rect.x + labels[labels.length - 1].rect.w)
    expect(byName(def, 'chkInsured')?.kind).toBe('checkbox')
  })
})

describe('generateForm: edge cases', () => {
  it('an empty field list still gives a form with its title', () => {
    for (const layout of ['columnar', 'tabular'] as const) {
      const def = generateForm({ name: 'frmEmpty', source: 'tblPets', fields: [], layout }, ws())
      expect(def.detail.controls).toEqual([])
      expect(def.header.controls).toHaveLength(1)
      expect(def.name).toBe('frmEmpty')
    }
    expect(generateForm({ name: 'f', source: 'tblPets', fields: [], layout: 'columnar' }, ws()).detail.height).toBe(16)
  })

  it('control ids are unique, and so are control names (even when field names clash with each other)', () => {
    const w = ws()
    const odd: Table = {
      name: 'tblOdd',
      fields: [
        { name: 'Title', type: 'ShortText' },
        { name: 'Auto_Header0', type: 'ShortText' },
        { name: 'txtA', type: 'ShortText' },
        { name: 'A', type: 'ShortText' },
      ],
      primaryKey: [],
    }
    const w2 = { ...w, model: { ...w.model, tables: [...w.model.tables, odd] }, data: { ...w.data, tblOdd: [] } }
    for (const layout of ['columnar', 'tabular'] as const) {
      const def = generateForm({ name: 'frmOdd', source: 'tblOdd', fields: ['Title', 'Auto_Header0', 'txtA', 'A'], layout }, w2)
      const ids = all(def).map((c) => c.id)
      expect(new Set(ids).size).toBe(ids.length)
      const names = all(def).map((c) => c.name.toLowerCase())
      expect(new Set(names).size).toBe(names.length)
    }
    const big = generateForm({ name: 'f', source: 'tblPets', fields: tblPets.fields.map((f) => f.name), layout: 'tabular' }, w)
    const ids = all(big).map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('fields of a query source come from its columns; a lookup field keeps its combo box', () => {
    expect(sourceFields(ws(), 'qryCats').map((f) => f.name)).toEqual(['PetName', 'Species', 'Insured'])
    const def = generateForm({ name: 'frmCats', source: 'qryCats', fields: ['PetName', 'Species', 'Insured'], layout: 'columnar' }, ws())
    expect(def.source).toBe('qryCats')
    expect(def.detail.controls.filter((c) => c.kind !== 'label').map((c) => c.kind)).toEqual(['textbox', 'combobox', 'checkbox'])
  })

  it('table fields in table order; any case of the source name; a missing source has no fields', () => {
    expect(sourceFields(ws(), 'TBLPETS').map((f) => f.name)).toEqual(tblPets.fields.map((f) => f.name))
    expect(generateForm({ name: 'f', source: 'TBLPETS', fields: ['PetName'], layout: 'columnar' }, ws()).source).toBe('tblPets')
    expect(sourceFields(ws(), 'tblNope')).toEqual([])
    const def = generateForm({ name: 'frmX', source: 'tblNope', fields: ['A'], layout: 'columnar' }, ws())
    expect(def.detail.controls).toEqual([])
  })

  it('fields not in the source are left out, and the field’s own spelling is used', () => {
    const def = generateForm({ name: 'f', source: 'tblPets', fields: ['petname', 'Gone'], layout: 'columnar' }, ws())
    expect(def.detail.controls.map((c) => c.source ?? c.caption)).toEqual(['PetName', 'PetName'])
  })

  it('does not change the workspace or the field list it was given', () => {
    const w = ws()
    const before = JSON.stringify(w.model)
    const fields = ['PetName', 'Species']
    generateForm({ name: 'f', source: 'tblPets', fields, layout: 'tabular' }, w)
    expect(JSON.stringify(w.model)).toBe(before)
    expect(fields).toEqual(['PetName', 'Species'])
  })
})

describe('uniqueObjectName', () => {
  it('keeps a free name, else adds the first free number (names are shared by every kind of object)', () => {
    const w = ws()
    expect(uniqueObjectName(w, 'frmPets')).toBe('frmPets')
    expect(uniqueObjectName(w, 'tblPets')).toBe('tblPets1')
    expect(uniqueObjectName(w, 'QRYCATS')).toBe('QRYCATS1')
    const withForm = { ...w, model: { ...w.model, forms: [generateForm({ name: 'tblPets1', source: 'tblPets', fields: [], layout: 'columnar' }, w)] } }
    expect(uniqueObjectName(withForm, 'tblPets')).toBe('tblPets2')
    expect(uniqueObjectName(w, 'frmPets', ['FRMPETS', 'frmPets1'])).toBe('frmPets2')
  })

  it('a taken name ending in a number counts on from it (Report1 → Report2, not Report11)', () => {
    const w = ws()
    expect(uniqueObjectName(w, 'Report1', ['Report1'])).toBe('Report2')
    expect(uniqueObjectName(w, 'report1', ['Report1', 'REPORT2'])).toBe('report3')
    expect(uniqueObjectName(w, 'Report1')).toBe('Report1')
    expect(uniqueObjectName(w, 'Report09', ['Report09'])).toBe('Report10')
  })
})
