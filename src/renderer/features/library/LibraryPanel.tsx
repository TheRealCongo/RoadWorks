import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import ms from 'milsymbol'
import type { LibraryItem, LibrarySetInfo, LibraryTarget } from '@shared/api'
import { Search, Upload, FolderUp, BookmarkPlus, Loader2 } from 'lucide-react'
import { useWorkspace } from '../../store/workspace'
import { notify } from '../../store/notices'
import { confirmDialog, promptText } from '../../ui/dialogs'
import { ContextMenu, type MenuItem, type MenuState } from '../../ui/Menu'
import { addNodesAt } from '../../canvas/actions'
import { SymbolPicker } from '../../nodes/map'
import { buildSidc, type SymbolSpec } from '../../nodes/map/symbols'
import { iconUrl, loadIcon, svgDataUrl } from './iconResolver'
import { onIconResolverChange } from './refs'
import { GLYPH_COLLECTION, ensureStarterGlyphs, makeGlyph } from './makeGlyph'
import { LIBRARY_MIME, iconNode, libFileUrl, placeIcon, placeLibraryItem, refForItem, type LibraryDrag } from './place'
import { saveSelectionToLibrary } from './saveSelection'

type Collection = string // 'all' | 'glyphs' | 'mine' | 'workspace' | 'recent' | 'used' | 'untagged' | 'nato' | `set:<id>` | `col:<target>:<name>`
type Kind = 'all' | 'vector' | 'pixel'
type Sort = 'relevance' | 'name' | 'recent' | 'used' | 'color'

interface Tile {
  key: string
  name: string
  url: string | null
  pixel: boolean
  tags: string[]
  drag: LibraryDrag
}

const TILE = 58
const HUES = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'brown', 'grey', 'black', 'white']

let tick = 0
onIconResolverChange(() => { tick++ })
const useTick = (): number => useSyncExternalStore(onIconResolverChange, () => tick, () => tick)

function matches(i: LibraryItem, q: string): boolean {
  if (!q) return true
  const hay = (i.name + ' ' + i.tags.join(' ') + ' ' + i.collection).toLowerCase()
  return q.split(/\s+/).every((w) => hay.includes(w))
}

function itemTile(i: LibraryItem, target: LibraryTarget): Tile {
  return { key: `${target}:${i.id}`, name: i.name.replace(/\.[a-z0-9]+$/i, ''), url: libFileUrl(target, i.file), pixel: i.pixel, tags: i.tags, drag: { kind: 'item', target, item: i } }
}

export function LibraryPanel(): JSX.Element {
  useTick()
  const [q, setQ] = useState('')
  const [collection, setCollection] = useState<Collection>('all')
  const [kind, setKind] = useState<Kind>('all')
  const [sort, setSort] = useState<Sort>('relevance')
  const [sets, setSets] = useState<LibrarySetInfo[]>([])
  const [mine, setMine] = useState<LibraryItem[]>([])
  const [ws, setWs] = useState<LibraryItem[]>([])
  const [icons, setIcons] = useState<{ set: string; name: string }[]>([])
  const [glyphs, setGlyphs] = useState<{ done: number; total: number } | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const root = useWorkspace((s) => s.root)

  const reload = async (): Promise<void> => {
    const [m, w] = await Promise.all([window.pb.library.list('mine').catch(() => []), root ? window.pb.library.list('workspace').catch(() => []) : Promise.resolve([])])
    setMine([...m])
    setWs([...w])
  }

  useEffect(() => {
    void window.pb.library.sets().then(setSets).catch(() => setSets([]))
    void reload().then(() =>
      ensureStarterGlyphs((done, total) => setGlyphs({ done, total })).then((made) => {
        setGlyphs(null)
        if (made) void reload()
      })
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root])

  // Icon set search runs in main (thousands of icons); debounce typing.
  const setId = collection.startsWith('set:') ? collection.slice(4) : null
  useEffect(() => {
    const wantIcons = setId || (collection === 'all' && q.trim())
    if (!wantIcons) {
      setIcons([])
      return
    }
    let live = true
    const t = setTimeout(() => {
      void window.pb.library
        .search(q, { set: setId ?? undefined, limit: setId ? 1500 : 240 })
        .then((r) => live && setIcons(r))
        .catch(() => live && setIcons([]))
    }, q ? 180 : 0)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [q, collection, setId])

  const userCollections = useMemo(() => {
    const out: { id: string; label: string }[] = []
    for (const [target, list] of [['mine', mine], ['workspace', ws]] as const) {
      for (const c of [...new Set(list.map((i) => i.collection))].sort()) {
        if (c === GLYPH_COLLECTION || c === 'Imported' || c === 'Saved') continue
        out.push({ id: `col:${target}:${c}`, label: c })
      }
    }
    return out
  }, [mine, ws])

  const tiles = useMemo<Tile[]>(() => {
    const ql = q.trim().toLowerCase()
    let user: { i: LibraryItem; t: LibraryTarget }[] = []
    const all = [...mine.map((i) => ({ i, t: 'mine' as const })), ...ws.map((i) => ({ i, t: 'workspace' as const }))]
    if (collection === 'all') user = all
    else if (collection === 'glyphs') user = all.filter((x) => x.i.collection === GLYPH_COLLECTION)
    else if (collection === 'mine') user = all.filter((x) => x.t === 'mine' && x.i.collection !== GLYPH_COLLECTION)
    else if (collection === 'workspace') user = all.filter((x) => x.t === 'workspace')
    else if (collection === 'recent') user = [...all].sort((a, b) => b.i.createdAt.localeCompare(a.i.createdAt)).slice(0, 60)
    else if (collection === 'used') user = all.filter((x) => x.i.uses > 0)
    else if (collection === 'untagged') user = all.filter((x) => x.i.tags.length === 0)
    else if (collection.startsWith('col:')) {
      const [, target, ...rest] = collection.split(':')
      const name = rest.join(':')
      user = all.filter((x) => x.t === target && x.i.collection === name)
    }
    user = user.filter((x) => matches(x.i, ql))
    if (kind !== 'all') user = user.filter((x) => (kind === 'pixel' ? x.i.pixel : !x.i.pixel))
    if (sort === 'name') user.sort((a, b) => a.i.name.localeCompare(b.i.name, undefined, { numeric: true }))
    else if (sort === 'recent') user.sort((a, b) => b.i.createdAt.localeCompare(a.i.createdAt))
    else if (sort === 'used' || collection === 'used') user.sort((a, b) => b.i.uses - a.i.uses)
    else if (sort === 'color') {
      const hue = (i: LibraryItem): number => {
        const h = HUES.findIndex((x) => i.tags.includes(x))
        return h < 0 ? 99 : h
      }
      user.sort((a, b) => hue(a.i) - hue(b.i))
    }
    const out = user.map((x) => itemTile(x.i, x.t))
    const iconTiles: Tile[] = kind === 'pixel' && setId !== 'pixelarticons' ? [] : icons.map((h) => ({
      key: `icon:${h.set}:${h.name}`,
      name: h.name.replace(/-/g, ' '),
      url: iconUrl(h.set, h.name),
      pixel: h.set === 'pixelarticons',
      tags: [h.set],
      drag: { kind: 'icon', set: h.set, name: h.name }
    }))
    if (sort === 'name') iconTiles.sort((a, b) => a.name.localeCompare(b.name))
    return [...out, ...iconTiles]
  }, [mine, ws, icons, collection, q, kind, sort, setId, tick])

  const place = async (d: LibraryDrag, at?: { x: number; y: number }): Promise<void> => {
    if (d.kind === 'icon') placeIcon(d.set, d.name, at)
    else await placeLibraryItem(d.item, d.target, at)
  }

  const actions = (t: Tile): MenuItem[] => {
    const d = t.drag
    const items: MenuItem[] = [
      { label: 'Place on the board', run: () => void place(d) },
      {
        label: 'Place as stamp',
        run: async () => {
          const ref = d.kind === 'icon' ? { kind: 'icon' as const, set: d.set, name: d.name } : await refForItem(d.item, d.target)
          useWorkspace.getState().setStampRef(ref)
          useWorkspace.getState().setTool('stamp')
          notify('info', 'Click or drag on the board to stamp. Esc to stop.')
        }
      },
      {
        label: 'Make glyph',
        run: async () => {
          const url = d.kind === 'icon' ? await loadIcon(d.set, d.name, '#ffffff') : t.url
          if (!url) return
          const item = await makeGlyph(url, t.name)
          await reload()
          notify('ok', `Made a glyph of “${item.name.replace(/\.png$/, '')}”.`)
        }
      },
      {
        label: 'Make colour glyph',
        run: async () => {
          const url = d.kind === 'icon' ? await loadIcon(d.set, d.name, '#e8eaee') : t.url
          if (!url) return
          await makeGlyph(url, t.name, 'color')
          await reload()
        }
      }
    ]
    if (d.kind === 'icon' || d.item.kind === 'svg') {
      items.push({
        label: 'Recolour…',
        run: async () => {
          const c = await promptText('Recolour to', { value: '#f2c14e', placeholder: '#rrggbb' })
          if (!c || !/^#[0-9a-f]{3,8}$/i.test(c.trim())) return
          let svg: string | null = null
          if (d.kind === 'icon') svg = await window.pb.library.iconSvg(d.set, d.name, c.trim())
          else svg = (await (await fetch(t.url!)).text()).replace(/currentColor/g, c.trim())
          if (!svg) return
          await window.pb.library.importBytes(`${t.name} ${c.trim()}.svg`, new TextEncoder().encode(svg), 'mine', 'Recoloured')
          await reload()
        }
      })
    }
    if (d.kind === 'item') {
      const { item, target } = d
      items.push(
        { separator: true },
        {
          label: 'Rename…',
          run: async () => {
            const v = await promptText('Rename', { value: item.name })
            if (v && v.trim()) {
              await window.pb.library.update(target, item.id, { name: v.trim() })
              await reload()
            }
          }
        },
        {
          label: 'Edit tags…',
          run: async () => {
            const v = await promptText('Tags (comma separated)', { value: item.tags.join(', ') })
            if (v === null) return
            await window.pb.library.update(target, item.id, { tags: v.split(',').map((x) => x.trim()).filter(Boolean) })
            await reload()
          }
        },
        {
          label: target === 'mine' ? 'Move to this workspace' : 'Move to My library',
          disabled: target === 'mine' && !root,
          run: async () => {
            const bytes = new Uint8Array(await (await fetch(t.url!)).arrayBuffer())
            const other: LibraryTarget = target === 'mine' ? 'workspace' : 'mine'
            const moved = await window.pb.library.importBytes(item.name, bytes, other, item.collection)
            if (item.tags.length) await window.pb.library.update(other, moved.id, { tags: item.tags })
            await window.pb.library.remove(target, item.id)
            await reload()
          }
        },
        {
          label: 'Delete',
          danger: true,
          run: async () => {
            if (!(await confirmDialog(`Delete “${item.name}” from the library?`, { okLabel: 'Delete', danger: true }))) return
            await window.pb.library.remove(target, item.id)
            await reload()
          }
        }
      )
    }
    return items
  }

  const importInto = async (folder: boolean): Promise<void> => {
    const target: LibraryTarget = collection === 'workspace' || collection.startsWith('col:workspace') ? 'workspace' : 'mine'
    const paths = folder ? [await window.pb.app.pickFolder('Import a folder of icons')].filter((p): p is string => !!p) : await window.pb.app.pickFiles([{ name: 'Images', extensions: ['png', 'svg', 'jpg', 'jpeg', 'webp', 'gif'] }], true)
    if (!paths.length) return
    try {
      const added = await window.pb.library.importPaths(paths, target)
      await reload()
      notify('ok', `Added ${added.length} item${added.length === 1 ? '' : 's'} to ${target === 'mine' ? 'your library' : 'this workspace'}.`)
      if (folder && added[0]) setCollection(`col:${target}:${added[0].collection}`)
    } catch (e) {
      notify('error', `Import failed: ${(e as Error).message}`)
    }
  }

  const setInfo = setId ? sets.find((s) => s.id === setId) : null
  const chips: { id: string; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'glyphs', label: 'RoadWorks Glyphs' },
    { id: 'mine', label: 'My library' },
    ...(root ? [{ id: 'workspace', label: 'This workspace' }] : []),
    ...userCollections,
    ...sets.map((s) => ({ id: 'set:' + s.id, label: s.name })),
    { id: 'nato', label: 'NATO symbols' },
    { id: 'recent', label: 'Recent' },
    { id: 'used', label: 'Most used' },
    { id: 'untagged', label: 'Untagged' }
  ]

  return (
    <div className="pb-lib">
      <div className="pb-lib-search">
        <Search size={14} />
        <input
          value={q}
          placeholder="Search icons, glyphs and pictures"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label="Search the library"
        />
      </div>
      <div className="pb-lib-chips" role="tablist" aria-label="Collections">
        {chips.map((c) => (
          <button key={c.id} role="tab" aria-selected={collection === c.id} className={collection === c.id ? 'on' : ''} onClick={() => setCollection(c.id)} data-collection={c.id}>
            {c.label}
          </button>
        ))}
      </div>
      {collection !== 'nato' && (
        <div className="pb-lib-filters">
          <div className="pb-seg">
            {(['all', 'vector', 'pixel'] as Kind[]).map((k) => (
              <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
                {k === 'all' ? 'All' : k === 'vector' ? 'Vector' : 'Pixel'}
              </button>
            ))}
          </div>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
            <option value="relevance">Relevance</option>
            <option value="name">Name</option>
            <option value="recent">Recently added</option>
            <option value="used">Most used</option>
            <option value="color">Colour</option>
          </select>
        </div>
      )}
      {glyphs && (
        <div className="pb-lib-progress">
          <Loader2 size={13} className="spin" /> Making RoadWorks glyphs… {glyphs.done}/{glyphs.total}
        </div>
      )}
      {collection === 'nato' ? (
        <NatoMaker />
      ) : (
        <TileGrid tiles={tiles} onPlace={(t) => void place(t.drag)} onMenu={(t, x, y) => setMenu({ x, y, items: actions(t) })} empty={collection === 'all' && !q ? 'Search for an icon, or import your own pictures below.' : 'Nothing matches.'} />
      )}
      <div className="pb-lib-foot">
        {setInfo && (
          <div className="pb-lib-credit">
            {setInfo.name} by {setInfo.author.name || 'unknown'} · {setInfo.license.title || setInfo.license.spdx}
          </div>
        )}
        <div className="pb-lib-actions">
          <button className="pb-btn small" onClick={() => void importInto(false)}>
            <Upload size={13} /> Import files…
          </button>
          <button className="pb-btn small" onClick={() => void importInto(true)}>
            <FolderUp size={13} /> Import folder…
          </button>
          <button
            className="pb-btn small"
            title="Save the selected icons, graphics, images or strokes to your library"
            onClick={async () => {
              const n = await saveSelectionToLibrary()
              if (n) await reload()
            }}
          >
            <BookmarkPlus size={13} /> Save selection
          </button>
        </div>
      </div>
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
    </div>
  )
}

/** A windowed grid: only the rows in view are rendered. */
function TileGrid({ tiles, onPlace, onMenu, empty }: { tiles: Tile[]; onPlace(t: Tile): void; onMenu(t: Tile, x: number, y: number): void; empty: string }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [scroll, setScroll] = useState(0)
  const [size, setSize] = useState({ w: 320, h: 400 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const cols = Math.max(1, Math.floor((size.w - 8) / TILE))
  const rows = Math.ceil(tiles.length / cols)
  const first = Math.max(0, Math.floor(scroll / TILE) - 2)
  const last = Math.min(rows, Math.ceil((scroll + size.h) / TILE) + 2)
  const visible = tiles.slice(first * cols, last * cols)
  return (
    <div className="pb-lib-grid nowheel" ref={ref} onScroll={(e) => setScroll(e.currentTarget.scrollTop)}>
      {tiles.length === 0 ? (
        <p className="pb-lib-empty">{empty}</p>
      ) : (
        <div style={{ position: 'relative', height: rows * TILE }}>
          {visible.map((t, i) => {
            const idx = first * cols + i
            return (
              <button
                key={t.key}
                className="pb-lib-tile"
                style={{ left: 4 + (idx % cols) * TILE, top: Math.floor(idx / cols) * TILE }}
                title={`${t.name}${t.tags.length ? '\n' + t.tags.join(', ') : ''}`}
                data-name={t.name}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(LIBRARY_MIME, JSON.stringify(t.drag))
                  e.dataTransfer.effectAllowed = 'copy'
                }}
                onClick={() => onPlace(t)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  onMenu(t, e.clientX, e.clientY)
                }}
              >
                {t.url ? <img src={t.url} alt="" draggable={false} style={{ imageRendering: t.pixel ? 'pixelated' : undefined }} /> : <span className="pb-lib-tile-wait" />}
                <span className="pb-lib-tile-name">{t.name}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** NATO / APP-6 symbols drawn with milsymbol, placed as icons. */
function NatoMaker(): JSX.Element {
  const [spec, setSpec] = useState<SymbolSpec>({ affiliation: 'F', unit: 'inf', echelon: 'E', hq: false })
  const [label, setLabel] = useState('')
  const sidc = buildSidc(spec)
  const svg = useMemo(() => new ms.Symbol(sidc, { size: 60, uniqueDesignation: label || undefined, fill: true, frame: true }).asSVG(), [sidc, label])
  return (
    <div className="pb-lib-nato">
      <div className="pb-lib-nato-preview">
        <img src={svgDataUrl(svg)} alt={sidc} />
        <code>{sidc}</code>
      </div>
      <SymbolPicker spec={spec} onChange={setSpec} />
      <label className="pb-field">
        <span>Label</span>
        <input value={label} maxLength={20} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="e.g. 1/A" />
      </label>
      <button
        className="pb-btn primary"
        onClick={async () => {
          const asset = await window.pb.asset.importBytes(new TextEncoder().encode(svg), `${label || 'symbol'} ${sidc}.svg`)
          const m = /width="([\d.]+)" height="([\d.]+)"/.exec(svg)
          const w = m ? Math.round(parseFloat(m[1])) : 80
          const h = m ? Math.round(parseFloat(m[2])) : 60
          addNodesAt([iconNode({ kind: 'asset', asset }, { w: Math.max(48, w), h: Math.max(36, h) }, label || undefined)])
        }}
      >
        Place symbol
      </button>
    </div>
  )
}
