import { forwardRef, useEffect, useRef, useState, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { takePendingKeys } from '../canvas/pendingKeys'

/**
 * Text fields whose value lives in the board store. While focused they own their text, so
 * keystrokes are never overwritten by a stale value travelling back through the store. When not
 * focused they follow the store (undo, snapshot restore, edits elsewhere).
 */
function useLive(value: string, onValue: (v: string) => void) {
  const [local, setLocal] = useState(value)
  const localRef = useRef(value)
  const focused = useRef(false)
  const latestProp = useRef(value)
  latestProp.current = value
  useEffect(() => {
    if (focused.current || value === localRef.current) return
    localRef.current = value
    setLocal(value)
  }, [value])
  return {
    local,
    set(v: string) {
      localRef.current = v
      setLocal(v)
      onValue(v)
    },
    current: () => localRef.current,
    focus() {
      focused.current = true
    },
    blur() {
      focused.current = false
      // Catch up with the store once the user stops typing here.
      setTimeout(() => {
        if (!focused.current && latestProp.current !== localRef.current && latestProp.current !== undefined) {
          localRef.current = latestProp.current
          setLocal(latestProp.current)
        }
      }, 30)
    }
  }
}

type Extra = { value: string; onValue(v: string): void; takeTyped?: boolean }
type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & Extra
type AreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & Extra

function absorbPending(el: HTMLInputElement | HTMLTextAreaElement, live: ReturnType<typeof useLive>, multiline: boolean): void {
  let p = takePendingKeys()
  if (!multiline) p = p.replace(/\n/g, '')
  if (!p) return
  const v = live.current() + p
  // Write through to the DOM now so the next native keystroke appends to it.
  el.value = v
  el.setSelectionRange(v.length, v.length)
  live.set(v)
}

/** With takeTyped, keys typed before the field had focus (see pendingKeys) are appended on focus. */
export const LiveInput = forwardRef<HTMLInputElement, InputProps>(function LiveInput({ value, onValue, takeTyped, onFocus, onBlur, ...rest }, ref) {
  const live = useLive(value, onValue)
  return (
    <input
      ref={ref}
      {...rest}
      value={live.local}
      onChange={(e) => live.set(e.target.value)}
      onFocus={(e) => {
        live.focus()
        if (takeTyped) absorbPending(e.currentTarget, live, false)
        onFocus?.(e)
      }}
      onBlur={(e) => {
        live.blur()
        onBlur?.(e)
      }}
    />
  )
})

export const LiveTextarea = forwardRef<HTMLTextAreaElement, AreaProps>(function LiveTextarea({ value, onValue, takeTyped, onFocus, onBlur, ...rest }, ref) {
  const live = useLive(value, onValue)
  return (
    <textarea
      ref={ref}
      {...rest}
      value={live.local}
      onChange={(e) => live.set(e.target.value)}
      onFocus={(e) => {
        live.focus()
        if (takeTyped) absorbPending(e.currentTarget, live, true)
        onFocus?.(e)
      }}
      onBlur={(e) => {
        live.blur()
        onBlur?.(e)
      }}
    />
  )
})
