import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight } from 'lucide-react'

export interface MenuItem {
  label?: string
  icon?: ReactNode
  keys?: string
  run?: () => void
  danger?: boolean
  disabled?: boolean
  checked?: boolean
  submenu?: MenuItem[]
  /** A custom row (e.g. color swatches). Clicking inside does not close the menu unless it calls close. */
  render?: (close: () => void) => ReactNode
  separator?: boolean
}

export interface MenuState {
  x: number
  y: number
  items: MenuItem[]
}

function MenuList({ items, x, y, onClose, depth }: { items: MenuItem[]; x: number; y: number; onClose: () => void; depth: number }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  const [open, setOpen] = useState<number | null>(null)
  const [subPos, setSubPos] = useState({ x: 0, y: 0 })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const nx = x + r.width > window.innerWidth - 8 ? Math.max(8, (depth ? x - r.width * 2 : x - r.width)) : x
    const ny = y + r.height > window.innerHeight - 8 ? Math.max(8, window.innerHeight - r.height - 8) : y
    setPos({ x: nx, y: ny })
  }, [x, y, depth])

  return (
    <div className="pb-menu" ref={ref} style={{ left: pos.x, top: pos.y }} role="menu" onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) => {
        if (it.separator) return <div key={i} className="pb-menu-sep" />
        if (it.render) return <div key={i} className="pb-menu-custom">{it.render(onClose)}</div>
        return (
          <button
            key={i}
            role="menuitem"
            className={`pb-menu-item ${it.danger ? 'danger' : ''} ${open === i ? 'open' : ''}`}
            disabled={it.disabled}
            onMouseEnter={(e) => {
              if (it.submenu) {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                setSubPos({ x: r.right + 2, y: r.top - 4 })
                setOpen(i)
              } else setOpen(null)
            }}
            onClick={() => {
              if (it.submenu) return
              onClose()
              it.run?.()
            }}
          >
            <span className="pb-menu-icon">{it.checked ? '✓' : it.icon}</span>
            <span className="pb-menu-label">{it.label}</span>
            {it.keys && <kbd>{it.keys}</kbd>}
            {it.submenu && <ChevronRight size={14} />}
          </button>
        )
      })}
      {open !== null && items[open]?.submenu && (
        <MenuList items={items[open].submenu!} x={subPos.x} y={subPos.y} onClose={onClose} depth={depth + 1} />
      )}
    </div>
  )
}

export function ContextMenu({ menu, onClose }: { menu: MenuState | null; onClose: () => void }): JSX.Element | null {
  useEffect(() => {
    if (!menu) return
    const down = (e: MouseEvent): void => {
      if (!(e.target as HTMLElement).closest('.pb-menu')) onClose()
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', down, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', onClose)
    return () => {
      window.removeEventListener('mousedown', down, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', onClose)
    }
  }, [menu, onClose])
  if (!menu) return null
  return createPortal(<MenuList items={menu.items} x={menu.x} y={menu.y} onClose={onClose} depth={0} />, document.body)
}
