// @vitest-environment jsdom
// Relationships window (Task 11): Show Table, table boxes, relationship lines with 1 / ∞, the
// Edit Relationships dialog, deleting a line, and the field drag hook.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { starterLibrary, starterLibraryNoRelationships } from '../../src/starter/library'
import { useFieldDrag } from '../../src/ui/relationships/useFieldDrag'
import { newWorkspace } from '../../src/workspace/workspace'

type User = ReturnType<typeof userEvent.setup>

const DELETE_QUESTION = 'Are you sure you want to permanently delete the selected relationship from your database?'
const MISMATCH = 'Relationship must be on the same number of fields with the same data types.'

function setup(lib = starterLibrary) {
  const user = userEvent.setup()
  render(<App initialWorkspace={newWorkspace(lib.model, lib.data)} />)
  return user
}

async function openRelationships(user: User) {
  await user.click(screen.getByRole('tab', { name: 'Database Tools' }))
  await user.click(screen.getByRole('button', { name: 'Relationships' }))
}

async function addTables(user: User, ...names: string[]) {
  const dlg = await screen.findByRole('dialog', { name: 'Show Table' })
  await user.selectOptions(within(dlg).getByRole('listbox', { name: 'Tables' }), names)
  await user.click(within(dlg).getByRole('button', { name: 'Add' }))
  await user.click(within(dlg).getByRole('button', { name: 'Close' }))
  for (const n of names) await screen.findByRole('group', { name: n })
}

const lines = () => screen.queryAllByRole('button', { name: /^Relationship between / })
const fieldItem = (table: string, field: string) =>
  within(screen.getByRole('list', { name: `${table} fields` })).getByText(field).closest('li') as HTMLElement
const editDialog = () => screen.getByRole('dialog', { name: 'Edit Relationships' })

describe('relationships window', () => {
  it('an empty window opens Show Table', async () => {
    const user = setup()
    await openRelationships(user)
    const dlg = await screen.findByRole('dialog', { name: 'Show Table' })
    const options = within(dlg).getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['tblBooks', 'tblLoans', 'tblMembers'])
  })

  it('adding tblBooks and tblLoans draws one line with 1 and ∞ when enforced', async () => {
    const user = setup()
    await openRelationships(user)
    await addTables(user, 'tblBooks', 'tblLoans')
    await waitFor(() => expect(lines()).toHaveLength(1))
    const line = lines()[0]
    expect(line).toHaveAccessibleName('Relationship between tblBooks.BookID and tblLoans.BookID')
    expect(within(line).getByText('1')).toBeInTheDocument()
    expect(within(line).getByText('∞')).toBeInTheDocument()
    // the key icon marks primary key fields
    expect(within(fieldItem('tblBooks', 'BookID')).getByLabelText('Primary key')).toBeInTheDocument()
    expect(within(fieldItem('tblLoans', 'BookID')).queryByLabelText('Primary key')).toBeNull()
  })

  it('Edit Relationships dialog opens pre-filled from the existing line', async () => {
    const user = setup()
    await openRelationships(user)
    await addTables(user, 'tblBooks', 'tblLoans')
    await waitFor(() => expect(lines()).toHaveLength(1))

    // Edit Relationships on the ribbon needs a selected line.
    expect(screen.getByRole('button', { name: 'Edit Relationships' })).toBeDisabled()
    await user.click(lines()[0])
    expect(screen.getByRole('button', { name: 'Edit Relationships' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Edit Relationships' }))

    const dlg = editDialog()
    expect(within(dlg).getByRole('combobox', { name: 'Table/Query' })).toHaveValue('tblBooks')
    expect(within(dlg).getByRole('combobox', { name: 'Related Table/Query' })).toHaveValue('tblLoans')
    expect(within(dlg).getByRole('combobox', { name: 'Table/Query field' })).toHaveValue('BookID')
    expect(within(dlg).getByRole('combobox', { name: 'Related Table/Query field' })).toHaveValue('BookID')
    expect(within(dlg).getByRole('checkbox', { name: 'Enforce Referential Integrity' })).toBeChecked()
    expect(within(dlg).getByRole('checkbox', { name: 'Cascade Update Related Fields' })).not.toBeChecked()
    expect(within(dlg).getByText('One-To-Many')).toBeInTheDocument()
    await user.click(within(dlg).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog', { name: 'Edit Relationships' })).toBeNull()

    // double-click opens it too; OK saves the change
    await user.dblClick(lines()[0])
    await user.click(within(editDialog()).getByRole('checkbox', { name: 'Cascade Delete Related Records' }))
    await user.click(within(editDialog()).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit Relationships' })).toBeNull())
    await user.dblClick(lines()[0])
    await waitFor(() =>
      expect(within(editDialog()).getByRole('checkbox', { name: 'Cascade Delete Related Records' })).toBeChecked(),
    )
  })

  it('cascade checkboxes are disabled until Enforce is ticked', async () => {
    const user = setup(starterLibraryNoRelationships)
    await openRelationships(user)
    await addTables(user, 'tblBooks', 'tblLoans')
    expect(lines()).toHaveLength(0)

    // Keyboard route: Enter on a field opens the dialog with that field and the other table.
    fieldItem('tblBooks', 'BookID').focus()
    await user.keyboard('{Enter}')
    const dlg = editDialog()
    expect(within(dlg).getByRole('combobox', { name: 'Table/Query' })).toHaveValue('tblBooks')
    expect(within(dlg).getByRole('combobox', { name: 'Related Table/Query' })).toHaveValue('tblLoans')
    expect(within(dlg).getByRole('combobox', { name: 'Related Table/Query field' })).toHaveValue('BookID')
    const enforce = within(dlg).getByRole('checkbox', { name: 'Enforce Referential Integrity' })
    const update = within(dlg).getByRole('checkbox', { name: 'Cascade Update Related Fields' })
    const del = within(dlg).getByRole('checkbox', { name: 'Cascade Delete Related Records' })
    expect(enforce).not.toBeChecked()
    expect(update).toBeDisabled()
    expect(del).toBeDisabled()
    await user.click(enforce)
    expect(update).toBeEnabled()
    expect(del).toBeEnabled()
    await user.click(update)
    await user.click(enforce)
    expect(update).toBeDisabled()
    expect(update).not.toBeChecked()

    await user.click(enforce)
    await user.click(within(dlg).getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(lines()).toHaveLength(1))
    expect(screen.queryByRole('dialog', { name: 'Edit Relationships' })).toBeNull()
    expect(within(lines()[0]).getByText('∞')).toBeInTheDocument()
  })

  it('creating with mismatched types shows the Plan 1 message and keeps the dialog open', async () => {
    const user = setup(starterLibraryNoRelationships)
    await openRelationships(user)
    await addTables(user, 'tblBooks', 'tblLoans')
    fieldItem('tblBooks', 'BookID').focus()
    await user.keyboard('{Enter}')
    await user.selectOptions(within(editDialog()).getByRole('combobox', { name: 'Related Table/Query field' }), 'LoanDate')
    await user.click(within(editDialog()).getByRole('button', { name: 'Create' }))

    const err = await screen.findByRole('dialog', { name: 'Database Practice' })
    expect(err).toHaveTextContent(MISMATCH)
    await user.click(within(err).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Database Practice' })).toBeNull())
    expect(editDialog()).toBeInTheDocument()
    expect(lines()).toHaveLength(0)
  })

  it('delete asks the exact confirmation', async () => {
    const user = setup()
    await openRelationships(user)
    await addTables(user, 'tblBooks', 'tblLoans')
    await waitFor(() => expect(lines()).toHaveLength(1))
    await user.click(lines()[0])

    await user.keyboard('{Delete}')
    let ask = await screen.findByRole('dialog', { name: 'Database Practice' })
    expect(ask).toHaveTextContent(DELETE_QUESTION)
    await user.click(within(ask).getByRole('button', { name: 'No' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Database Practice' })).toBeNull())
    expect(lines()).toHaveLength(1)

    await user.click(lines()[0])
    await user.keyboard('{Delete}')
    ask = await screen.findByRole('dialog', { name: 'Database Practice' })
    expect(ask).toHaveTextContent(DELETE_QUESTION)
    await user.click(within(ask).getByRole('button', { name: 'Yes' }))
    await waitFor(() => expect(lines()).toHaveLength(0))
  })

  it('dragging a field onto another table opens the dialog with the key side as the one side', async () => {
    const user = setup(starterLibraryNoRelationships)
    await openRelationships(user)
    await addTables(user, 'tblBooks', 'tblLoans')
    const from = fieldItem('tblLoans', 'BookID')
    const to = fieldItem('tblBooks', 'BookID')
    fireEvent.pointerDown(from, { button: 0, pointerId: 1, clientX: 300, clientY: 60 })
    fireEvent.pointerMove(to, { pointerId: 1, clientX: 60, clientY: 60 })
    expect(screen.getByTestId('drag-ghost')).toHaveTextContent('BookID')
    fireEvent.pointerUp(to, { pointerId: 1, clientX: 60, clientY: 60 })
    expect(screen.queryByTestId('drag-ghost')).toBeNull()

    const dlg = editDialog()
    expect(within(dlg).getByRole('combobox', { name: 'Table/Query' })).toHaveValue('tblBooks')
    expect(within(dlg).getByRole('combobox', { name: 'Related Table/Query' })).toHaveValue('tblLoans')
    expect(within(dlg).getByText('One-To-Many')).toBeInTheDocument()
    await user.click(within(dlg).getByRole('button', { name: 'Cancel' }))

    // dropping on the same table does nothing
    fireEvent.pointerDown(fieldItem('tblBooks', 'Title'), { button: 0, pointerId: 1 })
    fireEvent.pointerMove(to, { pointerId: 1, clientX: 20, clientY: 20 })
    fireEvent.pointerUp(to, { pointerId: 1 })
    expect(screen.queryByRole('dialog', { name: 'Edit Relationships' })).toBeNull()
  })
})

describe('useFieldDrag', () => {
  function Harness({ onDrop }: { onDrop: (a: string, b: string, c: string, d: string) => void }) {
    const { ghost, fieldProps } = useFieldDrag(onDrop)
    return (
      <div>
        <span {...fieldProps('A', 'x')}>A.x</span>
        <span {...fieldProps('A', 'y')}>A.y</span>
        <span {...fieldProps('B', 'z')}>B.z</span>
        <span>elsewhere</span>
        {ghost && <div data-testid="ghost" style={{ left: ghost.x, top: ghost.y }}>{`${ghost.table}.${ghost.field}`}</div>}
      </div>
    )
  }

  it('drag handlers call onDropField(fromTable, fromField, toTable, toField)', () => {
    const onDrop = vi.fn()
    render(<Harness onDrop={onDrop} />)
    const ax = screen.getByText('A.x')
    const bz = screen.getByText('B.z')
    fireEvent.pointerDown(ax, { button: 0, pointerId: 1, clientX: 5, clientY: 5 })
    expect(screen.queryByTestId('ghost')).toBeNull() // not until the pointer moves
    fireEvent.pointerMove(bz, { pointerId: 1, clientX: 50, clientY: 40 })
    expect(screen.getByTestId('ghost')).toHaveTextContent('A.x')
    fireEvent.pointerUp(bz, { pointerId: 1, clientX: 50, clientY: 40 })
    expect(onDrop).toHaveBeenCalledTimes(1)
    expect(onDrop).toHaveBeenCalledWith('A', 'x', 'B', 'z')
    expect(screen.queryByTestId('ghost')).toBeNull()
  })

  it('same-table drops, drops on itself, drops elsewhere and right-button drags do nothing', () => {
    const onDrop = vi.fn()
    render(<Harness onDrop={onDrop} />)
    const drag = (from: string, to: string, button = 0) => {
      act(() => {
        fireEvent.pointerDown(screen.getByText(from), { button, pointerId: 1, clientX: 0, clientY: 0 })
        fireEvent.pointerMove(screen.getByText(to), { pointerId: 1, clientX: 30, clientY: 30 })
        fireEvent.pointerUp(screen.getByText(to), { pointerId: 1, clientX: 30, clientY: 30 })
      })
    }
    drag('A.x', 'A.y')
    drag('A.x', 'A.x')
    drag('A.x', 'elsewhere')
    drag('A.x', 'B.z', 2)
    expect(onDrop).not.toHaveBeenCalled()
    expect(screen.queryByTestId('ghost')).toBeNull()
  })
})
