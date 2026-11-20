import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  ViewportPortal,
  applyEdgeChanges,
  applyNodeChanges,
  useReactFlow,
  type EdgeChange,
  type NodeChange,
  type Viewport
} from '@xyflow/react'
import { useWorkspace } from '../store/workspace'
import { useSettings } from '../store/settings'
import { absolutePos, descendants, moveNodes, nodeMap, setParent, absoluteRect } from '../store/boardOps'
import { getNodeDef, CATEGORY_TOKEN } from '../nodes/registry'
import { NodeShell } from './NodeShell'
import { FloatingEdge } from './FloatingEdge'
import { toRFEdges, toRFNodes, type RFEdge, type RFNode } from './toRF'
import { setFlowInstance, setLastPointer } from './flowApi'
import { computeGuides, type GuideLine, type Rect } from './geometry'
import { connect, frameAt, openNode } from './actions'
import { handleCanvasKey, isTypingTarget } from './shortcuts'
import { handleDataTransfer, placeFiles, placeText } from './drop'
import { ContextMenu, type MenuState } from '../ui/Menu'
import { edgeMenu, nodeMenu, paneMenu, selectionMenu } from './menus'
import { QuickAdd, type QuickAddState } from './QuickAdd'
import { SelectionToolbar } from './SelectionToolbar'
import { ZoomBar } from '../ui/ZoomBar'
import { DrawingLayer } from './DrawingLayer'
import { canvasLayers } from './layers'
import { matchNodeIds } from '../features/search/match'
import { ErrorBoundary } from '../ui/ErrorBoundary'

const nodeTypes = { shell: NodeShell }
const edgeTypes = { floating: FloatingEdge }
const GRID = 24
const SNAP_GRID: [number, number] = [GRID, GRID]
const PAN_MIDDLE = [1]
const MULTI_KEYS = ['Shift', 'Control', 'Meta']
const FIT_OPTS = { padding: 0.2, maxZoom: 1 }
const PRO = { hideAttribution: true }

export function Canvas(): JSX.Element | null {
  const boardId = useWorkspace((s) => s.currentBoardId)
  const exists = useWorkspace((s) => !!(s.currentBoardId && s.boards[s.currentBoardId]))
  if (!boardId || !exists) return null
  return (
    <ErrorBoundary
      resetKey={boardId}
      fallback={(err, reset) => (
        <div className="pb-empty pb-canvas-error">
          <p>This board hit a display error: {err.message}</p>
          <p>Your data is safe on disk. Try again, or open another board.</p>
          <button className="pb-btn primary" onClick={reset}>Try again</button>
        </div>
      )}
    >
      <ReactFlowProvider key={boardId}>
        <CanvasInner boardId={boardId} />
      </ReactFlowProvider>
    </ErrorBoundary>
  )
}

function CanvasInner({ boardId }: { boardId: string }): JSX.Element {
  const board = useWorkspace((s) => s.boards[boardId])
  const selection = useWorkspace((s) => s.selection)
  const filter = useWorkspace((s) => s.searchFilter)
  const tool = useWorkspace((s) => s.tool)
  const reveal = useWorkspace((s) => s.reveal)
  const settings = useSettings((s) => s.settings)
  const rf = useReactFlow()
  const wrapRef = useRef<HTMLDivElement>(null)

  const matches = useMemo(() => (filter.trim() ? matchNodeIds(board, filter) : null), [board, filter])
  const [nodes, setNodes] = useState<RFNode[]>(() => toRFNodes(board, selection, matches))
  const [selectedEdges, setSelectedEdges] = useState<Set<string>>(new Set())
  const [edges, setEdges] = useState<RFEdge[]>(() => toRFEdges(board, selectedEdges))
  const dragging = useRef(false)
  const [guides, setGuides] = useState<GuideLine[]>([])
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [quick, setQuick] = useState<QuickAddState | null>(null)

  useEffect(() => {
    setFlowInstance(rf as never)
    return () => setFlowInstance(null)
  }, [rf])

  // Latest node list, updated together with every setNodes so change events never apply to a stale list.
  const nodesRef = useRef(nodes)
  useEffect(() => {
    if (dragging.current) return
    const next = toRFNodes(board, selection, matches)
    nodesRef.current = next
    setNodes(next)
  }, [board, selection, matches])

  useEffect(() => {
    setEdges(toRFEdges(board, selectedEdges))
  }, [board, selectedEdges])

  // Reveal (jump to node) requests
  useEffect(() => {
    if (!reveal || reveal.boardId !== boardId) return
    const t = setTimeout(() => {
      void rf.fitView({ nodes: [{ id: reveal.nodeId }], duration: 450, padding: 0.6, maxZoom: 1.25 })
    }, 60)
    return () => clearTimeout(t)
  }, [reveal, boardId, rf])

  // Others' rects for alignment guides, computed once per drag.
  const otherRects = useRef<Rect[]>([])
  // Last snapped position of the dragged node; React Flow reports the unsnapped one on drop.
  const snapped = useRef<{ id: string; x: number; y: number } | null>(null)

  const onNodesChange = useCallback(
    (changes: NodeChange<RFNode>[]) => {
      const st = useSettings.getState().settings
      if (!st.gridSnap && changes.length === 1 && changes[0].type === 'position' && changes[0].dragging && changes[0].position) {
        const ch = changes[0]
        const b = useWorkspace.getState().boards[boardId]
        const rec = b.nodes.find((n) => n.id === ch.id)
        if (rec) {
          const parentAbs = rec.parentId ? absolutePos(b, rec.parentId) : { x: 0, y: 0 }
          const moving = { x: parentAbs.x + ch.position!.x, y: parentAbs.y + ch.position!.y, w: rec.w, h: rec.h }
          const zoom = rf.getViewport().zoom
          const g = computeGuides(moving, otherRects.current, 6 / zoom)
          ch.position = { x: ch.position!.x + g.dx, y: ch.position!.y + g.dy }
          snapped.current = { id: ch.id, x: ch.position.x, y: ch.position.y }
          setGuides(g.lines)
        }
      }
      const next = applyNodeChanges(changes, nodesRef.current)
      nodesRef.current = next
      setNodes(next)
      // Selection lives in the workspace store; only user-made select changes flow back to it.
      if (changes.some((c) => c.type === 'select')) {
        useWorkspace.getState().setSelection(next.filter((n) => n.selected).map((n) => n.id))
      }
    },
    [boardId, rf]
  )

  const onEdgesChange = useCallback((changes: EdgeChange<RFEdge>[]) => {
    const sel = changes.filter((c) => c.type === 'select')
    if (sel.length) {
      setSelectedEdges((prev) => {
        const next = new Set(prev)
        for (const c of sel) if (c.type === 'select') c.selected ? next.add(c.id) : next.delete(c.id)
        return next
      })
    }
    setEdges((eds) => applyEdgeChanges(changes, eds))
  }, [])

  const onNodeDragStart = useCallback(
    (_e: unknown, node: RFNode) => {
      dragging.current = true
      useWorkspace.getState().setDragging(true)
      snapped.current = null
      useWorkspace.getState().setEditing(null)
      const b = useWorkspace.getState().boards[boardId]
      const map = nodeMap(b)
      const skip = new Set([node.id, ...descendants(b, node.id)])
      // Only nearby, visible nodes matter; cap for speed.
      otherRects.current = b.nodes
        .filter((n) => !skip.has(n.id))
        .slice(0, 600)
        .map((n) => absoluteRect(b, n.id, map))
    },
    [boardId]
  )

  const onNodeDragStop = useCallback(
    (_e: unknown, _node: RFNode, dragged: RFNode[]) => {
      useWorkspace.getState().setDragging(false)
      dragging.current = false
      setGuides([])
      const snap = snapped.current
      snapped.current = null
      const moves = dragged.map((n) =>
        snap && snap.id === n.id && dragged.length === 1
          ? { id: n.id, x: Math.round(snap.x), y: Math.round(snap.y) }
          : { id: n.id, x: Math.round(n.position.x), y: Math.round(n.position.y) }
      )
      useWorkspace.getState().change(boardId, (b) => {
        moveNodes(b, moves)
        for (const m of moves) {
          const rec = b.nodes.find((n) => n.id === m.id)
          if (!rec) continue
          const parent = rec.parentId ? b.nodes.find((n) => n.id === rec.parentId) : undefined
          if (parent?.type === 'group') continue
          const abs = absolutePos(b, rec.id)
          const exclude = new Set([rec.id, ...descendants(b, rec.id)])
          const f = frameAt(b, abs.x + rec.w / 2, abs.y + rec.h / 2, exclude)
          if ((f?.id ?? undefined) !== rec.parentId) setParent(b, rec.id, f?.id)
        }
      })
    },
    [boardId]
  )

  const onMoveEnd = useCallback(
    (_e: unknown, vp: Viewport) => {
      const next = { x: Math.round(vp.x), y: Math.round(vp.y), zoom: Math.round(vp.zoom * 1000) / 1000 }
      const cur = useWorkspace.getState().boards[boardId]?.viewport
      if (cur && cur.x === next.x && cur.y === next.y && cur.zoom === next.zoom) return
      useWorkspace.getState().changeSilently(boardId, (b) => {
        b.viewport = next
      })
    },
    [boardId]
  )
  // A board that has never been viewed is fitted once, after React Flow has measured it.
  const onInit = useCallback(() => {
    if (initialFit) requestAnimationFrame(() => void rf.fitView(FIT_OPTS))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keyboard + paste
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (useWorkspace.getState().focusNodeId || document.querySelector('.pb-modal')) return
      if (handleCanvasKey(e, [...selectedEdges])) {
        if (!isTypingTarget(e.target)) e.preventDefault()
      }
    }
    const paste = (e: ClipboardEvent): void => {
      if (isTypingTarget(e.target) || useWorkspace.getState().focusNodeId || document.querySelector('.pb-modal')) return
      const dt = e.clipboardData
      if (!dt) return
      const files = Array.from(dt.files)
      e.preventDefault()
      if (files.length) void placeFiles(files)
      else placeText(dt.getData('text/plain'))
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('paste', paste)
    }
  }, [selectedEdges])

  const flowPoint = useCallback((e: { clientX: number; clientY: number }): { x: number; y: number } => rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }), [rf])

  const nodeRec = useCallback((id: string) => useWorkspace.getState().boards[boardId]?.nodes.find((n) => n.id === id), [boardId])

  const handlers = useMemo(
    () => ({
      onSelectionDragStart: (e: unknown, ns: RFNode[]) => ns[0] && onNodeDragStart(e, ns[0]),
      onSelectionDragStop: (e: unknown, ns: RFNode[]) => onNodeDragStop(e, ns[0], ns),
      onConnect: (c: { source: string | null; target: string | null }) => c.source && c.target && connect(c.source, c.target),
      onPaneClick: () => {
        useWorkspace.getState().setEditing(null)
        const a = document.activeElement as HTMLElement | null
        if (a && a.closest?.('.react-flow__node')) a.blur()
      },
      onNodeDoubleClick: (_e: React.MouseEvent, n: RFNode) => {
        if (useWorkspace.getState().editingNodeId === n.id) return
        const rec = nodeRec(n.id)
        if (rec) openNode(rec)
      },
      onNodeContextMenu: (e: React.MouseEvent, n: RFNode) => {
        e.preventDefault()
        const s = useWorkspace.getState()
        if (!s.selection.includes(n.id)) s.setSelection([n.id])
        const rec = nodeRec(n.id)
        if (rec) setMenu({ x: e.clientX, y: e.clientY, items: nodeMenu(rec, Math.max(1, useWorkspace.getState().selection.length)) })
      },
      onSelectionContextMenu: (e: React.MouseEvent) => {
        e.preventDefault()
        setMenu({ x: e.clientX, y: e.clientY, items: selectionMenu() })
      },
      onPaneContextMenu: (e: React.MouseEvent | MouseEvent) => {
        e.preventDefault()
        setMenu({ x: e.clientX, y: e.clientY, items: paneMenu(flowPoint(e)) })
      },
      onEdgeContextMenu: (e: React.MouseEvent, edge: RFEdge) => {
        e.preventDefault()
        const rec = useWorkspace.getState().boards[boardId]?.edges.find((x) => x.id === edge.id)
        if (rec) setMenu({ x: e.clientX, y: e.clientY, items: edgeMenu(rec) })
      }
    }),
    [boardId, flowPoint, nodeRec, onNodeDragStart, onNodeDragStop]
  )
  const [initialFit] = useState(() => board.nodes.length > 0 && board.viewport.x === 0 && board.viewport.y === 0 && board.viewport.zoom === 1)
  const [defaultViewport] = useState(() => board.viewport)

  const drawing = tool !== 'select'
  return (
    <div
      ref={wrapRef}
      className={`pb-canvas ${drawing ? 'is-drawing' : ''}`}
      onMouseMove={(e) => setLastPointer(flowPoint(e))}
      onMouseLeave={() => setLastPointer(null)}
      onDoubleClick={(e) => {
        const t = e.target as HTMLElement
        if (t.classList.contains('react-flow__pane')) setQuick({ screen: { x: e.clientX, y: e.clientY }, flow: flowPoint(e) })
      }}
      onDragOver={(e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDrop={(e) => {
        e.preventDefault()
        void handleDataTransfer(e.dataTransfer, flowPoint(e))
      }}
    >
      <ReactFlow<RFNode, RFEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultViewport={defaultViewport}
        minZoom={0.05}
        maxZoom={4}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStart={onNodeDragStart}
        onNodeDragStop={onNodeDragStop}
        onSelectionDragStart={handlers.onSelectionDragStart}
        onSelectionDragStop={handlers.onSelectionDragStop}
        onConnect={handlers.onConnect}
        onMoveEnd={onMoveEnd}
        onPaneClick={handlers.onPaneClick}
        onNodeDoubleClick={handlers.onNodeDoubleClick}
        onNodeContextMenu={handlers.onNodeContextMenu}
        onSelectionContextMenu={handlers.onSelectionContextMenu}
        onPaneContextMenu={handlers.onPaneContextMenu}
        onEdgeContextMenu={handlers.onEdgeContextMenu}
        connectionMode={ConnectionMode.Loose}
        connectionRadius={28}
        snapToGrid={settings.gridSnap}
        snapGrid={SNAP_GRID}
        selectionOnDrag={!drawing}
        selectionMode={SelectionMode.Partial}
        panOnDrag={drawing ? false : PAN_MIDDLE}
        panActivationKeyCode="Space"
        zoomOnDoubleClick={false}
        deleteKeyCode={null}
        selectionKeyCode={null}
        multiSelectionKeyCode={MULTI_KEYS}
        nodesDraggable={!drawing}
        elementsSelectable={!drawing}
        onlyRenderVisibleElements={board.nodes.length > 150}
        proOptions={PRO}
        onInit={onInit}
      >
        <Background id="minor" variant={BackgroundVariant.Lines} gap={GRID} color="var(--pb-gridMinor)" lineWidth={1} />
        <Background id="major" variant={BackgroundVariant.Lines} gap={GRID * 5} color="var(--pb-gridMajor)" lineWidth={1} />
        {settings.showMinimap && (
          <MiniMap
            pannable
            zoomable
            className="pb-minimap"
            maskColor="color-mix(in srgb, var(--pb-bg) 70%, transparent)"
            nodeColor={(n) => {
              const rec = (n as RFNode).data?.rec
              if (rec?.color) return rec.color
              const def = rec ? getNodeDef(rec.type) : undefined
              return def ? CATEGORY_TOKEN[def.category] : 'var(--pb-node)'
            }}
            nodeStrokeWidth={0}
          />
        )}
        <ViewportPortal>
          <svg className="pb-guides" style={{ position: 'absolute', overflow: 'visible', left: 0, top: 0, pointerEvents: 'none' }}>
            {guides.map((g, i) =>
              g.x !== undefined ? (
                <line key={i} x1={g.x} x2={g.x} y1={g.from} y2={g.to} />
              ) : (
                <line key={i} y1={g.y} y2={g.y} x1={g.from} x2={g.to} />
              )
            )}
          </svg>
        </ViewportPortal>
        <DrawingLayer boardId={boardId} />
        {canvasLayers().map((l) =>
          l.space === 'flow' ? (
            <ViewportPortal key={l.id}>
              <l.Component boardId={boardId} />
            </ViewportPortal>
          ) : (
            <l.Component key={l.id} boardId={boardId} />
          )
        )}
        <SelectionToolbar boardId={boardId} />
        <ZoomBar />
      </ReactFlow>
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
      {quick && <QuickAdd state={quick} onClose={() => setQuick(null)} />}
    </div>
  )
}
