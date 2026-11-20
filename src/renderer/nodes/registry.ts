import type { NodeTypeDef } from './types'

const defs = new Map<string, NodeTypeDef>()

export function registerNode<D>(def: NodeTypeDef<D>): void {
  defs.set(def.type, def as NodeTypeDef)
}

export function getNodeDef(type: string): NodeTypeDef | undefined {
  return defs.get(type)
}

export function allNodeDefs(): NodeTypeDef[] {
  return [...defs.values()]
}

export const CATEGORY_LABELS: Record<NodeTypeDef['category'], string> = {
  text: 'Text',
  tasks: 'Tasks & time',
  media: 'Media',
  data: 'Data & web',
  gamedev: 'Game dev & ops',
  layout: 'Layout'
}

export const CATEGORY_TOKEN: Record<NodeTypeDef['category'], string> = {
  text: 'var(--pb-catText)',
  tasks: 'var(--pb-catTasks)',
  media: 'var(--pb-catMedia)',
  data: 'var(--pb-catData)',
  gamedev: 'var(--pb-catGamedev)',
  layout: 'var(--pb-catLayout)'
}
