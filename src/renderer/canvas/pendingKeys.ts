/**
 * Keys typed right after a node enters edit mode, before its text box has focus.
 * The node consumes them when it focuses so no keystroke is lost or misread as a shortcut.
 */
let buffer = ''

export function pushPendingKey(k: string): void {
  buffer += k
}

export function takePendingKeys(): string {
  const b = buffer
  buffer = ''
  return b
}

export function clearPendingKeys(): void {
  buffer = ''
}

/** Focuses the text box of the node being edited, if it is in the DOM yet. */
export function focusEditingInput(nodeId: string): boolean {
  const root = document.querySelector(`.react-flow__node[data-id="${CSS.escape(nodeId)}"]`)
  const el = root?.querySelector<HTMLElement>('textarea, input:not([type=checkbox]):not([type=color]), [contenteditable="true"]')
  if (!el) return false
  el.focus()
  return document.activeElement === el
}

/**
 * Focuses an element as soon as it can take focus. New nodes stay hidden until React Flow has
 * measured them, and hidden elements refuse focus, so this retries for a few frames.
 */
export function focusSoon(get: () => HTMLElement | null | undefined, onFocused?: (el: HTMLElement) => void, tries = 40): void {
  const tick = (): void => {
    const el = get()
    if (el) {
      if (document.activeElement !== el) el.focus({ preventScroll: true })
      if (document.activeElement === el || el.contains(document.activeElement)) {
        onFocused?.(el)
        return
      }
    }
    if (--tries > 0) setTimeout(tick, 16)
  }
  tick()
}
