// A place for one modal component at a time (e.g. Plan 4's Form and Report Wizards), opened by a
// create handler (see `registerCreateHandler` in ./commands). The component draws its own dialog
// (role="dialog", aria-modal, its name) and calls `close` when it is done. Message boxes
// (`confirm`) still show above it, so a wizard can ask or report an error.
//
// The host does the modal plumbing for every modal: while one shows, `modalOpen` is true (the shell
// makes the rest of the window `inert` and ignores Ctrl+S), focus moves into it (unless the
// component focused something inside itself) and Tab stays inside it, Escape closes it (a
// component that handles Escape itself calls preventDefault), and when it closes, focus goes back
// to what had it when the modal opened.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'

export type ModalRender = (close: () => void) => ReactNode

interface ModalApi {
  /** Shows `render(close)` until it calls `close` (replacing any modal already showing). */
  showModal: (render: ModalRender) => void
  /** True while a modal shows. */
  modalOpen: boolean
}

interface ModalState {
  current: { key: number; render: ModalRender } | null
  close: () => void
}

const ModalContext = createContext<ModalApi | null>(null)
const ModalStateContext = createContext<ModalState | null>(null)

export function ModalProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<ModalState['current']>(null)
  const opener = useRef<HTMLElement | null>(null)
  // Whether a modal is showing, kept outside React state so the opener is captured once, outside
  // any state updater (updaters may run twice).
  const showing = useRef(false)
  const showModal = useCallback((render: ModalRender) => {
    if (!showing.current) opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    showing.current = true
    setCurrent((c) => ({ key: (c?.key ?? 0) + 1, render }))
  }, [])
  const close = useCallback(() => {
    showing.current = false
    setCurrent(null)
  }, [])
  // Focus goes back to the opener once the modal has gone and the window is no longer inert.
  useEffect(() => {
    if (current !== null) return
    const el = opener.current
    opener.current = null
    if (el && el.isConnected) el.focus()
  }, [current])
  const modalOpen = current !== null
  const api = useMemo(() => ({ showModal, modalOpen }), [showModal, modalOpen])
  const st = useMemo(() => ({ current, close }), [current, close])
  return (
    <ModalContext.Provider value={api}>
      <ModalStateContext.Provider value={st}>{children}</ModalStateContext.Provider>
    </ModalContext.Provider>
  )
}

/** Where the shell draws the current modal (before the message-box host, so message boxes show above it). */
export function ModalOutlet() {
  const st = useContext(ModalStateContext)
  if (!st?.current) return null
  return <ModalSlot key={st.current.key} render={st.current.render} close={st.close} />
}

const TABBABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function ModalSlot({ render, close }: { render: ModalRender; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const tabbables = () =>
    Array.from(ref.current?.querySelectorAll<HTMLElement>(TABBABLE) ?? []).filter((el) => {
      // Of a radio group only the checked radio (or the first, if none is checked) is a Tab stop.
      if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || !el.name) return true
      const group = Array.from(ref.current?.querySelectorAll<HTMLInputElement>('input[type="radio"]') ?? []).filter((r) => r.name === el.name)
      const stop = group.find((r) => r.checked) ?? group[0]
      return el === stop
    })

  useLayoutEffect(() => {
    if (!ref.current?.contains(document.activeElement)) tabbables()[0]?.focus()
  }, [])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
      return
    }
    if (e.key !== 'Tab') return
    const items = tabbables()
    if (items.length === 0) return
    const i = items.indexOf(document.activeElement as HTMLElement)
    const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === -1 || i === items.length - 1 ? 0 : i + 1
    e.preventDefault()
    items[next].focus()
  }

  return (
    <div ref={ref} className="modal-layer" onKeyDown={onKeyDown}>
      {render(close)}
    </div>
  )
}

/** The modal host, or a no-op outside one (components rendered without the shell). */
export function useModalHost(): ModalApi {
  return useContext(ModalContext) ?? noModal
}

const noModal: ModalApi = { showModal: () => {}, modalOpen: false }
