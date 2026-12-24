# BEV

A Herdr workspace built as a small IDE in a neutral dark look (near-black grey panels, one lime accent; Twicklr's lime and status colours). On the left
are your spaces as a timeline, each showing its AI as a Pixel HQ pet. On the right is a work area with terminals,
an editor, a VS Code-style Source Control panel, the files tree and a live iOS or Android simulator.

![BEV](preview.png)

## What you see

The `bev` layout is a flat row on `#0A0A0A`: no window padding, and 1px `#262626` lines between the regions.

- **Sidebar** (268px, `#111111`):
  - **Brand** (46px): "Bem Workspaces" in Geist bold 13.5px, "ENGINEERING FLOOR" in Menlo 9.5px under it,
    and keyboard, search and sidebar-toggle buttons. No logo. Clicking the title opens the **All sessions** popup;
    right-click edits the title and subtitle in place (localStorage `brand.title` / `brand.subtitle`).
  - **Spaces** (fills the rest): one timeline per machine.
    - **Machine header**: a small tinted icon, the machine name in Menlo caps and "N spaces".
    - **Timeline**: a thin `#262626` line with a round stop per space. The stop is filled lime where you are,
      amber `#FFB938` when an agent needs you, and has a softly pulsing halo while agents work.
    - **Space card** (68px):
      - A 34px tile with no border, showing the space's AI as its Pixel HQ pet in its agent's mood: crab for
        Claude Code, robot for Codex, penguin for OpenCode, astronaut for Antigravity, herald for Hermes,
        sheep for the rest. A second, different AI sits in a small badge (+N for more). A space with no
        agents shows its first letter.
      - The name, a muted Menlo line (branch · N agents), and Twicklr pills ("● 1 typing", "● 2 idle",
        "● 1 needs you", "● 1 shipped").
      - The active space has a `#1F1F1F` background and a 3px lime bar.
    - **Tab rows** (26px) under each space card, one per tab, as a subtree: a 1px `#383838` branch (├─ └─),
      the AI's pet (18px, in its mood) or a 12px icon on a `#181818` square (Herdr's program icon, such as
      npm, node or a terminal for a shell; a violet code icon for the editor; a cyan phone for the simulator), the tab name, and a pill for its
      state ("typing" lime, "needs you" amber, "done" green). The open tab has a `#181818` background and a ×.
      Click selects it (and its space), double-click renames, right-click opens the tab menu.
    - A grey "+" (22px, lime border on hover, `#181818`, 1px `#262626`) on the right of each space's name opens the new-tab menu
      (Terminal, agents, worktree) for that space. Before it, a ▾ / ▸ fold button hides that space's tab rows
      (showing the tab count) or shows them; folded spaces are kept in localStorage `tabs.folded`.
  - **Footer** (62px): Settings and Add machine.
- **Top bar** (42px), with no tabs and no "+" (both live in the sidebar):
  - the buttons EDITOR, FILES, SOURCE CONTROL and SIMULATOR (flat, rounded 7, 1px line)
- **Work area** (10px padding and gap):
  - Terminal panes are rounded (10) `#0C0C0C` cards with a 1px `#262626` border and a `#4A4A4A` (grey) focus line.
  - The pane header (40px) shows the agent's pet, name, a grey job chip and folder. Plain terminals show their
    title only.
  - The right panel (368px, hidden until a button opens it) is a stack of FILES, SOURCE CONTROL and SIMULATOR.
- **No bottom status bar.** The MusicBox sits at the left of the top bar (`bev-status` with
  `{mode: "music"}`): a MUSICBOX button, or the player (prev, play/pause, stop, next, title, time) while it plays.
  It also keeps the music polling, the ctrl-shift-m key and the Dock badge for agents that need you. The
  switcher (⌘`), hotkeys and the command palette are still on their keys.

Colours (neutral greys; lime `#A2DB36` only as an accent: primary buttons, the active mark, small status pills):
- backgrounds: `#0A0A0A`, `#111111`, `#0C0C0C` (code), raised `#181818`, hover `#212121`, selected `#1F1F1F`
- lines: `#262626` and `#383838`
- text: `#F2F2F2`, `#A3A3A3` and `#7A7A7A`
- states: amber `#FFB938`, violet `#B49CFF`, red `#FF6170`, cyan `#4FD8FF`, green `#7EE787`

Fonts: Menlo for code, terminals and labels, and Geist for the interface.

## How it behaves

- **Agents:**
  - working: the pet types and a lime halo pulses on its stop
  - blocked: the pet waves and the stop turns amber
  - done: the pet cheers
  - idle: the pet takes a coffee break, then naps
- **EDITOR** (⌘⇧E) opens `bev-editor` in a new tab for the focused terminal's folder and shows FILES beside it.
  - The editor has open files as tabs, syntax colours (Herdr's grammars: js, python, json, html, css, rust, go, yaml, bash,
    markdown, java, c, cpp, scala, ruby, lua, php, sql; TypeScript borrows js, Dart and Kotlin java, Swift rust,
    Svelte/Vue html), the file type in the status line; Markdown files get a Code / Split / Preview
    switch (localStorage `mdView`, default Split) with `TextView.markdown` beside or instead of the code, redrawn at
    most every 150ms while typing, ⌘S save, ⌘W close the file,
    and ⌥⇧F format: the project's own Prettier, else `npx prettier@3`, or `dart format` for Dart.
  - "format on save" is a toggle in its status line.
  - A file changed on disk since it was opened shows a banner offering Reload or "save again to overwrite".
- **FILES:**
  - **AI mode** (the focused pane's program is an agent): a **Changed / All** toggle (localStorage `aiView`,
    default Changed) in the header. Changed lists the git changes of the repo (porcelain marks) sorted by mtime,
    newest first: icon and letter in the mark's colour (A green, M amber, D red, struck through), name, folder,
    "5m" or a pulsing lime "editing" pill within 20s. Click shows `git diff HEAD` (or the whole new file) as a
    read-only diff, refreshed when the file's mtime moves; it re-scans every 3s while in AI mode. Outside git it
    lists files written in the last 2 hours (`find -mmin -120`, heavy folders pruned, every 10s at most).
  - **Click a file** to open it in the editor of its project in this space (or a new editor).
  - **Right-click** for: Open in Editor, Open with Default App, New File/Folder, Reveal in Finder, Open Terminal
    Here, Copy Path, Copy Relative Path, Rename, Move to Trash, and Open iOS in Xcode / Open Android in
    Android Studio in Flutter projects.
  - **Cut / Copy / Paste** in the same menu: Cut and Copy keep the item in shared `bev-files.clipboard` (a cut
    row is drawn at 45% opacity); Paste on a folder (or a file's folder) moves or copies it there. A copy onto a
    taken name becomes "name copy.ext", then "name copy 2.ext"; a cut onto a taken name stops with a message.
  - **Drag & move:** drag a row more than 5px, then release on a folder row (or a file row, meaning its folder).
    The target folder is lit lime, a closed folder opens after 0.7s of hovering, and a bar at the bottom says
    "Move name → folder". A folder can't go into itself; a taken name stops with a message.
  - While an editor tab is shown, FILES shows that editor's folder.
- **SOURCE CONTROL:**
  - **Commit box:** the branch next to the title, a message box (Enter commits), and a lime ✓ Commit button.
    It commits what is staged; with nothing staged it commits everything ("Commit All").
    Its ▾ menu has Commit & Push (retries `push -u origin HEAD` without an upstream), Amend Last Commit and,
    for a branch with no upstream, Publish Branch (`push -u <remote> <branch>`, origin first; one entry per remote
    when there are several). With nothing to commit on such a branch the main button becomes Publish Branch, and
    a cloud icon shows in the title bar.
  - **Lists:** STAGED CHANGES and CHANGES with counts, status letters (M amber, A/U green, D red struck through)
    and icons tinted by file type. Hovering shows + (stage), − (unstage) and ↺ (discard); the headers stage,
    unstage or discard all.
  - **Discard** always asks first in a red bar. Tracked files go back to their staged or committed version
    (staged changes stay), new files go to the macOS Trash (`git clean` on another machine), and conflicts
    are skipped.
  - **GRAPH:** the last 60 commits with lime dots and ref pills (local lime, remote cyan outline, tags amber).
    Drag the bar above it to resize (double-click resets). Picking a file shows its diff in place of the graph.
- **SIMULATOR** (⌘⇧S): `herdr-sim` in the panel. You can pick, boot and use an iOS simulator or Android
  emulator there.
- **Title click:** the All sessions popup (Claude Code, Codex, Gemini, Pi, OpenCode sessions of the project;
  macOS with Python 3).

## Built from

- **Layout** `layouts/bev.json`: root `row` with `theme: "bev"`, `toast: "bev-toast"`, `font: "Menlo"`,
  `ui_font: "Geist"`, `titlebar: "none"`, `traffic_lights: [12, 16]`, and the colours above in `colors`.
  - `sidebar` column: `brand` (`bev-brand`), `sidebar-lists` with `spaces` (`bev-spaces`, weight 1), and
    `sidebar-footer` (`bev-brand` with `{footer: true}`).
  - `work` column:
    - `topbar` row (42px, no divider): `music` (`bev-status`, props `{mode: "music"}`, 420px) and `tabs`
      (`bev-tabs`, weight 1)
    - `work-body` row with `main` (`{tab: "active"}`, pane header `bev-pane`) and the hidden `panel` column,
      whose `panel-body` stack holds `files` (`bev-files`), `changes` (`bev-changes`) and `herdr-sim`
      (`herdr-sim`, props `{frames: "panel"}`)
- **Theme** `themes/bev.json`: background `#0C0C0C`, foreground `#F2F2F2`, cursor `#A2DB36`, Twicklr ANSI colours.
- **Mods:**
  - From Pixel HQ (github.com/bnhan2710/pixel-hq), renamed `company-*` → `bev-*` and restyled: bev-spaces,
    bev-status, bev-pane, bev-tabs (plus EDITOR, SIMULATOR and Source Control buttons), bev-menu,
    bev-new-menu, bev-switcher, bev-hotkeys, bev-music, bev-machine-add, bev-worktree, bev-toast, bev-brand,
    bev-files and bev-changes (rewritten as Source Control).
  - bev-agents: Pixel HQ's office mod, kept only for its overlays (the needs-you list).
  - New: bev-editor, bev-files-menu and bev-sessions.
  - Third party: `herdr-sim` and `herdr-sim-screen` (github.com/wobsoriano/herdr-sim).
- **Programs:**
  - `git`, `sh`
  - `npx`/`node` and `dart` when formatting
  - `open`, `pbcopy`, Xcode and Android Studio from the FILES menu
  - `xcrun simctl`, `adb` and the emulator for the simulator
  - `python3` for the session list
- **Network:** `npx --yes prettier@3` and `npx serve-sim` download from npm on first use.
- **Files outside the mods:**
  - the session list reads the Claude/Codex/Gemini histories
  - FILES and the editor read and write the project's files
  - Discard moves new files to `~/.Trash`

## Watch out

- **Telemetry and updates:** Pixel HQ's telemetry and update checks are turned off in every `bev-*` copy. Don't
  re-enable the updater: it writes Pixel HQ's files, not BEV's.
- **New mods:** write a mod's `mod.json` before its `main.js` (or move the finished folder in). Otherwise Herdr
  docks a copy of the new mod into the shown layout's root.
- **Mod panes:** `panes()` lists them with `mod` set and `cwd` null. An editor learns its own tab from
  `on_size_change` and clicks, since only the shown tab lays out.
- **Git scans:** bev-files and bev-changes share a global git-scan map. A scan cut off by a mod reload counts
  as gone after 60s, or the panel would wait on "Loading…" forever.
- **Fonts:** Inter and Poppins (Twicklr's fonts) aren't required. BEV uses Geist (shipped with Herdr) and Menlo.
- **Platform:** only tested on macOS with Herdr 0.1.21.

## Done when

- `herdr-app check` passes for every `bev-*` mod, `herdr-sim` and `herdr-sim-screen`.
- `herdr-app do layout.switch --name bev` shows the sidebar timeline, with each space's AI as a pet, each space's tabs as a
  subtree under it, the top bar with MUSICBOX and its four buttons, and no bottom status bar.
- EDITOR opens an editor tab. Clicking a file in FILES opens it there, ⌘S saves it, and ⌥⇧F formats a `.ts`
  or `.dart` file.
- SOURCE CONTROL in a git repository shows the branch, staged and unstaged files, and the graph. Staging,
  unstaging, committing and a confirmed discard all work.
