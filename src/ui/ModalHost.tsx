// A place for one modal component at a time (e.g. Plan 4's Form and Report Wizards), opened by a
// create handler (see `registerCreateHandler` in ./commands). The component draws its own dialog
// (role, focus trap, Escape) and calls `close` when it is done. Message boxes (`confirm`) still
// show above it, so a wizard can ask or report an error.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'

export type ModalRender = (close: () => void) => ReactNode

interface ModalApi {
  /** Shows `render(close)` until it calls `close` (replacing any modal already showing). */
  showModal: (render: ModalRender) => void
}

interface ModalState {
  current: { key: number; render: ModalRender } | null
  close: () => void
}

const ModalContext = createContext<ModalApi | null>(null)
const ModalStateContext = createContext<ModalState | null>(null)

export function ModalProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<ModalState['current']>(null)
  const showModal = useCallback((render: ModalRender) => {
    setCurrent((c) => ({ key: (c?.key ?? 0) + 1, render }))
  }, [])
  const close = useCallback(() => setCurrent(null), [])
  const api = useMemo(() => ({ showModal }), [showModal])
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

function ModalSlot({ render, close }: { render: ModalRender; close: () => void }) {
  return <>{render(close)}</>
}

/** The modal host, or a no-op outside one (components rendered without the shell). */
export function useModalHost(): ModalApi {
  return useContext(ModalContext) ?? noModal
}

const noModal: ModalApi = { showModal: () => {} }
