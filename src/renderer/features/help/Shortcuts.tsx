import { create } from 'zustand'
import { Modal } from '../../ui/dialogs'

export const useShortcuts = create<{ open: boolean; show(): void; hide(): void }>((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false })
}))

const GROUPS: { title: string; keys: [string, string][] }[] = [
  {
    title: 'Everywhere',
    keys: [
      ['Ctrl K', 'Search everything and run commands'],
      ['Ctrl Shift A', 'Quick add a task to the Inbox'],
      ['Ctrl F', 'Find on this board'],
      ['Ctrl S', 'Save now (it also saves on its own)'],
      ['Alt ← / Alt →', 'Back and forward between boards'],
      ['Ctrl ,', 'Settings']
    ]
  },
  {
    title: 'Canvas',
    keys: [
      ['Double-click', 'Add a node here'],
      ['N  S  T', 'Add a note, sticky note or checklist'],
      ['Enter', 'Edit or open the selected node'],
      ['Esc', 'Stop editing, then clear the selection'],
      ['Space + drag, middle drag', 'Pan'],
      ['Wheel', 'Zoom'],
      ['1  /  2', 'Fit everything / fit the selection'],
      ['G', 'Snap to grid on or off']
    ]
  },
  {
    title: 'Editing',
    keys: [
      ['Ctrl Z  /  Ctrl Y', 'Undo / redo'],
      ['Ctrl C  /  Ctrl X  /  Ctrl V', 'Copy, cut, paste (images and files too)'],
      ['Ctrl D', 'Duplicate'],
      ['Ctrl G  /  Ctrl Shift G', 'Group / ungroup'],
      ['Ctrl Shift F', 'Put the selection in a frame'],
      ['Ctrl L', 'Lock or unlock'],
      ['[  /  ]', 'Send to back / bring to front'],
      ['Arrows (Shift)', 'Nudge 1 px (10 px)'],
      ['Delete', 'Delete']
    ]
  },
  {
    title: 'Drawing',
    keys: [
      ['V', 'Select'],
      ['P', 'Pen'],
      ['H', 'Highlighter'],
      ['E', 'Eraser'],
      ['L', 'Lasso select'],
      ['Shift L', 'Line (the other shapes are in the Shapes menu)'],
      ['C', 'Comment'],
      ['Shift T', 'Text'],
      ['Shift while drawing a line', 'Snap a line or arrow to 15 degrees'],
      ['Shift while drawing a shape', 'Keep it square or round']
    ]
  }
]

export function ShortcutsSheet(): JSX.Element | null {
  const { open, hide } = useShortcuts()
  if (!open) return null
  return (
    <Modal title="Keyboard shortcuts" onClose={hide} wide>
      <div className="pb-shortcuts">
        {GROUPS.map((g) => (
          <section key={g.title}>
            <h3>{g.title}</h3>
            <dl>
              {g.keys.map(([k, v]) => (
                <div key={k}>
                  <dt>
                    <kbd>{k}</kbd>
                  </dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  )
}
