import type { ComponentType } from 'react'
import type { NodeRecord } from '@shared/model'
import type { AssetInfo } from '@shared/api'
import type { TaskItem } from '@shared/tasks'

export type NodeCategory = 'text' | 'tasks' | 'media' | 'data' | 'gamedev' | 'layout'

export interface NodeViewProps<D = any> {
  node: NodeRecord<D>
  boardId: string
  selected: boolean
  /** True while the user is editing this node's content (double-click to enter, Esc to leave). */
  editing: boolean
  setEditing(on: boolean): void
  /** Mutates node.data through the undoable store. Same mergeKey within 1 s merges into one undo step. */
  update(fn: (d: D) => void, mergeKey?: string): void
  /** Mutates the whole node record (size, color...). */
  updateNode(fn: (n: NodeRecord<D>) => void, mergeKey?: string): void
  /**
   * Change without an undo entry. For writes the app makes on its own (loaded metadata,
   * thumbnails, timers), so undo never lands in a loop that re-applies them.
   */
  updateQuiet(fn: (n: NodeRecord<D>) => void): void
  openFocus(): void
}

export interface DroppedFile {
  name: string
  mime: string
  asset?: AssetInfo
  text?: string
  url?: string
}

export interface NodeTypeDef<D = any> {
  type: string
  label: string
  /** lucide icon component */
  icon: ComponentType<{ size?: number; strokeWidth?: number }>
  category: NodeCategory
  description: string
  defaultSize: { w: number; h: number }
  minSize?: { w: number; h: number }
  dataVersion: number
  createData(): D
  Component: ComponentType<NodeViewProps<D>>
  FocusEditor?: ComponentType<NodeViewProps<D>>
  /** Plain text for search and level-of-detail cards. First line is the title. */
  toText(d: D): string
  assetRefs?(d: D): string[]
  tasks?(d: D): TaskItem[]
  setTask?(d: D, taskId: string, patch: Partial<TaskItem>): void
  /** Claims dropped/pasted content; higher priority claims first. */
  fromDrop?(f: DroppedFile): D | null
  dropPriority?: number
  migrate?(d: any, from: number): D
  /** Heavy nodes render a preview on the canvas and edit in a FocusEditor. */
  heavy?: boolean
  /** Hidden from the add-node palette (e.g. frame/group/board are added by dedicated actions). */
  hidden?: boolean
  keepAspect?: boolean
  /** Double-click enters edit mode (default true when no FocusEditor). */
  editable?: boolean
  /** Renders its own chrome; NodeShell omits the card surface. */
  bare?: boolean
}
