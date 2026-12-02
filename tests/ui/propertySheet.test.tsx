// @vitest-environment jsdom
// Table Design property sheet (Task 10): properties by data type, named formats, Indexed wording,
// the Lookup tab, validation-rule checking and saving with the table.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { useApp } from '../../src/app/store'
import type { DatabaseModel, Dataset, Table } from '../../src/model/types'
import { starterLibrary } from '../../src/starter/library'
import { registerView } from '../../src/ui/Shell'
import { newWorkspace } from '../../src/workspace/workspace'

function Probe() {
  const { state } = useApp()
  return <pre data-testid="probe">{JSON.stringify({ model: state.ws.model, data: state.ws.data })}</pre>
}
let restore: (() => void)[] = []
beforeEach(() => {
  restore = [registerView('relationships', Probe)]
})
afterEach(() => restore.forEach((r) => r()))

type User = ReturnType<typeof userEvent.setup>

function setup() {
  const user = userEvent.setup()
  render(<App initialWorkspace={newWorkspace(starterLibrary.model, starterLibrary.data)} />)
  return user
}

async function withProbe(user: User) {
  await user.click(screen.getByRole('tab', { name: 'Database Tools' }))
  await user.click(screen.getByRole('button', { name: 'Relationships' }))
}
const saved = (): { model: DatabaseModel; data: Dataset } => JSON.parse(screen.getByTestId('probe').textContent ?? '{}')
const savedTable = (name: string): Table | undefined => saved().model.tables.find((t) => t.name === name)

async function openDesign(user: User, table: string) {
  await withProbe(user)
  const item = within(screen.getByRole('list', { name: 'Tables' })).getByText(table).closest('li') as HTMLElement
  await user.pointer({ keys: '[MouseRight]', target: item })
  await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
}

const grid = () => screen.getByRole('grid', { name: /Fields of/ })
const dataRows = () => within(grid()).getAllByRole('row').slice(1)
const nameInput = (r: number) => within(dataRows()[r]).getByRole('textbox', { name: 'Field Name' })
const typeSelect = (r: number) => within(dataRows()[r]).getByRole('combobox', { name: 'Data Type' })
const selector = (r: number) => within(dataRows()[r]).getByRole('rowheader')
const ribbonPanel = () => screen.getAllByRole('tabpanel').find((p) => p.id === 'ribbon-panel') as HTMLElement
const dialog = () => screen.findByRole('dialog')

const sheet = () => screen.getByRole('region', { name: 'Field Properties' })
const panel = () => within(sheet()).getByRole('tabpanel')
const labels = () => [...panel().querySelectorAll('label')].map((l) => l.textContent)
const prop = (name: string) => within(panel()).getByLabelText(name) as HTMLInputElement | HTMLSelectElement
const optionTexts = (name: string) => [...(prop(name) as HTMLSelectElement).options].map((o) => o.textContent)

/** Selects a field row (focusing its name input makes it the current row). */
const pick = async (user: User, r: number) => user.click(nameInput(r))
/** Types into a text property and commits it by leaving the control. */
async function enter(user: User, name: string, text: string) {
  const el = prop(name)
  await user.clear(el)
  if (text !== '') await user.type(el, text)
  await user.tab()
}
const save = async (user: User, r = 0) => {
  await pick(user, r)
  await user.keyboard('{Control>}s{/Control}')
}

describe('property sheet', () => {
  it('Short Text shows exactly the properties listed', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 1) // Title, Short Text 100
    expect(within(sheet()).getAllByRole('tab').map((t) => t.textContent)).toEqual(['General', 'Lookup'])
    expect(within(sheet()).getByRole('tablist')).toBeInTheDocument()
    expect(labels()).toEqual([
      'Field Size',
      'Format',
      'Input Mask',
      'Default Value',
      'Validation Rule',
      'Validation Text',
      'Required',
      'Indexed',
    ])
    expect(prop('Field Size')).toHaveValue(100)
    await pick(user, 2)
    expect(prop('Field Size')).toHaveValue(60)
  })

  it('the other types list their own properties', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 4) // Price: Currency
    expect(labels()).toEqual(['Format', 'Default Value', 'Validation Rule', 'Validation Text', 'Required', 'Indexed'])
    await pick(user, 5) // Published: Date/Time
    expect(labels()).toEqual(['Format', 'Input Mask', 'Default Value', 'Validation Rule', 'Validation Text', 'Required', 'Indexed'])
    await pick(user, 0) // BookID: AutoNumber
    expect(labels()).toEqual(['Format', 'Indexed'])
    await user.selectOptions(typeSelect(1), 'Long Text')
    await pick(user, 1)
    expect(labels()).toEqual(['Format', 'Default Value', 'Validation Rule', 'Validation Text', 'Required'])
    await user.selectOptions(typeSelect(1), 'Number')
    await pick(user, 1)
    expect(labels()).toEqual(['Field Size', 'Format', 'Default Value', 'Validation Rule', 'Validation Text', 'Required', 'Indexed'])
    expect(prop('Field Size')).toHaveValue('LongInteger')
    expect(optionTexts('Field Size')).toEqual(['Byte', 'Integer', 'Long Integer', 'Single', 'Double'])
    expect(optionTexts('Format').filter(Boolean)).toEqual(['General Number', 'Fixed', 'Standard', 'Percent', 'Currency'])
  })

  it('Yes/No shows only Format and Default Value', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 6) // InStock
    expect(labels()).toEqual(['Format', 'Default Value'])
  })

  it('changing type removes inapplicable properties', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 1)
    await enter(user, 'Input Mask', 'AAA')
    await enter(user, 'Default Value', 'None')
    await user.selectOptions(typeSelect(1), 'Yes/No')
    await pick(user, 1)
    expect(labels()).toEqual(['Format', 'Default Value'])
    expect(prop('Default Value')).toHaveValue('None')
    await user.selectOptions(typeSelect(1), 'Short Text')
    await pick(user, 1)
    expect(prop('Input Mask')).toHaveValue('') // it did not come back
    expect(prop('Default Value')).toHaveValue('None') // it was applicable throughout, so it was kept
    expect(prop('Field Size')).toHaveValue(255)
  })

  it('field size is limited to 1-255', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 1)
    await enter(user, 'Field Size', '300')
    expect(prop('Field Size')).toHaveValue(255)
    await enter(user, 'Field Size', '0')
    expect(prop('Field Size')).toHaveValue(1)
    await enter(user, 'Field Size', '40')
    expect(prop('Field Size')).toHaveValue(40)
    await save(user, 2)
    await withProbe(user)
    await waitFor(() => expect(savedTable('tblBooks')?.fields[1].fieldSize).toBe(40))
  })

  it('format choices for Date/Time are the seven named formats', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 5)
    expect(optionTexts('Format').filter(Boolean)).toEqual([
      'General Date',
      'Long Date',
      'Medium Date',
      'Short Date',
      'Long Time',
      'Medium Time',
      'Short Time',
    ])
    await user.selectOptions(prop('Format'), 'Long Date')
    await save(user)
    await waitFor(() => expect(savedTable('tblBooks')?.fields[5].format).toBe('Long Date'))
  })

  it('Indexed choices use the Access wording', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 1)
    expect(optionTexts('Indexed')).toEqual(['No', 'Yes (Duplicates OK)', 'Yes (No Duplicates)'])
    await user.selectOptions(prop('Indexed'), 'Yes (Duplicates OK)')
    await user.selectOptions(prop('Required'), 'Yes')
    await save(user, 2)
    await waitFor(() => expect(savedTable('tblBooks')?.fields[1]).toMatchObject({ indexed: 'YesDuplicates', required: true }))
  })

  it('a single-field primary key shows Indexed Yes (No Duplicates), read-only (I4)', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 0) // BookID, the primary key
    const indexed = prop('Indexed') as HTMLSelectElement
    expect(indexed.value).toBe('YesNoDuplicates')
    expect(indexed.selectedOptions[0].textContent).toBe('Yes (No Duplicates)')
    expect(indexed).toBeDisabled()
    await pick(user, 1) // Title, not a key
    expect(prop('Indexed')).toHaveValue('No')
    expect(prop('Indexed')).toBeEnabled()
  })

  it('Combo Box row source "a";"b" becomes lookupValues', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 3) // Genre
    await user.click(within(sheet()).getByRole('tab', { name: 'Lookup' }))
    expect(within(sheet()).getByRole('tab', { name: 'Lookup' })).toHaveAttribute('aria-selected', 'true')
    expect(optionTexts('Display Control')).toEqual(['Text Box', 'Combo Box'])
    expect(within(panel()).queryByLabelText('Row Source')).toBeNull()
    await user.selectOptions(prop('Display Control'), 'Combo Box')
    expect(optionTexts('Row Source Type')).toEqual(['Value List'])
    await enter(user, 'Row Source', '"a";"b"')
    expect(prop('Row Source')).toHaveValue('"a";"b"')
    await save(user)
    await waitFor(() => expect(savedTable('tblBooks')?.fields[3].lookupValues).toEqual(['a', 'b']))
  })

  it('quotes are optional in the row source', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 3)
    await user.click(within(sheet()).getByRole('tab', { name: 'Lookup' }))
    await user.selectOptions(prop('Display Control'), 'Combo Box')
    await enter(user, 'Row Source', 'Fiction; "Non; fiction" ;Poetry')
    await save(user)
    await waitFor(() => expect(savedTable('tblBooks')?.fields[3].lookupValues).toEqual(['Fiction', 'Non; fiction', 'Poetry']))
  })

  it('Text Box clears the list', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 3)
    await user.click(within(sheet()).getByRole('tab', { name: 'Lookup' }))
    await user.selectOptions(prop('Display Control'), 'Combo Box')
    await enter(user, 'Row Source', '"a";"b"')
    await save(user)
    await waitFor(() => expect(savedTable('tblBooks')?.fields[3].lookupValues).toEqual(['a', 'b']))
    await pick(user, 3)
    await user.selectOptions(prop('Display Control'), 'Text Box')
    expect(within(panel()).queryByLabelText('Row Source')).toBeNull()
    await save(user)
    await waitFor(() => expect(savedTable('tblBooks')?.fields[3].lookupValues).toBeUndefined())
    await pick(user, 3)
    await user.selectOptions(prop('Display Control'), 'Combo Box')
    expect(prop('Row Source')).toHaveValue('')
  })

  it('an unusable validation rule is refused with the reason', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 1)
    await enter(user, 'Validation Rule', '>= [[Other]')
    const d = await dialog()
    expect(d).toHaveTextContent("This validation rule can't be used:")
    await user.click(within(d).getByRole('button', { name: 'OK' }))
    // not committed, but still there to be corrected
    expect(prop('Validation Rule')).toHaveValue('>= [Other]')
    await enter(user, 'Validation Rule', '<>"zzzz"')
    expect(screen.queryByRole('dialog')).toBeNull()
    await save(user, 2)
    await waitFor(() => expect(savedTable('tblBooks')?.fields[1].validationRule).toBe('<>"zzzz"'))
  })

  it('a refused rule is not saved', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 1)
    await enter(user, 'Validation Rule', '>= [[Other]')
    await user.click(within(await dialog()).getByRole('button', { name: 'OK' }))
    await pick(user, 2) // move away, the refused text is dropped with the row
    await pick(user, 1)
    expect(prop('Validation Rule')).toHaveValue('')
    await user.selectOptions(prop('Required'), 'Yes') // something to save
    await save(user, 2)
    await waitFor(() => expect(savedTable('tblBooks')?.fields[1].required).toBe(true)) // the save happened
    expect(savedTable('tblBooks')?.fields[1].validationRule).toBeUndefined()
  })

  it('Ctrl+S commits a property still being typed, then saves it', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 1)
    await user.click(prop('Default Value'))
    await user.type(prop('Default Value'), 'Unknown')
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => expect(savedTable('tblBooks')?.fields[1].defaultValue).toBe('Unknown'))
  })

  it('Ctrl+S with an unusable rule being typed shows the reason and saves nothing', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 1)
    await user.selectOptions(prop('Required'), 'Yes') // a pending change that must not be saved
    await user.click(prop('Validation Rule'))
    await user.type(prop('Validation Rule'), '>= [[Other]')
    await user.keyboard('{Control>}s{/Control}')
    const d = await dialog()
    expect(d).toHaveTextContent("This validation rule can't be used:")
    await user.click(within(d).getByRole('button', { name: 'OK' }))
    expect(prop('Validation Rule')).toHaveValue('>= [Other]')
    expect(savedTable('tblBooks')?.fields[1].required).toBeUndefined()
    expect(savedTable('tblBooks')?.fields[1].validationRule).toBeUndefined()
  })

  it('Ctrl+S with a valid rule being typed saves the rule', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 4)
    await user.click(prop('Validation Rule'))
    await user.type(prop('Validation Rule'), '>=0')
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => expect(savedTable('tblBooks')?.fields[4].validationRule).toBe('>=0'))
  })

  it('a valid rule is committed and saved with the table', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await pick(user, 4) // Price
    await enter(user, 'Validation Rule', '>=0')
    await enter(user, 'Validation Text', 'Price cannot be negative')
    expect(screen.queryByRole('dialog')).toBeNull()
    await save(user)
    await waitFor(() =>
      expect(savedTable('tblBooks')?.fields[4]).toMatchObject({ validationRule: '>=0', validationText: 'Price cannot be negative' }),
    )
  })

  it('deleting the current last row moves the sheet to the new last row', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await user.click(selector(6)) // InStock, the last field
    expect(labels()).toEqual(['Format', 'Default Value'])
    await user.click(within(ribbonPanel()).getByRole('button', { name: 'Delete Rows' }))
    await user.click(within(await dialog()).getByRole('button', { name: 'Yes' }))
    await waitFor(() => expect(labels()).toEqual(['Format', 'Input Mask', 'Default Value', 'Validation Rule', 'Validation Text', 'Required', 'Indexed']))
  })

  it('deleting the only field leaves no property sheet', async () => {
    const user = setup()
    await withProbe(user)
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Table Design' }))
    await user.click(nameInput(0))
    await user.type(nameInput(0), 'A')
    await user.tab()
    await within(grid()).findByRole('combobox', { name: 'Data Type' }) // the name was committed
    await user.click(nameInput(0))
    expect(await within(sheet()).findByRole('tablist')).toBeInTheDocument()
    await user.click(selector(0))
    await user.click(within(ribbonPanel()).getByRole('button', { name: 'Delete Rows' }))
    await waitFor(() => expect(within(sheet()).queryByRole('tablist')).toBeNull())
  })
})
