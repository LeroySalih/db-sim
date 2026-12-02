// Pop-up menu for the current MenuSpec (navigation pane right-click, the ribbon's View list).
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { useApp } from '../app/store'
import type { MenuItem, MenuSpec } from '../app/state'

export function MenuHost() {
  const { state } = useApp()
  if (!state.menu) return null
  return <ContextMenu key={`${state.menu.x},${state.menu.y},${state.menu.items.length}`} menu={state.menu} />
}

function ContextMenu({ menu }: { menu: MenuSpec }) {
  const { dispatch } = useApp()
  const ref = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)

  const items = () => Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])

  useLayoutEffect(() => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    items()[0]?.focus()
    return () => {
      const active = document.activeElement
      const lost = !active || active === document.body || !active.isConnected
      if (lost && opener.current?.isConnected) opener.current.focus()
    }
  }, [])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) dispatch({ type: 'closeMenu' })
    }
    document.addEventListener('mousedown', onDown, true)
    return () => document.removeEventListener('mousedown', onDown, true)
  }, [dispatch])

  const close = () => {
    opener.current?.focus()
    dispatch({ type: 'closeMenu' })
  }

  const choose = (item: MenuItem) => {
    if (item.disabled) return
    close()
    item.onSelect()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const list = items()
    const i = list.indexOf(document.activeElement as HTMLElement)
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        list[(i + 1) % list.length]?.focus()
        break
      case 'ArrowUp':
        e.preventDefault()
        list[(i - 1 + list.length) % list.length]?.focus()
        break
      case 'Home':
        e.preventDefault()
        list[0]?.focus()
        break
      case 'End':
        e.preventDefault()
        list[list.length - 1]?.focus()
        break
      case 'Escape':
      case 'Tab':
        e.preventDefault()
        e.stopPropagation()
        close()
        break
    }
  }

  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      aria-label={menu.label}
      style={{ left: menu.x, top: menu.y }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {menu.items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          tabIndex={-1}
          disabled={item.disabled}
          onClick={() => choose(item)}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}
