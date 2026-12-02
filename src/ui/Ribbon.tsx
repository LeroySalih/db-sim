// Simplified ribbon: only the commands v1 supports, with Access's names and positions.
// Contextual groups (Tasks 9, 11, 13) come from the active document via `contextual`.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { errorDialog, useApp } from '../app/store'
import { VIEWS_OF, type DocView, type MenuItem } from '../app/state'
import { saveFirstMessage, useCommands } from './commands'
import { DesignIcon, FormIcon, QueryIcon, RelationshipsIcon, ReportIcon, ViewIcon, WizardIcon } from './icons'
import { useViewHost, type RibbonGroup } from './viewHost'

const BASE_TABS = ['File', 'Home', 'Create', 'Database Tools'] as const

const VIEW_LABELS: Record<DocView, string> = {
  datasheet: 'Datasheet View',
  design: 'Design View',
  sql: 'SQL View',
  form: 'Form View',
  preview: 'Print Preview',
}

interface Props {
  /** Contextual groups of the active document; `invoke` runs one of their commands. */
  contextual: RibbonGroup[]
  invoke: (groupId: string, commandId: string) => void
  /** True while a modal shows: the ribbon cannot be used. */
  inert?: boolean
}

export function Ribbon({ contextual, invoke, inert }: Props) {
  const { state, dispatch, getState, confirm } = useApp()
  const cmd = useCommands()
  const host = useViewHost()
  const [selected, setSelected] = useState<string>('Home')
  const viewButton = useRef<HTMLButtonElement>(null)

  const contextualTabs = [...new Set(contextual.map((g) => g.tab ?? 'Design'))]
  const tabs = [...BASE_TABS, ...contextualTabs]
  const contextKey = contextualTabs.join('|')

  // Like Access, a newly shown contextual tab is selected; a tab that disappears falls back to Home.
  const prevContext = useRef('')
  useEffect(() => {
    if (contextKey && contextKey !== prevContext.current) setSelected(contextKey.split('|')[0])
    prevContext.current = contextKey
  }, [contextKey])
  const current = tabs.includes(selected) ? selected : 'Home'

  const active = state.docs.find((d) => d.id === state.activeId) ?? null
  const views: readonly DocView[] = !active || active.kind === 'relationships' ? [] : VIEWS_OF[active.kind]

  const openViewMenu = () => {
    if (!active || active.kind === 'relationships') return
    const r = viewButton.current?.getBoundingClientRect()
    const items: MenuItem[] = views.map((v) => ({
      label: VIEW_LABELS[v],
      onSelect: async () => {
        // The view may refuse (e.g. Task 9: an unsaved table design must be saved first).
        const canSwitch = host.handlersFor(active.id).canSwitchView
        if (canSwitch && !(await canSwitch(v))) return
        // A new form or report that is still unsaved (the view did not save it) has nothing to show.
        const now = getState().docs.find((d) => d.id === active.id)
        if (now && (now.kind === 'form' || now.kind === 'report') && now.isNew && v !== 'design') {
          await confirm(errorDialog(saveFirstMessage(now.kind)))
          return
        }
        dispatch({ type: 'setView', id: active.id, view: v })
      },
    }))
    dispatch({ type: 'showMenu', menu: { x: r?.left ?? 0, y: r?.bottom ?? 0, items, label: 'View' } })
  }

  const onTabKey = (e: KeyboardEvent, i: number) => {
    let next = -1
    if (e.key === 'ArrowRight') next = (i + 1) % tabs.length
    else if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length
    if (next < 0) return
    e.preventDefault()
    setSelected(tabs[next])
    document.getElementById(`ribbon-tab-${next}`)?.focus()
  }

  const panel = (): ReactNode => {
    switch (current) {
      case 'File':
        // Saves the active document through the handler its view published (e.g. Table Design).
        return (
          <Group label="Save">
            <Command
              label="Save"
              disabled={!active || active.kind === 'relationships'}
              onClick={() => {
                if (active) void host.handlersFor(active.id).onSave?.()
              }}
            />
          </Group>
        )
      case 'Home':
        return (
          <Group label="Views">
            <Command
              ref={viewButton}
              label="View"
              icon={<ViewIcon width={24} height={24} />}
              disabled={views.length === 0}
              hasPopup
              onClick={openViewMenu}
            />
          </Group>
        )
      case 'Create':
        return (
          <>
            <Group label="Tables">
              <Command label="Table Design" icon={<DesignIcon width={24} height={24} />} onClick={cmd.newTable} />
            </Group>
            <Group label="Queries">
              <Command label="Query Design" icon={<QueryIcon width={24} height={24} />} onClick={cmd.newQuery} />
            </Group>
            <Group label="Forms">
              <Command label="Form" icon={<FormIcon width={24} height={24} />} onClick={() => void cmd.newForm('quick')} />
              <Command label="Form Design" icon={<DesignIcon width={24} height={24} />} onClick={() => void cmd.newForm('blank')} />
              <Command label="Form Wizard" icon={<WizardIcon width={24} height={24} />} onClick={() => void cmd.newForm('wizard')} />
            </Group>
            <Group label="Reports">
              <Command label="Report" icon={<ReportIcon width={24} height={24} />} onClick={() => void cmd.newReport('quick')} />
              <Command label="Report Design" icon={<DesignIcon width={24} height={24} />} onClick={() => void cmd.newReport('blank')} />
              <Command label="Report Wizard" icon={<WizardIcon width={24} height={24} />} onClick={() => void cmd.newReport('wizard')} />
            </Group>
          </>
        )
      case 'Database Tools':
        return (
          <Group label="Relationships">
            <Command
              label="Relationships"
              icon={<RelationshipsIcon width={24} height={24} />}
              onClick={cmd.openRelationships}
            />
          </Group>
        )
      default:
        return contextual
          .filter((g) => (g.tab ?? 'Design') === current)
          .map((g) => (
            <Group key={g.id} label={g.label}>
              {g.commands.map((c) => (
                <Command
                  key={c.id}
                  label={c.label}
                  icon={c.icon}
                  disabled={c.disabled}
                  pressed={c.pressed}
                  onClick={() => invoke(g.id, c.id)}
                />
              ))}
            </Group>
          ))
    }
  }

  const currentIndex = tabs.indexOf(current)
  return (
    <section className="ribbon" aria-label="Ribbon" inert={inert}>
      <div className="ribbon-tabs" role="tablist" aria-label="Ribbon">
        {tabs.map((t, i) => (
          <button
            key={t}
            id={`ribbon-tab-${i}`}
            type="button"
            role="tab"
            aria-selected={t === current}
            aria-controls="ribbon-panel"
            tabIndex={t === current ? 0 : -1}
            className={`ribbon-tab${t === 'File' ? ' file' : ''}${i >= BASE_TABS.length ? ' contextual' : ''}`}
            onClick={() => setSelected(t)}
            onKeyDown={(e) => onTabKey(e, i)}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="ribbon-panel" role="tabpanel" id="ribbon-panel" aria-labelledby={`ribbon-tab-${currentIndex}`}>
        {panel()}
      </div>
    </section>
  )
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ribbon-group" role="group" aria-label={label}>
      <div className="ribbon-group-commands">{children}</div>
      <div className="ribbon-group-label" aria-hidden="true">
        {label}
      </div>
    </div>
  )
}

interface CommandProps {
  label: string
  icon?: ReactNode
  onClick: () => void
  disabled?: boolean
  pressed?: boolean
  hasPopup?: boolean
  ref?: Ref<HTMLButtonElement>
}

function Command({ label, icon, onClick, disabled, pressed, hasPopup, ref }: CommandProps) {
  return (
    <button
      ref={ref}
      type="button"
      className="ribbon-command"
      disabled={disabled}
      aria-pressed={pressed}
      aria-haspopup={hasPopup ? 'menu' : undefined}
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
    </button>
  )
}
