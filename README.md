# RoadWorks

A desktop, node-based visual workspace for planning mods and missions and keeping your own tasks and roadmap.
Notes, checklists, kanban boards, calendars, maps with grid references and NATO symbols, 2D level sketches, 3D
greybox block-outs, spreadsheets, charts, PDFs, images, video, audio, 3D models and live web pages all sit on one
infinite canvas, next to a roadmap of your projects, phases and cards.

RoadWorks is a single-user app and open source (MIT, see `LICENSE`). Boards and the roadmap live as plain files in a
workspace folder you choose (works with OneDrive or git). Nothing goes to a server. Share by exporting PNG, PDF or
Markdown, or hand someone a `.roadworks` board package they can double-click to import. Packages with the older
`.planboard` extension still open. The roadmap, or one project, exports as a `.roadmap.json` file that another
RoadWorks imports next to its own work (nothing is overwritten), or as Markdown for reading.

RoadWorks is one of the Works apps. BaseWorks installs and updates it and connects your AI apps to it, but RoadWorks
also runs on its own.

## Highlights

| Feature | How |
|---|---|
| Agents draw on your boards | Connect Claude Code, Codex, Claude Desktop or Cursor on BaseWorks' **AI APPS** page (Settings > Agents shows which are connected and opens it), or copy the setup from Settings > Agents into any MCP client; or ask from the Agent panel (`Ctrl J`). Mention `@claude` or `@codex` in a comment. Each agent run is one undo step. |
| Roadmap | Folders of projects, each a timeline of phases and cards with a status; Overview shows every project at once. Link a GitHub repo per project and check what was released, merged and fixed. **Export roadmap…** / **Export project…** save a `.roadmap.json`; **Import roadmap…** merges one in; **Markdown…** saves it for reading. |
| Video links | Paste a YouTube, Vimeo, Twitch or video URL: thumbnail, play in place, bookmarks |
| Comments | `C`, then click a card or the canvas. The Comments panel is `Ctrl Shift M`. |
| Library | `I`: six icon sets, NATO symbols, pixel glyphs, your own PNG/SVG folders |
| Drawing | Shapes (star, diamond, polygon, callout…), text (`Shift T`), lasso (`L`); select strokes to move, scale, rotate and restyle |
| Auto-arrange | `Ctrl Shift L`: grid, flow, pack, sort into frames, align; frames can keep their cards sorted |
| Release kits | **Distribution**: a kit per project drafts the Workshop text and changelog from the roadmap, composes a Discord post and showcase images, and exports it all as a zip |

## Install (Windows)

Install it with BaseWorks, or download `RoadWorks.zip` from the GitHub release, unzip it and run
`RoadWorks\RoadWorks.exe`. Each release also carries `RoadWorks.zip.sha256` to check the download. The build is not
code-signed, so Windows SmartScreen may say "Windows protected your PC": choose **More info**, then **Run anyway**.

On first start, choose **Create a workspace** and pick an empty folder.

## Using it

| Do this | How |
|---|---|
| Add something | Double-click empty canvas, use the left rail, or paste/drop files, images, links and text |
| Search everything, run any command | `Ctrl K` |
| Quick-add a task | `Ctrl Shift A`, e.g. `Fix vehicle spawn !high #release fri 5pm remind 30m before` |
| Move around | Page tabs in the top bar (Overview, Boards, Roadmap, Tasks, Templates, Distribution); the Panels buttons in the toolbar show or hide each page's panes; Ctrl K searches every command |
| See every task | The **Tasks** page (overdue, today, next 7 days, later) |
| Boards inside boards | Rail button **Board inside this board**, or `+` in the BOARDS pane |
| Brief from frames | Wrap content in frames (`Ctrl Shift F`), then **Export > PDF** (one page per frame) or **Present** |
| Plan an op | Add a **Map** node, set the terrain (Everon or Arland) and drop in a map screenshot |
| Block out a level | **Greybox** node, then export `.glb` / `.obj` for Blender or Workbench |
| Start from a template | **Templates**: OPORD, Mod roadmap, Mission design, Level design, Weekly planner, Bug triage |
| Roll back | **Version history** (clock icon): snapshots every 10 minutes while you work |
| All shortcuts | `?` |

## Workspace folder

```
workspace.json        name, board tree, settings
boards/<id>.json      one file per board
roadmap.json          the roadmap: folders, projects, phases, cards
assets/<sha256>.<ext> images, PDFs, models... stored once each
snapshots/<id>/       version history (gzip)
templates/            your saved templates
```

Settings, the library and agent connections live in `%APPDATA%\RoadWorks`.

## Develop

Requires Node 22+.

```
npm install
npm run dev          # run with hot reload
npm test             # unit tests (Vitest)
npm run build && npx playwright test   # end-to-end tests (use xvfb-run on Linux)
npm run dist:win     # Windows installer + zip in dist/ (Wine needed when building on Linux)
npm run templates    # rebuild resources/templates/*.roadworks
```

Writing a new node type: `docs/NODE_GUIDE.md`.

## License

MIT. See `LICENSE`.
