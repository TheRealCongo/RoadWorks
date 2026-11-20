import { newId } from './ids'

/**
 * Default data for the node types that agents, the MCP and the hub server create without React.
 * The renderer registry uses these same functions, so there is one source of defaults.
 * Rich text (note) is a TipTap/ProseMirror JSON document.
 */
export const EMPTY_DOC = { type: 'doc', content: [{ type: 'paragraph' }] }

export const NODE_DEFAULTS = {
  note: () => ({ doc: EMPTY_DOC }),
  sticky: () => ({ text: '', colorIdx: 1 }),
  title: () => ({ text: '', size: 1, align: 'left' }),
  todo: () => ({ title: '', items: [] as unknown[], hideDone: false }),
  link: () => ({ url: '' }),
  frame: () => ({ title: 'Frame' }),
  image: () => ({ asset: null, caption: '', rotation: 0, strokes: [] as unknown[] }),
  icon: () => ({ ref: { kind: 'icon', set: 'tabler', name: 'star' }, labelPos: 'none' }),
  graphic: () => ({ svg: '' }),
  code: () => ({ title: '', lang: 'enforce', code: '', wrap: false }),
  videolink: () => ({ url: '', provider: 'youtube', thumb: null, bookmarks: [] as unknown[] }),
  kanban: () => ({
    title: '',
    columns: [
      { id: newId(), title: 'To do', doneColumn: false, cards: [] as unknown[] },
      { id: newId(), title: 'Doing', doneColumn: false, cards: [] as unknown[] },
      { id: newId(), title: 'Done', doneColumn: true, cards: [] as unknown[] }
    ]
  })
} satisfies Record<string, () => unknown>

export type DefaultableNodeType = keyof typeof NODE_DEFAULTS

/** Default node sizes for the same types, matching the renderer registry. */
export const NODE_SIZES: Record<DefaultableNodeType, { w: number; h: number }> = {
  note: { w: 300, h: 220 },
  sticky: { w: 200, h: 200 },
  title: { w: 420, h: 72 },
  todo: { w: 320, h: 300 },
  link: { w: 320, h: 260 },
  frame: { w: 640, h: 420 },
  image: { w: 360, h: 260 },
  icon: { w: 96, h: 96 },
  graphic: { w: 320, h: 240 },
  code: { w: 460, h: 280 },
  kanban: { w: 760, h: 440 },
  videolink: { w: 480, h: 330 }
}
