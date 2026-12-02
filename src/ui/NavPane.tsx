// Navigation pane: All Objects, grouped into Tables, Queries, Forms and Reports, with the object right-click menu.
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { useApp } from '../app/store'
import { VIEWS_OF, type MenuItem, type ObjectKind } from '../app/state'
import { formsOf, reportsOf } from '../model/types'
import { useCommands } from './commands'
import { ChevronIcon, FormIcon, QueryIcon, ReportIcon, TableIcon } from './icons'

const byName = (a: string, b: string) => a.toLowerCase().localeCompare(b.toLowerCase())
const itemKey = (kind: ObjectKind, name: string) => `${kind}:${name}`
/** The view Open (double-click, Enter) shows: Datasheet, Form View or Print Preview. */
const openView = (kind: ObjectKind) => VIEWS_OF[kind][0]

export function NavPane() {
  const { state, dispatch } = useApp()
  const cmd = useCommands()
  const [collapsed, setCollapsed] = useState<Record<ObjectKind, boolean>>({ table: false, query: false, form: false, report: false })
  const [renaming, setRenaming] = useState<string | null>(null)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const paneRef = useRef<HTMLElement>(null)
  const selected = state.navSelection

  useEffect(() => {
    if (!focusKey) return
    paneRef.current?.querySelector<HTMLElement>(`[data-object="${CSS.escape(focusKey)}"]`)?.focus()
    setFocusKey(null)
  }, [focusKey])

  const groups: { kind: ObjectKind; label: string; names: string[]; Icon: typeof TableIcon }[] = [
    { kind: 'table', label: 'Tables', names: state.ws.model.tables.map((t) => t.name).sort(byName), Icon: TableIcon },
    { kind: 'query', label: 'Queries', names: state.ws.model.queries.map((q) => q.name).sort(byName), Icon: QueryIcon },
    { kind: 'form', label: 'Forms', names: formsOf(state.ws.model).map((f) => f.name).sort(byName), Icon: FormIcon },
    { kind: 'report', label: 'Reports', names: reportsOf(state.ws.model).map((r) => r.name).sort(byName), Icon: ReportIcon },
  ]

  const menuItems = (kind: ObjectKind, name: string): MenuItem[] => [
    { label: 'Open', onSelect: () => cmd.openObject(kind, name, openView(kind)) },
    { label: 'Design View', onSelect: () => cmd.openObject(kind, name, 'design') },
    ...(kind === 'query' ? [{ label: 'SQL View', onSelect: () => cmd.openObject(kind, name, 'sql') }] : []),
    { label: 'Rename', onSelect: () => setRenaming(itemKey(kind, name)) },
    { label: 'Delete', onSelect: () => void cmd.deleteObject(kind, name) },
  ]

  const showMenu = (kind: ObjectKind, name: string, x: number, y: number) =>
    dispatch({ type: 'showMenu', menu: { x, y, items: menuItems(kind, name), label: name } })

  const onContextMenu = (e: MouseEvent<HTMLElement>, kind: ObjectKind, name: string) => {
    e.preventDefault()
    e.currentTarget.focus()
    showMenu(kind, name, e.clientX, e.clientY)
  }

  const onItemKey = (e: KeyboardEvent<HTMLElement>, kind: ObjectKind, name: string) => {
    if (e.target !== e.currentTarget) return // keys typed in the rename box
    const el = e.currentTarget
    switch (e.key) {
      case 'Enter':
        e.preventDefault()
        cmd.openObject(kind, name, openView(kind))
        break
      case 'F2':
        e.preventDefault()
        setRenaming(itemKey(kind, name))
        break
      case 'Delete':
        e.preventDefault()
        void cmd.deleteObject(kind, name)
        break
      case 'ContextMenu':
      case 'F10':
        if (e.key === 'F10' && !e.shiftKey) break
        e.preventDefault()
        {
          const r = el.getBoundingClientRect()
          showMenu(kind, name, r.left + 16, r.bottom)
        }
        break
      case 'ArrowDown':
      case 'ArrowUp': {
        e.preventDefault()
        const all = Array.from(paneRef.current?.querySelectorAll<HTMLElement>('[data-object]') ?? [])
        const i = all.indexOf(el)
        all[e.key === 'ArrowDown' ? Math.min(i + 1, all.length - 1) : Math.max(i - 1, 0)]?.focus()
        break
      }
    }
  }

  const finishRename = async (kind: ObjectKind, oldName: string, newName: string, li: HTMLElement | null) => {
    setRenaming(null)
    li?.focus()
    const ok = await cmd.renameObject(kind, oldName, newName)
    setFocusKey(itemKey(kind, ok ? newName : oldName))
  }

  return (
    <nav className="nav-pane" aria-label="Navigation Pane" ref={paneRef}>
      <div className="nav-title">All Objects</div>
      {groups.map(({ kind, label, names, Icon }) => {
        const open = !collapsed[kind]
        return (
          <section key={kind} className="nav-group">
            <button
              type="button"
              className="nav-group-header"
              aria-expanded={open}
              onClick={() => setCollapsed((c) => ({ ...c, [kind]: !c[kind] }))}
            >
              <span className="nav-group-label">{label}</span>
              <ChevronIcon open={open} />
            </button>
            {open && (
              <ul aria-label={label} className="nav-list">
                {names.map((name) => {
                  const key = itemKey(kind, name)
                  return (
                    <li
                      key={key}
                      data-object={key}
                      tabIndex={0}
                      className={`nav-item${selected?.kind === kind && selected.name === name ? ' selected' : ''}`}
                      onFocus={(e) => {
                        if (e.target === e.currentTarget) dispatch({ type: 'selectObject', object: { kind, name } })
                      }}
                      onDoubleClick={() => cmd.openObject(kind, name, openView(kind))}
                      onContextMenu={(e) => onContextMenu(e, kind, name)}
                      onKeyDown={(e) => onItemKey(e, kind, name)}
                    >
                      <Icon className="nav-icon" />
                      {renaming === key ? (
                        <RenameBox name={name} onDone={(v, li) => void finishRename(kind, name, v, li)} />
                      ) : (
                        <span className="nav-name">{name}</span>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )
      })}
    </nav>
  )
}

function RenameBox({ name, onDone }: { name: string; onDone: (value: string, li: HTMLElement | null) => void }) {
  const done = useRef(false)
  const finish = (el: HTMLInputElement, value: string) => {
    if (done.current) return
    done.current = true
    onDone(value, el.closest('li'))
  }
  return (
    <input
      className="nav-rename"
      aria-label="Name"
      defaultValue={name}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          finish(e.currentTarget, e.currentTarget.value)
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          finish(e.currentTarget, name)
        }
      }}
      onBlur={(e) => finish(e.currentTarget, e.currentTarget.value)}
      onDoubleClick={(e) => e.stopPropagation()}
    />
  )
}
