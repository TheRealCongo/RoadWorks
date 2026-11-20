<!--
People see the newest section in a "What's new" window the first time they open an update. Write it in plain
words: a few short lines about what changed for them, no internal or code names. This comment is never shown.
-->
# Changelog

Versions: major = big features or overhauls, minor = features, patch = bug fixes. Each release's notes are the section
under its version; the release workflow publishes them with the build.

## 2.3.0

- **A new name: RoadWorks.** The app is now called RoadWorks and is one of the Works apps. BaseWorks installs and updates it, and it also runs on its own.
- **Now open source.** RoadWorks is free and open source under the MIT licence.
- **Your boards and roadmap stay on your PC.** The team features are gone: shared projects, teammates' edits, Messages, boards shared live and team templates. Nothing is sent to a server; share a board or a roadmap by exporting it.
- **Export and import roadmaps.** On the Roadmap, Export roadmap saves the whole roadmap and Export project saves one project, as a .roadmap.json file another RoadWorks can import; Markdown saves it for reading. Import roadmap adds a file next to your own work without overwriting anything: a name that is already taken gets "(imported)".
- **A new file type for board packages: .roadworks.** New packages and templates are saved as .roadworks. Your .planboard files still open, import and double-click as before.
- **A new icon** on the taskbar, the desktop shortcut and the window.
- **A new look, the same on every Works app.** A coloured strip runs down the left with the app's name, a button for each Works app (click one to open it, or bring it forward if it is already open) and, below, Settings and Help. Text is in normal sentence case, with a new typeface. There are three themes: Light (the new default), Dark and High contrast. The old Console, Midnight and OD green themes become Dark, and Paper becomes Light; your own themes still work, and their accent is now called App colour (a custom theme has a RoadWorks colour button to put it back).
- **The bars have moved.** The page tabs (Overview, Boards, Roadmap, Tasks, Templates, Distribution) now run along the top bar, with the readouts on the right and a Search commands button that opens the Ctrl K list. The panel tabs (Boards, Canvas, Library and so on) are the Panels buttons on the right of the new toolbar below it. New board, Open workspace and Export moved from the bottom bar to the left of that toolbar. The bottom bar is now a status bar: whether everything is saved, the Agents switch, and the version. Settings moved from the bottom bar to the left strip, and Help there opens the keyboard shortcuts.
- **Open the other Works apps from Ctrl K.** The command list has an Open row for each other Works app.
- **The canvas stays dark in every theme**, so notes, sticky notes and drawings look the same in Light as before.

## 2.2.7

- **You can always see which drawing tool is on.** The bar above the board now starts with the tool's name and icon, and the Shapes button shows the shape you picked. Shift+L goes back to the Line tool (L is still the Lasso), and the Shortcuts sheet lists every tool key.
- **Pasted drawings land at your pointer.** Copied strokes are pasted centred on the pointer, like pasted notes; pasting over the original steps the copy a little down and to the right.
- **Quick strokes keep their shape.** A fast pen or highlighter stroke no longer loses points, and a fast lasso selects what you circled.
- **No lost keys in a new note.** Typing straight after making a note keeps every letter.

## 2.2.5

- **Connecting AI apps has moved to the launcher's AI APPS page**, which connects each AI app to all your apps at once. Settings → Agents shows which AI apps are connected and opens the launcher to change that.

## 2.2.4

- **AI apps now see a pen tap for what it is.** A single tap with the pen draws a dot, but an AI reading the board was told it was an empty 0 x 0 mark with no size, and the board's overall size left the dot's width out. The board summary now gives each drawn stroke its real box, its pen size, colour and point count.
- **Pictures of a board show its board links.** In an AI's picture of a board, and in the preview when you save a board as a template, every link to another board said "Board deleted". Now each shows the board's name, preview and counts, as in the app; only a link to a board that is really gone says "Board deleted".
- **A card board made from a template gets its name and a link.** Whether you or an AI made it, the board's heading kept the template's text (such as "Bug triage"), and the project's board had no link to it. Now the heading shows the board's name, and the project's board links to it.
- **Notes from AI apps keep names and tables.** Underscores inside a name such as LightCeiling_02_lamp no longer turn part of it into italics, and a table an AI writes becomes a real table in the note instead of one run-together paragraph.
- **Settings → Agents works when Claude Code has the app only in some project folders.** It used to say "Not connected", and Connect would have added it to every Claude Code session again. Now it shows Connected, Update keeps it in just those folders, and Disconnect removes it from them.

## 2.2.3

- **AI apps now reach the app through the launcher's connector**, so it doesn't run in the background unless you open it or ask an AI to use it. If an AI app was connected, the app updates its connection for you.
- **The launcher can update the app when it is set to close to the tray.** Before, the update could stop because the app stayed open in the tray.
- **The first request an AI app sends to a closed app no longer times out.** And when an AI app starts it, a window you keep maximized no longer pops up.
- **Zooming out no longer breaks a board that has a chart.** Zooming far enough out for cards to show as icons could stop with "Cannot delete property 'push'" when the board had a chart on it and you had edited the board since opening it. The chart now keeps its own copy of the numbers.

## 2.2.2

- **Agent runs keep their working files to you.** The files the app writes for an AI run in the temp folder can now be read only by your own account (this already held on Windows).

## 2.2.1

- **A page that can't be shown no longer blanks the whole window.** Going from Boards to Overview could leave only the background colour until the app was force-closed. Now the bars stay, and the page says what went wrong: press Try again or pick another page.

## 2.2.0

- **The launcher now installs and updates the app.** It no longer updates itself.
- **New workspaces go in your launcher's work folder.** Just give the workspace a name; the app doesn't ask where. Open a workspace starts there too.
- **Nothing to redo.** Your current workspace opens as before.
- **What's new.** After each update, the app shows you what changed, once.
- **A new layout.** Pages run along the bottom (Overview, Boards, Roadmap, Tasks, Templates, Distribution), and the panels you can show or hide run along the top. The app opens on the page you used last.

## 2.1.0

- **Overview tab.** The first tab on the Roadmap shows every project at once: totals, what's coming up, each project's phases as a progress bar, work per folder, and the next cards to pick up. Click a project or card to open it.
- **New app icon** on the taskbar, desktop shortcut and window.
- **Sign in with GitHub works.** Settings → GitHub signs you into your own GitHub account, so Check GitHub and agents can read your private repos.
- **Updates no longer fail while an agent is connected.** Claude Code or Codex sessions using the app's tools keep a background copy of it running, which used to block the update half way. The updater now moves those files aside and finishes. This takes effect from the next update after 2.1.0: to install 2.1.0 itself, close those agent sessions first, then press Restart to update.

## 2.0.0

- **Fold a phase** by clicking its dot on the timeline. **Long phases scroll on their own**, like a teleprompter or a carousel (your choice); scroll with the mouse to take over.
- **GitHub per project.** Add a project's repo, sign in with GitHub (private repos work), and use Check GitHub to see what was released, merged and fixed. Agents can bring the roadmap up to date from the same history.
- **Cards with their own board.** Link a board to a roadmap card, or make one from a template such as Bug triage. The card sits on the board's kanban and moves along as its status changes, also when an agent changes it.
- **Templates you can see.** Templates show a picture of their board, can be filtered by category, and are made with a short guided creator.
- **Distribution.** Make a release kit per project: a guided setup drafts the Workshop text and changelog from the roadmap and gathers your board pictures and testing screenshots. Compose a Discord post (posted only when you press Post), showcase images and GIFs, and export it all as a zip.
- **Updates.** When a new version has downloaded, the app says so with a Restart now button; otherwise it installs when you close it. Updates download once instead of twice.
- **Fixed:** a crash in the background renderer ("Object has been destroyed") when the app closed while drawing previews.
