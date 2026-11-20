# Writing a RoadWorks node type

Every node type lives in `src/renderer/nodes/<folder>/index.tsx` and registers itself with
`registerNode(def)` (see `src/renderer/nodes/types.ts` for `NodeTypeDef` and `NodeViewProps`).
`src/renderer/nodes/all.ts` imports every folder. Good examples to copy: `todo/` (task items,
popover), `code/` (third-party editor in a node), `book/` (FocusEditor), `sticky/` (simple).

## The contract

- `node.data` is your data object. It is stored in the board JSON, so keep it plain JSON (no
  class instances, no functions, no Dates: use ISO strings).
- Change data only through `update((d) => { ... }, mergeKey?)`. It is an Immer draft: mutate it.
  Pass a `mergeKey` (e.g. `'text:' + node.id`) for typing so a burst of keystrokes is one undo step.
- Text inputs bound to node data must use `LiveInput` / `LiveTextarea` from
  `src/renderer/ui/LiveInput.tsx` (prop `value` + `onValue(v)`), never a plain controlled
  `<input value onChange>`: values come back through the store asynchronously and a plain
  controlled input drops keystrokes.
- Interactive controls inside a node need the class `nodrag` (otherwise mouse-down drags the
  node). Scrollable areas need `nowheel` (otherwise the wheel zooms the canvas).
- `editing` is true after the user double-clicks the node (Esc leaves). Use it to switch
  between a read view and an edit view if that suits the node. If the node is always
  interactive (like a checklist), set `editable: false` in the def.
- Heavy UIs (big editors) go in `FocusEditor` (full-window overlay, opened by double-click /
  Enter / `openFocus()`), and the canvas `Component` shows a compact preview. Set `heavy: true`
  and `editable: false` for such nodes.
- `toText(data)` returns plain text for search; the first line is used as the title.
- Task-holding nodes implement `tasks(d)` and `setTask(d, taskId, patch)` so the global Tasks
  view, reminders and search see their items. Use `TaskItem` from `src/shared/tasks.ts`, and the
  shared `TaskChips` / `TaskDetails` components from `src/renderer/features/tasks/`.
- Files: `fromDrop(f)` lets your node claim dropped/pasted files (`f.asset` is an `AssetInfo`
  already copied into the workspace; show it with `window.pb.asset.url(asset.id, asset.ext)`).

## Styling

- Put the node's CSS in `src/renderer/nodes/<folder>/style.css` and `import './style.css'` at the
  top of `index.tsx`. Prefix every class with `pb-<type>-`.
- Use only theme variables for colors: `--pb-text`, `--pb-textDim`, `--pb-node`,
  `--pb-nodeBorder`, `--pb-nodeHeader`, `--pb-panel`, `--pb-panel2`, `--pb-border`,
  `--pb-accent`, `--pb-accentText`, `--pb-danger`, `--pb-ok`, `--pb-warn`, `--pb-canvas`,
  `--pb-cat<Category>`. Fonts: `--pb-font`, `--pb-font-cond` (headings), `--pb-mono` (code only).
- Radii: `--pb-r-sm` (4px) for controls, `--pb-r-md` (6px) for cards.
- Copy is sentence case and plain ("Add column", not "ADD COLUMN"); empty states say what to do.
- Icons: `lucide-react`.

## Checks

- `npx tsc --noEmit -p tsconfig.web.json` must pass.
- Put pure logic (date math, layout, parsing) in a separate `.ts` file and unit-test it in
  `tests/unit/nodes/<type>.test.ts` (Vitest).
- `npm run build && xvfb-run -a -s "-screen 0 1600x1000x24" npx playwright test tests/e2e/nodes.spec.ts`
  creates one of every node type, opens every focus editor and reloads; it must pass.
