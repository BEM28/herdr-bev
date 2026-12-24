# BEV for Herdr

**A small IDE inside [Herdr](https://herdr.dev): your AI agents, an editor, Source Control and a live phone
simulator, in one dark workspace with a single lime accent.**

[Bahasa Indonesia](README.id.md)

![BEV](preview.png)

BEV is a Herdr layout. Your spaces sit on a timeline in the sidebar, each one showing the AI working in it as a
little pixel pet. The work area holds your terminals plus an editor, a VS Code-style Source Control panel, a
files tree with an IDE right-click menu, and the iOS Simulator or Android emulator.

## Features

- **Spaces timeline:**
  - Every space shows its AI as a pet: a crab for Claude Code, a robot for Codex, a penguin for OpenCode, an
    astronaut for Antigravity, a herald for Hermes, and a sheep for the rest. The pet types, waves when it needs
    you, cheers when it's done and naps when idle.
  - Status pills ("● 1 typing", "● 1 needs you") and a timeline stop that pulses while agents work.
  - Each space's tabs hang under it as branches (├─ └─), with the AI's pet or the program's icon (shell, npm, editor…) and what the tab is doing
    ("typing", "needs you", "done"). Click a tab to go there, double-click to rename it, right-click for its
    menu. The **+** next to a space's name opens a new tab in that space, and **▾ / ▸** folds its tabs away
    (small) or shows them (expanded). There is no separate tab bar.
- **Editor** (⌘⇧E):
  - Tabs, syntax highlighting (TypeScript, JavaScript, Dart, Swift, Kotlin, Python, Rust,
    Go, HTML/Svelte/Vue, CSS, JSON, YAML, Markdown, shell and more), ⌘S to save, and a warning when a file changed on disk.
  - **Markdown preview:** a `.md` file has **Code / Split / Preview** in the editor bar. Split shows the rendered
    page beside the code and follows your typing.
  - **Format** with the project's own Prettier, or `dart format` for Flutter, by hand (⌥⇧F) or on every save.
- **Files:**
  - **AI mode:** while the focused tab runs an AI agent, FILES lists the files it changed instead of the tree,
    newest first, with how long ago each was written and a pulsing "editing" mark while it writes. Click one for
    its live diff. **Changed / All** switches back to the tree. Outside git it lists files written in the last
    2 hours.
  - Click a file to open it in the editor.
  - Right-click for New File, Rename, Move to Trash, Reveal in Finder, Open Terminal Here and Copy Path.
  - **Cut**, **Copy** and **Paste** from the same menu (a cut item is dimmed until you paste it; a copy beside a
    taken name becomes "name copy.ext"), or **drag** a file or folder onto another folder to move it.
  - In Flutter projects, also **Open iOS in Xcode** and **Open Android in Android Studio**.
- **Source Control** (everything in VS Code's Source Control "…" menu):
  - **Sync Changes:** the title shows ⟳ with what's incoming and outgoing (`2↓ 1↑`); click it, or the main
    button when there's nothing to commit, to pull and push. A branch that isn't on a remote yet gets
    **Publish Branch** instead. Auto Fetch (every 3 minutes) is in the menu.
  - **Commit** with the ▾ menu: Commit Staged, Commit All, Commit & Push, Commit & Sync, Amend, Signed Off,
    No Verify, Commit Empty and Undo Last Commit (its message goes back in the box).
  - **… menu:** Pull, Push, Fetch, Checkout to…, and submenus for Commit, Changes, Pull/Push (Pull Rebase, Pull
    from…, Push to…, Force with lease, Tags, Fetch Prune / All), Branch (Merge, Rebase, Create, Create From,
    Rename, Delete, Delete Remote, Publish), Remote (Add, Remove), Stash (Stash, Include Untracked, Staged,
    Apply, Pop, View, Drop, Drop All) and Tags (Create, Delete, Delete Remote, Push), plus Show Git Output.
  - **Changes:** stage, unstage or discard per file or all at once (discard asks first; new files go to the
    Trash). In a diff, **Stage / Unstage / Revert** one block at a time. Right-click a file for Open Changes,
    Open File, Add to .gitignore, Reveal in Finder and Copy Path.
  - **Conflicts:** a MERGE CHANGES list with Accept Current / Accept Incoming / Mark as Resolved, and a bar with
    **Continue / Abort** (and Skip for a rebase) while a merge, rebase, cherry-pick or revert is stopped.
  - **Graph** with branch and tag pills, which you can resize. Click a commit for its files; right-click for
    Checkout, Create Branch / Tag, Cherry Pick, Revert, Reset (soft, mixed, hard), Copy Hash / Message, and
    Checkout / Merge / Rebase / Delete for the branches on it.
  - Not a repository yet? **Initialize Repository** or **Clone Repository…**.
- **Simulator** (⌘⇧S): pick, boot and use an iOS simulator or Android emulator right in the panel.
- **All sessions:** click the "Bem Workspaces" title to reopen a past Claude Code, Codex or Gemini session of the
  project.
- **Your own title:** right-click the title to rename it and the line under it. Enter saves, Esc cancels.
- **Look:** neutral near-black greys with one lime accent (Twicklr's lime and status colours), Menlo for code and Geist for the
  interface.

## Install

Ask your Herdr agent:

> Read ~/.config/herdr-app/AGENTS.md, then add this layout: https://github.com/BEM28/herdr-bev

Or by hand:

```sh
git clone https://github.com/BEM28/herdr-bev
cd herdr-bev
cp layouts/bev.json layouts/bev.svg ~/.config/herdr-app/layouts/
cp themes/bev.json ~/.config/herdr-app/themes/
cp -R mods/* ~/.config/herdr-app/mods/
herdr-app do layout.switch --name bev
```

Then merge [`keys.json`](keys.json) into `~/.config/herdr-app/keys.json`. Keep any shortcut you already use. If
a mod folder with the same name already exists, don't overwrite it.

To go back to another layout, press ⌘⇧L or pick one in Settings › Look.

## Examples

### Edit a Flutter project and run it on the simulator

1. Open a terminal in your project (for example `~/code/my_app`) and press **⌘⇧E**. The editor opens with FILES
   beside it.
2. Click `lib/main.dart` in FILES. Change something, press **⌥⇧F** to run `dart format`, then **⌘S**.
3. Press **⌘⇧S** and pick an **iPhone** in the device list (it boots if it's off). Then, in the terminal:

   ```sh
   flutter run
   ```

   The app appears in the panel. Tap, swipe and type on it with the mouse and keyboard.
4. Need Xcode for signing? Right-click any file in FILES and choose **Open iOS in Xcode**.

### Format TypeScript on every save

Open a `.ts` file in the editor and click `format on save: off` in its status line. From then on every **⌘S**
first runs the project's own Prettier with the project's `.prettierrc`. That's the copy in `node_modules/.bin`,
or `npx prettier@3` when the project has none.

### Start a feature branch

1. Click **SOURCE CONTROL** in the top bar, then the branch name next to its title (⎇ main ▾).
2. Type `feature/login`, choose **Create new branch "feature/login"** and press **Enter**.
3. To pick up a teammate's branch, choose it under **REMOTE BRANCHES**. BEV creates a local branch that tracks
   it.

If uncommitted changes would be overwritten, git refuses and the panel shows why. Nothing is lost.

### Commit and push

1. In **SOURCE CONTROL**, hover a file under CHANGES and click **+** to stage it, or click **+** on the CHANGES
   header to stage everything.
2. Type a message and press **Enter** to commit, or open the **▾** menu for **Commit & Push**. A new branch gets
   its upstream automatically (`push -u origin HEAD`).

### Throw away an experiment safely

Hover a file under CHANGES and click **↺**, or use **Discard All Changes** on the header. BEV always asks first.
Edited files go back to their last staged or committed version, staged changes are kept, and new files are
moved to the macOS Trash instead of being deleted.

### See what your agents are doing

Start Claude Code in one space and Codex in another. The sidebar shows a crab and a robot. When one stops to
ask you something, its timeline stop turns amber, the pet waves and "● 1 needs you" appears. Click the space to
jump there.

## Shortcuts

| Shortcut | Where | What it does |
|---|---|---|
| ⌘⇧E | BEV | Open the editor for the focused terminal's folder |
| ⌘⇧S | BEV | Show or hide the simulator panel |
| ⌘S | Editor | Save (and format first when "format on save" is on) |
| ⌥⇧F | Editor | Format the file |
| ⌘W | Editor | Close the file (asks first if it has unsaved changes) |

## Requirements

- macOS and Herdr 0.1.21 or later.
- `git`.
- For formatting: Node (Prettier) and/or Flutter (`dart format`).
- For the simulator: Xcode for iOS and/or the Android SDK with an emulator image built for your Mac's chip.
- For All sessions: Python 3.

## What it runs

- **Programs:**
  - `git` (Source Control)
  - `npx prettier@3` and `dart format` (formatting)
  - `open` and `pbcopy` (the FILES menu)
  - `xcrun simctl` and `adb` (the simulator)
  - `python3` (the session list)
- **Network:**
  - `npx prettier@3` downloads from npm the first time you format without a project Prettier.
  - The simulator panel downloads `serve-sim` from npm the first time you show an iOS simulator.
- **Telemetry:** none. BEV sends nothing anywhere and has no update checks.

## How it's built

[RECIPE.md](RECIPE.md) describes every part (sizes, colours, mods and behaviour), so an agent can rebuild BEV
from scratch.

## Credits

BEV builds on [Pixel HQ](https://github.com/bnhan2710/pixel-hq) (MIT), [Herdr Sim](https://github.com/wobsoriano/herdr-sim)
(MIT) and Herdr's own mods (Apache-2.0). Its look follows the Twicklr design system. See [NOTICE.md](NOTICE.md).

## License

MIT, see [LICENSE](LICENSE). Parts from other projects keep their own licenses, listed in [NOTICE.md](NOTICE.md).
