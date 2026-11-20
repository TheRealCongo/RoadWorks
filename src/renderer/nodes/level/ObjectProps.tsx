import { Plus, Trash2 } from 'lucide-react'
import type { LevelData, LevelObject } from '@shared/level/tiled'
import { LiveInput } from '../../ui/LiveInput'
import { confirmDialog } from '../../ui/dialogs'
import type { LevelNodeData } from './types'

const KINDS: LevelObject['kind'][] = ['spawn', 'item', 'enemy', 'trigger', 'note']

function findObj(level: LevelData, id: string): { obj: LevelObject } | null {
  for (const layer of level.layers) {
    if (layer.kind !== 'objects') continue
    const obj = (layer.objects ?? []).find((o) => o.id === id)
    if (obj) return { obj }
  }
  return null
}

function NumField({ label, value, allowEmpty, onCommit }: { label: string; value: number | undefined; allowEmpty?: boolean; onCommit(n: number | undefined): void }): JSX.Element {
  return (
    <label>
      {label}
      <LiveInput
        value={value === undefined ? '' : String(value)}
        onValue={(v) => {
          if (allowEmpty && v.trim() === '') onCommit(undefined)
          else {
            const n = parseFloat(v)
            if (!isNaN(n)) onCommit(n)
          }
        }}
      />
    </label>
  )
}

interface ObjectPropsProps {
  level: LevelData
  objectId: string
  update(fn: (d: LevelNodeData) => void, mergeKey?: string): void
}

export function ObjectProps({ level, objectId, update }: ObjectPropsProps): JSX.Element {
  const found = findObj(level, objectId)
  if (!found) return <></>
  const obj = found.obj
  const patch = (fn: (o: LevelObject) => void, mergeKey?: string): void =>
    update((d) => {
      const f = findObj(d.level, objectId)
      if (f) fn(f.obj)
    }, mergeKey)

  const remove = async (): Promise<void> => {
    if (!(await confirmDialog(`Delete object “${obj.name || obj.kind}”?`, { okLabel: 'Delete', danger: true, body: 'You can undo this with Ctrl+Z.' }))) return
    update((d) => {
      for (const layer of d.level.layers) {
        if (layer.kind !== 'objects') continue
        layer.objects = (layer.objects ?? []).filter((o) => o.id !== objectId)
      }
    })
  }

  const addProp = (): void =>
    patch((o) => {
      let k = 'key'
      let i = 2
      while (k in o.props) k = `key${i++}`
      o.props[k] = ''
    })

  return (
    <div className="pb-level-obj">
      <div className="pb-level-obj-row">
        <label>Name</label>
        <LiveInput value={obj.name} placeholder="Object name" onValue={(v) => patch((o) => (o.name = v), 'obj-name:' + objectId)} />
      </div>
      <div className="pb-level-obj-row">
        <label>Kind</label>
        <select value={obj.kind} onChange={(e) => patch((o) => (o.kind = e.target.value as LevelObject['kind']))}>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </div>
      <div className="pb-level-obj-nums">
        <NumField label="X" value={obj.x} onCommit={(n) => n !== undefined && patch((o) => (o.x = n), 'obj-x:' + objectId)} />
        <NumField label="Y" value={obj.y} onCommit={(n) => n !== undefined && patch((o) => (o.y = n), 'obj-y:' + objectId)} />
        <NumField label="W" value={obj.w} allowEmpty onCommit={(n) => patch((o) => (o.w = n), 'obj-w:' + objectId)} />
        <NumField label="H" value={obj.h} allowEmpty onCommit={(n) => patch((o) => (o.h = n), 'obj-h:' + objectId)} />
      </div>
      <div className="pb-level-obj-props">
        {Object.entries(obj.props).map(([k, v]) => (
          <div key={k} className="pb-level-obj-prop">
            <LiveInput value={k} onValue={(nk) => patch((o) => { const next: Record<string, string> = {}; for (const [key, val] of Object.entries(o.props)) next[key === k ? nk : key] = val; o.props = next }, 'obj-prop-key:' + k)} />
            <LiveInput value={v} placeholder="value" onValue={(nv) => patch((o) => (o.props[k] = nv), 'obj-prop-val:' + k)} />
            <button type="button" className="iconbtn" title="Remove property" onClick={() => patch((o) => { delete o.props[k] })}>
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>
      <button type="button" className="pb-level-obj-add" onClick={addProp}>
        <Plus size={13} /> Add property
      </button>
      <button type="button" className="pb-btn danger small" onClick={() => void remove()}>
        <Trash2 size={13} /> Delete object
      </button>
    </div>
  )
}
