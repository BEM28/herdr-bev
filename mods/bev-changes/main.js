// BEV Source Control: VS Code's Source Control panel in Twicklr colours, with what its "…" menu does.
// - Commit box: Commit / Commit All, and in its ▾ menu Staged, All, & Push, & Sync, Amend, Signed Off, No Verify,
//   Empty and Undo Last Commit. With nothing to commit the main button publishes the branch or syncs it.
// - Title: the branch (Checkout to…), Sync Changes (↓ behind ↑ ahead) or Publish Branch, Commit, Refresh and "…":
//   Pull, Push, Fetch, Branch, Remote, Stash and Tags actions, Auto Fetch and the Git output.
// - Merge Changes (conflicts), Staged Changes and Changes; right-click a file for its menu; a merge, rebase,
//   cherry-pick or revert in progress shows Continue / Abort.
// - A file's diff with Stage / Unstage / Revert per block; a commit Graph whose commits have a right-click menu.
// Menus, pickers, prompts and confirmations are drawn by mods/bev-changes-menu.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, v_virtual_list } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window, props, shared, setShared, run, openOverlay, pickFolder } from "herdr";

const ICON = "mods/bev-changes";
const MONO = "Menlo";
const LIME = "#a2db36";
const MENU = "bev-changes-menu", ACTION = "bev-changes.action";
const MENU_ROW = 28, MENU_SEP = 9, MENU_HEAD = 24;
const NETWORK = new Set(["push", "pull", "fetch", "clone", "ls-remote"]);
const OP_NAME = { merge: "Merge", rebase: "Rebase", "cherry-pick": "Cherry-Pick", revert: "Revert" };
// Every Git command the panels ran, newest last (Show Git Output).
const OUTPUT = globalThis[Symbol.for("bev.changes.output")] ??= [];

// One read of the repository's state: an operation in progress, the upstream and how far apart, remotes, stashes.
const INFO = `export GIT_OPTIONAL_LOCKS=0
g=$(git rev-parse --git-dir) || exit 1
for f in rebase-merge rebase-apply MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD; do [ -e "$g/$f" ] && printf 'state\\t%s\\n' "$f"; done
if u=$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null); then
  printf 'upstream\\t%s\\n' "$u"; printf 'count\\t%s\\n' "$(git rev-list --left-right --count 'HEAD...@{u}' 2>/dev/null)"
fi
git remote 2>/dev/null | while read -r r; do printf 'remote\\t%s\\n' "$r"; done
printf 'stash\\t%s\\n' "$(git stash list 2>/dev/null | wc -l | tr -d ' ')"`;
const APPLY = `p=$1; shift; printf '%s\\n' "$p" | git apply --whitespace=nowarn "$@" -`;
const IGNORE = `f=.gitignore; [ -s "$f" ] && [ -n "$(tail -c1 "$f")" ] && echo >> "$f"; printf '%s\\n' "$1" >> "$f"`;
const COPY = 'printf %s "$1" | pbcopy';

function menuHeight(items) {
  const own = items.reduce((h, i) => h + (i === "-" ? MENU_SEP : i.header ? MENU_HEAD : MENU_ROW), 8);
  const subs = items.filter((i) => i?.sub).map((i) => menuHeight(i.sub) + MENU_ROW + MENU_SEP);
  return Math.max(own, ...subs);
}

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    // A scan cut off by a mod reload never finishes: after a minute it counts as gone and a new one starts.
    const pending = scan && !scan.pollAt && !scan.task.is_done() && now - (scan.created ?? 0) < 60000;
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = { created: Date.now() };
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done() && Date.now() - (scan.created ?? 0) < 60000) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) { if (scans.get(repo) === scan) scans.delete(repo); continue; } // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
const key = () => JSON.stringify(location());
// Reads write nothing under .git (no index refresh or lock, no fsmonitor cookie):
// the folder watch would see it, and every refresh would start the next one.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const wideGlyph = /[\p{Ideographic}\p{Emoji_Presentation}\p{Extended_Pictographic}\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6]/gu;

function displayColumns(text) {
  let columns = text.length;
  for (const glyph of text.match(wideGlyph) ?? []) {
    if (glyph.length === 1) columns++;
  }
  return columns;
}

const rowHeight = size => Math.ceil(size * 1.8), charWidth = size => size * 0.64;
const untab = (text) => text.replace(/[^\t]*\t/g, (s) => s.slice(0, -1).padEnd((s.length - 1) - (s.length - 1) % 4 + 4));

function diffRows(lines) {
  let old = 0, next = 0;
  return lines.map((line) => {
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (match) { old = +match[1]; next = +match[2]; return { kind: "@", text: line }; }
    const kind = line[0];
    if (kind === "-") return { kind, number: old++, text: untab(line.slice(1)) || " " };
    if (kind === "+") return { kind, number: next++, text: untab(line.slice(1)) || " " };
    if (kind === " ") { old++; return { kind, number: next++, text: untab(line.slice(1)) || " " }; }
    return { kind: "", text: line };
  });
}

// Status letters as VS Code shows them, in Twicklr colours.
const STATUS_COLOR = { M: "#ffb938", A: "#7ee787", U: "#7ee787", D: "#ff6170", R: "#4fd8ff", "!": "#ff6170" };
const STATUS_TIP = { M: "Modified", A: "Added", U: "Untracked", D: "Deleted", R: "Renamed", "!": "Conflict" };
const STAGED = { A: "A", M: "M", D: "D", R: "R", C: "A", T: "M" };
const WORKTREE = { M: "M", D: "D", T: "M", A: "A" };
// A file icon tinted by its kind.
const EXT_COLOR = {
  dart: "#4fd8ff", yaml: "#b49cff", yml: "#b49cff", json: "#ffb938", swift: "#ff8a5b", kt: "#b49cff", java: "#ff8a5b",
  ts: "#6fb3ff", tsx: "#6fb3ff", js: "#ffd27a", jsx: "#ffd27a", mjs: "#ffd27a", md: "#a3a3a3", py: "#6fb3ff", rs: "#ff8a5b",
  go: "#4fd8ff", html: "#ff8a5b", css: "#6fb3ff", scss: "#ff8ad8", sh: "#7ee787", lock: "#7a7a7a", xcconfig: "#7a7a7a",
  pbxproj: "#6fb3ff", gradle: "#7ee787", plist: "#a3a3a3", toml: "#a3a3a3", svg: "#ffb938", png: "#b49cff", jpg: "#b49cff",
};
const extOf = (path) => { const b = path.split("/").pop().toLowerCase(), i = b.lastIndexOf("."); return i > 0 ? b.slice(i + 1) : ""; };


export default class Changes extends View {
  init(_props, cx) {
    this.staged = []; this.changes = []; this.merges = []; this.commits = []; this.branch = null;
    this.rows = []; this.longest = 0; this.gutterChars = 4; this.message = ""; this.handle = cx.focus_handle();
    this.folded = { merges: false, staged: false, changes: false, graph: false };
    this.hover = null;
    this.upstream = null; this.remotes = []; this.ahead = 0; this.behind = 0; this.op = null; this.stashes = 0; this.publishable = false;
    this.token = `sc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    this.autoFetch = localStorage.getItem("autoFetch") === "1"; this.fetchedAt = Date.now();
    // The height of the file lists, set by dragging the bar above GRAPH (null: sized to the lists, up to 360).
    const savedH = Number(localStorage.getItem("listH"));
    this.listH = savedH > 0 ? savedH : null; this.size = null; this.drag = null;
    this.branches = null; this.branchMenu = false;
    this.branchInput = InputState.new({ placeholder: "Select a branch or type a new name" });
    this.branchInput.on("change", (_e, cx) => cx.notify());
    this.branchInput.on("submit", (_e, cx) => { const first = this.branchChoices()[0]; if (first) this.switchTo(first, cx); });
    this.input = InputState.new({ placeholder: "Message (Enter to commit)" });
    this.input.on("change", (_e, cx) => {
      const hadMessage = Boolean(this.message.trim());
      this.message = this.input.value();
      if (hadMessage !== Boolean(this.message.trim())) cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.primary(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
    // Choices made in mods/bev-changes-menu come back here, for this copy only.
    this.seenAction = shared(ACTION)?.id ?? null;
    cx.timer.every(120, cx => {
      const a = shared(ACTION);
      if (!a || a.id === this.seenAction) return;
      this.seenAction = a.id;
      if (a.token !== this.token) return;
      if (a.data?.key && a.data.key !== this.context?.key) return; // the panel moved to another folder meanwhile
      this.act(a.op, a.value, a.data ?? {}, cx);
      cx.notify();
    });
    // Auto Fetch: every 3 minutes while the window is active, like VS Code's git.autofetch.
    cx.timer.every(30000, cx => {
      if (!this.autoFetch || !this.root || !this.remotes.length || this.busy || window()?.active === false) return;
      if (Date.now() - this.fetchedAt < 180000) return;
      this.fetchedAt = Date.now();
      const context = this.context;
      cx.spawn(async (cx) => {
        await this.git(["fetch", "--quiet"]).catch(() => null);
        if (this.current(context)) this.refresh(cx, true);
      });
    });
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading || this.busy) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  refresh(cx, force = false) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      this.context?.watch?.pending?.cancel();
      this.context = { key: next, on, dirtyAt: 0 }; this.root = null; this.staged = []; this.changes = []; this.merges = []; this.commits = []; this.branch = null;
      this.open = null; this.setLines([]); this.message = ""; this.input.set_value(""); this.error = null; this.note = null; this.limited = false;
      this.loading = false; this.ask = null; this.branchMenu = false; this.branches = null;
      this.expanded = null; this.details = new Map();
      this.upstream = null; this.remotes = []; this.ahead = 0; this.behind = 0; this.op = null; this.stashes = 0; this.publishable = false;
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading || this.busy) return;
    if (force || (context.catchUp && !context.dirtyAt)) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: force || visiting || context.catchUp,
      allowInactive: force || visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
        if (!this.current(context)) return;
        if (top.code !== 0) {
          this.root = null; this.staged = []; this.changes = []; this.merges = []; this.commits = []; this.open = null; this.setLines([]);
          this.error = "Not a git repository"; this.cwd = cwd; this.on = on; return;
        }
        const root = top.stdout.trim(), git = (args) => exec("git", [...READ, ...args], { cwd: root, on });
        this.watch(root, context, cx);
        const scan = await repoStatus(root, on, request, cx, () => this.context === context);
        if (!scan || !this.current(context)) return;
        const { status, started, pollAt, watchAt } = scan;
        context.lastStatus = started;
        context.pollAt = pollAt;
        context.watchAt = watchAt;
        if (context.dirtyAt <= started) context.dirtyAt = 0;
        if (scan.error) throw scan.error;
        if (status.code !== 0) throw new Error(status.stderr);
        if (request.urgent && request.after > started) context.catchUp = true;
        const entries = status.stdout.split("\0").filter(Boolean), shown = entries.slice(0, 1000);
        const staged = [], changes = [], merges = [];
        for (const entry of shown) {
          const x = entry[0], y = entry[1], path = entry.slice(3), xy = x + y;
          if (xy === "??") { changes.push({ path, code: "U", fresh: true }); continue; }
          if (xy.includes("U") || xy === "AA" || xy === "DD") { merges.push({ path, code: "!" }); continue; }
          if (STAGED[x]) staged.push({ path, code: STAGED[x] });
          if (WORKTREE[y]) changes.push({ path, code: WORKTREE[y] });
        }
        const hasHead = (await git(["rev-parse", "--verify", "-q", "HEAD"])).code === 0;
        const br = await git(["branch", "--show-current"]);
        const onBranch = br.code === 0 ? br.stdout.trim() : "";
        let branch = onBranch;
        if (!branch && hasHead) branch = (await git(["rev-parse", "--short", "HEAD"])).stdout.trim() + " (detached)";
        const info = await exec("sh", ["-c", INFO, "info"], { cwd: root, on }).catch(() => null);
        let op = null, upstream = null, ahead = 0, behind = 0, stashes = 0;
        const remotes = [];
        for (const line of (info?.stdout ?? "").split("\n")) {
          const [k, a, b] = line.split("\t");
          if (k === "state" && !op) op = { "rebase-merge": "rebase", "rebase-apply": "rebase", MERGE_HEAD: "merge", CHERRY_PICK_HEAD: "cherry-pick", REVERT_HEAD: "revert" }[a] ?? null;
          else if (k === "upstream") upstream = a || null;
          else if (k === "count") { ahead = Number(a) || 0; behind = Number(b) || 0; }
          else if (k === "remote" && a) remotes.push(a);
          else if (k === "stash") stashes = Number(a) || 0;
        }
        let commits = [];
        if (hasHead) {
          const log = await git(["log", "-n", "60", "--topo-order", "--format=%h%x1f%H%x1f%P%x1f%s%x1f%an%x1f%ar%x1f%D%x1e"]);
          if (log.code === 0) commits = log.stdout.split("\x1e").map((s) => s.trim()).filter(Boolean).map((line) => {
            const [hash, full, parents, subject, author, when, refs] = line.split("\x1f");
            return { hash, full, parents: (parents ?? "").split(" ").filter(Boolean), subject, author, when,
              refs: (refs ?? "").split(", ").map((r) => r.trim()).filter(Boolean) };
          });
        }
        if (!this.current(context)) return;
        this.root = root; this.on = on; this.hasHead = hasHead; this.branch = branch || null; this.onBranch = onBranch || null;
        this.upstream = upstream; this.remotes = remotes; this.ahead = ahead; this.behind = behind; this.op = op; this.stashes = stashes;
        // A branch without an upstream can be published (VS Code's "Publish Branch").
        this.publishable = Boolean(hasHead && onBranch && !upstream);
        this.staged = staged; this.changes = changes; this.merges = merges; this.commits = commits; this.limited = entries.length > 1000; this.error = null;
        const list = (o) => (o.staged ? staged : [...merges, ...changes]);
        if (this.open && !this.open.commit && !this.open.stash && !list(this.open).some((f) => f.path === this.open.path)) { this.open = null; this.setLines([]); }
        if (this.open?.commit || this.open?.stash) return; // already loaded; a commit doesn't change
        if (this.open) {
          try { await this.load(this.open, context); }
          catch { if (this.current(context)) this.setLines(["Cannot preview this diff (too large or unreadable)"]); }
        }
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  async load(open, context) {
    const root = this.root, on = this.on;
    const done = (lines) => { if (this.current(context) && this.open === open) this.setLines(lines.slice(0, 1500).map(line => line.length > 4000 ? line.slice(0, 4000) + "… (line truncated)" : line)); };
    if (open.stash) {
      // A stash: its whole patch, untracked files included when Git can.
      const args = ["stash", "show", "-p", "--no-color", "--no-ext-diff", "--no-textconv"];
      let r = await exec("git", [...READ, ...args, "--include-untracked", open.stash], { cwd: root, on });
      if (r.code !== 0) r = await exec("git", [...READ, ...args, open.stash], { cwd: root, on });
      if (r.code !== 0) throw new Error(r.stderr);
      done(r.stdout.trim() ? r.stdout.replace(/\n$/, "").split("\n") : ["This stash has no changes"]);
      return;
    }
    if (open.commit) {
      // A file in a commit: against its first parent, or the whole file for the first commit.
      const args = open.parent
        ? ["diff", "--no-ext-diff", "--no-textconv", "--no-color", open.parent, open.commit, "--", open.path]
        : ["show", "--no-ext-diff", "--no-textconv", "--no-color", "--format=", open.commit, "--", open.path];
      const r = await exec("git", [...READ, ...args], { cwd: root, on });
      if (r.code !== 0) throw new Error(r.stderr);
      const all = r.stdout.replace(/\n$/, "").split("\n"), first = all.findIndex((l) => l.startsWith("@@"));
      done(first < 0 ? [/Binary files/.test(r.stdout) ? "Binary file changed" : "No text diff available"] : all.slice(first));
      return;
    }
    const file = (open.staged ? this.staged : [...this.merges, ...this.changes]).find((f) => f.path === open.path);
    if (!file) return;
    let lines, patch = null;
    if (file.code === "!") {
      // A conflict: the file as it is, markers and all.
      const text = await readTextFile(`${root}/${file.path}`, { on }).catch(() => null);
      lines = text === null ? ["Cannot read this file (deleted on one side, binary or unreadable)"]
        : ["@@ -1 +1 @@ merge conflict: edit the file, then stage it to mark it resolved",
          ...text.slice(0, 400000).replace(/\n$/, "").split("\n").slice(0, 1500).map((l) => ` ${l}`)];
    } else if (file.fresh) {
      const text = await readTextFile(`${root}/${file.path}`, { on }).catch(() => null);
      if (text === null) lines = ["Cannot preview this file (binary, too large, or unreadable)"];
      else if (text.includes("\0")) lines = ["Binary file · no text diff"];
      else {
        const body = text.slice(0, 400000).replace(/\n$/, "").split("\n").slice(0, 1500);
        lines = [`@@ -0,0 +1,${body.length} @@`, ...body.map(l => `+${l}`)];
      }
    } else {
      const r = await exec("git", [...READ, "diff", ...(open.staged ? ["--cached"] : []), "--no-ext-diff", "--no-textconv", "--no-color",
        "--src-prefix=a/", "--dst-prefix=b/", "--", file.path], { cwd: root, on });
      if (r.code !== 0) throw new Error(r.stderr);
      const all = r.stdout.replace(/\n$/, "").split("\n"), first = all.findIndex((l) => l.startsWith("@@"));
      lines = first < 0 ? [/Binary files/.test(r.stdout) ? "Binary file changed" : "No text diff available"] : all.slice(first);
      // Kept whole for Stage / Unstage / Revert Block, which apply one hunk with its header.
      if (first >= 0) patch = { head: all.slice(0, first), body: all.slice(first) };
    }
    if (this.current(context) && this.open === open) open.patch = patch;
    done(lines);
  }

  setLines(lines) {
    this.rows = diffRows(lines);
    this.longest = Math.max(0, ...this.rows.map(row => displayColumns(row.text)));
    this.gutterChars = Math.max(4, String(Math.max(0, ...this.rows.map(row => row.number ?? 0))).length);
  }

  pick(path, staged, cx) {
    const same = this.open?.path === path && this.open.staged === staged && !this.open.commit && !this.open.stash;
    this.show(same ? null : { path, staged }, cx);
  }

  show(open, cx) {
    this.open = open;
    this.setLines([]); this.note = null;
    const context = this.context;
    if (open) cx.spawn(async (cx) => {
      try { await this.load(open, context); }
      catch (e) { if (this.current(context) && this.open === open) this.say(`Cannot preview this diff: ${e.message ?? e}`); }
      cx.notify();
    });
    cx.notify();
  }

  // ---- a commit's details (click a commit in GRAPH) ----

  toggleCommit(c, cx) {
    if (this.expanded === c.full) { this.expanded = null; cx.notify(); return; }
    this.expanded = c.full;
    this.details ??= new Map();
    if (!this.details.has(c.full)) {
      this.details.set(c.full, null);
      const root = this.root, on = this.on, context = this.context;
      cx.spawn(async (cx) => {
        const parent = c.parents[0] ?? null;
        const [body, names] = await Promise.all([
          exec("git", [...READ, "log", "-1", "--format=%B", c.full], { cwd: root, on }).catch(() => null),
          exec("git", [...READ, ...(parent
            ? ["diff", "--name-status", "-z", "--no-renames", parent, c.full]
            : ["diff-tree", "--root", "-r", "--no-commit-id", "--name-status", "-z", "--no-renames", c.full])], { cwd: root, on }).catch(() => null),
        ]);
        if (!this.current(context)) return;
        const parts = (names?.stdout ?? "").split("\0").filter((s) => s !== "");
        const files = [];
        for (let i = 0; i + 1 < parts.length; i += 2) {
          const code = { M: "M", A: "A", D: "D", T: "M", C: "A", R: "R" }[parts[i][0]] ?? parts[i][0];
          files.push({ path: parts[i + 1], code });
        }
        this.details.set(c.full, {
          message: (body?.stdout ?? c.subject).trim(), parent, files,
          error: names && names.code !== 0 ? (names.stderr.trim() || "Cannot list this commit's files") : null,
        });
        cx.notify();
      });
    }
    cx.notify();
  }

  pickCommitFile(c, f, cx) {
    const d = this.details?.get(c.full);
    this.show({ path: f.path, commit: c.full, hash: c.hash, subject: c.subject, parent: d?.parent ?? null, code: f.code }, cx);
  }

  // ---- running Git ----

  say(text, cx) { this.note = text; cx?.notify(); }

  log(label, r) {
    const text = r ? `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() : "";
    OUTPUT.push({ at: new Date(), label, code: r?.code ?? -1, text: text.length > 4000 ? text.slice(0, 4000) + "…" : text });
    if (OUTPUT.length > 200) OUTPUT.splice(0, OUTPUT.length - 200);
  }

  // Git with no terminal prompts and no editor (a merge or rebase --continue keeps its message); logged.
  async git(args, { root = this.root, on = this.on, timeout } = {}) {
    const wrap = Boolean(on) || window()?.platform !== "windows";
    const env = ["GIT_TERMINAL_PROMPT=0", "GIT_EDITOR=true", "GIT_MERGE_AUTOEDIT=no"];
    const r = await exec(wrap ? "env" : "git", wrap ? [...env, "git", ...args] : args,
      { cwd: root, on, timeout: timeout ?? (NETWORK.has(args[0]) ? 300000 : 30000) });
    this.log(`git ${args.map((a) => /\s/.test(a) ? JSON.stringify(a) : a).join(" ")}`, r);
    return r;
  }

  read(args) { return exec("git", [...READ, ...args], { cwd: this.root, on: this.on }); }

  // Runs steps one after another in the repo, then refreshes; the first failure stops and shows.
  // A step is git's arguments, { sh, args, label } for a script, or a function returning either (or null to skip).
  run(steps, cx, done) {
    if (!this.root || this.busy) return;
    const root = this.root, on = this.on, context = this.context;
    this.busy = true; this.note = null;
    cx.spawn(async (cx) => {
      try {
        for (const step of steps) {
          const s = typeof step === "function" ? await step() : step;
          if (!s) continue;
          let r;
          if (Array.isArray(s)) {
            r = await this.git(s, { root, on });
            if (r.code !== 0 && s[0] === "push" && /no upstream|has no upstream/i.test(r.stderr) && this.publishRemote()) {
              r = await this.git(["push", "-u", this.publishRemote(), "HEAD"], { root, on });
            }
          } else {
            r = await exec("sh", ["-c", s.sh, "bev", ...(s.args ?? [])], { cwd: root, on, timeout: 30000 });
            this.log(s.label ?? "sh", r);
          }
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").slice(-3).join(" ") || `failed (exit ${r.code})`);
          if (s[0] === "fetch" || s[0] === "pull") this.fetchedAt = Date.now();
        }
        if (this.current(context)) done?.();
      } catch (e) { if (this.current(context)) this.note = String(e.message ?? e); }
      finally { this.busy = false; this.refresh(cx, true); cx.notify(); }
    });
    cx.notify();
  }

  // Async work before a run (loading choices for a picker): failures show as the note.
  later(cx, work) {
    const context = this.context;
    cx.spawn(async (cx) => {
      try { await work(); } catch (e) { if (this.current(context)) this.say(String(e.message ?? e)); }
      cx.notify();
    });
  }

  // ---- popups (mods/bev-changes-menu) ----

  overlay(spec, size) {
    openOverlay({ mod: MENU, ...size, props: { token: this.token, ...spec, data: { ...(spec.data ?? {}), key: this.context?.key } } });
  }
  menu(items) {
    this.overlay({ mode: "menu", items }, { kind: "popup", at: "pointer", width: 290, height: Math.min(600, menuHeight(items)) });
  }
  choose(op, title, choices, extra = {}) {
    this.overlay({ mode: "pick", op, title, choices, ...extra }, { kind: "dialog", width: 480, height: 420 });
  }
  prompt(op, title, extra = {}) {
    this.overlay({ mode: "prompt", op, title, ...extra }, { kind: "dialog", width: 460, height: 196 });
  }
  confirm(op, title, message, extra = {}) {
    this.overlay({ mode: "confirm", op, title, message, ...extra }, { kind: "dialog", width: 460, height: 178 });
  }

  async refChoices(patterns, { skip = [] } = {}) {
    const r = await this.read(["for-each-ref", "--sort=-committerdate",
      "--format=%(refname)%1f%(refname:short)%1f%(committerdate:relative)%1f%(subject)", ...patterns]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || "Cannot list refs");
    return r.stdout.split("\n").filter(Boolean).map((line) => {
      const [ref, name, when, subject] = line.split("\x1f");
      const kind = ref.startsWith("refs/heads/") ? "local" : ref.startsWith("refs/tags/") ? "tag" : "remote";
      return { ref, value: name, label: name, detail: [when, subject].filter(Boolean).join(" · "), kind,
        icon: kind === "tag" ? "tag" : "branch", color: kind === "tag" ? "#ffb938" : kind === "remote" ? "#4fd8ff" : LIME };
    }).filter((c) => !c.ref.endsWith("/HEAD") && !skip.includes(c.value));
  }

  async stashChoices() {
    const r = await this.read(["stash", "list", "--format=%gd%x1f%gs%x1f%cr"]);
    return r.stdout.split("\n").filter(Boolean).map((line) => {
      const [ref, subject, when] = line.split("\x1f");
      return { value: ref, label: ref, detail: [subject, when].filter(Boolean).join(" · "), icon: "stash", color: "#b49cff" };
    });
  }

  remoteChoices() { return this.remotes.map((r) => ({ value: r, label: r, icon: "remote", color: "#4fd8ff" })); }

  // A remote for op: the only one is used as is, several ask first; the answer comes back as data.remote.
  withRemote(op, value, data, title, then) {
    if (data.remote) return then(data.remote);
    if (!this.remotes.length) return this.say("This repository has no remote. Add one first: … › Remote › Add Remote…");
    if (this.remotes.length === 1) return then(this.remotes[0]);
    this.choose("pickRemote", title, this.remoteChoices(), { data: { ...data, next: op, nextValue: value } });
  }

  publishRemote() { return this.remotes.includes("origin") ? "origin" : this.remotes[0] ?? null; }

  copy(text, cx) {
    if (window()?.platform !== "macos") return this.say("Copying needs macOS (pbcopy).", cx);
    exec("sh", ["-c", COPY, "copy", text]).catch(() => null);
  }

  // Shows the file in the editor of its project in this space (see mods/bev-editor), else opens a new one.
  openInEditor(path) {
    const abs = `${this.root.replace(/\/+$/, "")}/${path}`, machine = this.on ?? null;
    const space = spaces().find((s) => s.active);
    const tabs = new Map((space?.tabs ?? []).map((x) => [x.id, x]));
    const live = new Set(panes().filter((p) => p.mod === "bev-editor" && tabs.has(p.tab)).map((p) => p.tab));
    const target = Object.entries(shared("bev-editor.tabs") ?? {})
      .filter(([tab, e]) => live.has(tab) && (e.machine ?? null) === machine && abs.startsWith(e.root.replace(/\/+$/, "") + "/"))
      .sort(([a, x], [b, y]) => (tabs.get(b)?.active ? 1 : 0) - (tabs.get(a)?.active ? 1 : 0) || y.root.length - x.root.length)[0];
    if (target) {
      setShared("bev-editor.open", { id: `${Date.now()}-${Math.random()}`, abs, machine, tab: target[0] });
      run("tab.select", { id: target[0] });
    } else {
      run("tab.new", { name: "Editor", mod: "bev-editor", props: { id: `ed-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, folder: this.root, machine, open: abs } });
    }
  }

  // ---- what the menus do ----

  act(op, value, data, cx) {
    if (op === "showOutput") return this.showOutput();
    if (op === "clearOutput") { OUTPUT.splice(0); return; }
    if (op === "init") return this.initRepo(cx);
    if (op === "clone") return this.clone(value, cx);
    if (!this.root) return;
    const branch = this.onBranch, confirmed = data.confirmed === true;
    const again = (title, message, ok, danger = true) => this.confirm(op, title, message, { ok, danger, value, data: { ...data, confirmed: true } });
    switch (op) {
      // Commit
      case "commit": return this.commit({}, cx);
      case "commitStaged": return this.commit({ scope: "staged" }, cx);
      case "commitAll": return this.commit({ scope: "all" }, cx);
      case "commitPush": return this.commit({ after: "push" }, cx);
      case "commitSync": return this.commit({ after: "sync" }, cx);
      case "commitAmend": return this.commit({ amend: true }, cx);
      case "commitStagedAmend": return this.commit({ scope: "staged", amend: true }, cx);
      case "commitAllAmend": return this.commit({ scope: "all", amend: true }, cx);
      case "commitSigned": return this.commit({ signoff: true }, cx);
      case "commitStagedSigned": return this.commit({ scope: "staged", signoff: true }, cx);
      case "commitAllSigned": return this.commit({ scope: "all", signoff: true }, cx);
      case "commitNoVerify": return this.commit({ noVerify: true }, cx);
      case "commitEmpty": return this.commit({ empty: true }, cx);
      case "undoCommit": return this.undoCommit(cx);
      // Changes
      case "stageAll": return this.run([["add", "-A"]], cx);
      case "stageAllTracked": return this.run([["add", "-u"]], cx);
      case "stageAllUntracked": {
        const fresh = this.changes.filter((f) => f.fresh).map((f) => f.path);
        return fresh.length ? this.run([["add", "--", ...fresh]], cx) : this.say("There are no untracked files.", cx);
      }
      case "unstageAll": return this.unstageAll(cx);
      case "discardAll": return this.askDiscard(this.changes, cx);
      case "discardAllTracked": return this.askDiscard(this.changes.filter((f) => !f.fresh), cx);
      case "discardAllUntracked": return this.askDiscard(this.changes.filter((f) => f.fresh), cx);
      // Pull, Push, Fetch
      case "sync": return this.sync(false, cx);
      case "syncRebase": return this.sync(true, cx);
      case "pull": return this.run([["pull"]], cx);
      case "pullRebase": return this.run([["pull", "--rebase"]], cx);
      case "pullFrom": return this.withRemote(op, value, data, "Pull from which remote?", (remote) => {
        if (value) return this.run([["pull", remote, value]], cx);
        this.later(cx, async () => this.choose(op, `Pull a branch from ${remote}`, await this.refChoices([`refs/remotes/${remote}`]).then((cs) =>
          cs.map((c) => ({ ...c, value: c.value.slice(remote.length + 1), label: c.value }))), { data: { ...data, remote }, empty: `No branches fetched from ${remote} yet: Fetch first` }));
      });
      case "push": return this.run([["push"]], cx);
      case "pushForce":
        if (!confirmed) return again("Force push?", `This overwrites “${this.upstream ?? branch}” on the remote with your branch (--force-with-lease: refused if someone pushed since your last fetch).`, "Force Push");
        return this.run([["push", "--force-with-lease"]], cx);
      case "pushTo": case "pushToForce": return this.withRemote(op, value, data, "Push to which remote?", (remote) => {
        if (!branch) return this.say("Check out a branch first.", cx);
        const force = op === "pushToForce";
        if (force && !confirmed) return this.confirm(op, `Force push to ${remote}?`, `“${branch}” on ${remote} is overwritten with your branch (--force-with-lease).`, { ok: "Force Push", danger: true, data: { ...data, remote, confirmed: true } });
        this.run([["push", ...(this.upstream ? [] : ["-u"]), ...(force ? ["--force-with-lease"] : []), remote, branch]], cx);
      });
      case "pushTags": return this.withRemote(op, value, data, "Push tags to which remote?", (remote) => this.run([["push", remote, "--tags"]], cx));
      case "pushFollowTags": return this.run([["push", "--follow-tags"]], cx);
      case "fetch": return this.run([["fetch"]], cx);
      case "fetchPrune": return this.run([["fetch", "--prune"]], cx);
      case "fetchAll": return this.run([["fetch", "--all"]], cx);
      case "autoFetch":
        this.autoFetch = !this.autoFetch; localStorage.setItem("autoFetch", this.autoFetch ? "1" : "0");
        return this.say(this.autoFetch ? "Auto Fetch is on: every 3 minutes while Herdr is in front." : null, cx);
      case "publish": return this.publish(value, cx);
      case "pickRemote": return this.act(data.next, data.nextValue ?? null, { ...data, remote: value }, cx);
      // Branch
      case "checkout": return this.openBranches(cx);
      case "merge":
        if (!value) return this.later(cx, async () => this.choose(op, `Merge into “${branch ?? "HEAD"}”`, await this.refChoices(["refs/heads", "refs/remotes"], { skip: [branch] }), { placeholder: "Branch to merge" }));
        return this.run([["merge", value]], cx);
      case "rebase":
        if (!value) return this.later(cx, async () => this.choose(op, `Rebase “${branch ?? "HEAD"}” onto`, await this.refChoices(["refs/heads", "refs/remotes"], { skip: [branch] }), { placeholder: "Branch to rebase onto" }));
        return this.run([["rebase", value]], cx);
      case "createBranch":
        if (!value) return this.prompt(op, data.from ? `New branch from ${data.from}` : "New branch", { placeholder: "Branch name", validate: "branch", ok: "Create Branch", data, detail: "It is created and checked out." });
        return this.run([["switch", "-c", value, ...(data.from ? [data.from] : [])]], cx);
      case "createBranchFrom":
        if (!value) return this.later(cx, async () => this.choose(op, "Create a branch from", await this.refChoices(["refs/heads", "refs/remotes", "refs/tags"]), { placeholder: "Branch or tag to start from" }));
        return this.act("createBranch", null, { from: value }, cx);
      case "renameBranch":
        if (!branch) return this.say("Check out a branch first.", cx);
        if (!value) return this.prompt(op, `Rename “${branch}”`, { value: branch, validate: "branch", ok: "Rename" });
        return value === branch ? null : this.run([["branch", "-m", value]], cx);
      case "deleteBranch":
        if (!value) return this.later(cx, async () => this.choose(op, "Delete a branch", await this.refChoices(["refs/heads"], { skip: [branch] }), { empty: "No other local branch" }));
        return this.deleteBranch(value, cx);
      case "deleteBranchForce": return this.run([["branch", "-D", value]], cx);
      case "deleteRemoteBranch": {
        if (!value) return this.later(cx, async () => this.choose(op, "Delete a remote branch", await this.refChoices(["refs/remotes"]), { empty: "No remote branches (Fetch first?)" }));
        const remote = this.remotes.find((r) => value.startsWith(r + "/")), name = remote ? value.slice(remote.length + 1) : null;
        if (!remote) return this.say(`Cannot tell the remote of “${value}”.`, cx);
        if (!confirmed) return again(`Delete “${value}”?`, `The branch “${name}” is deleted on ${remote} for everyone.`, "Delete Remote Branch");
        return this.run([["push", remote, "--delete", name]], cx);
      }
      // Remote
      case "addRemote":
        if (!data.name && !value) return this.prompt(op, "Add a remote", { placeholder: "Remote name", value: this.remotes.length ? "" : "origin", validate: "remote", ok: "Next" });
        if (!data.name) return this.prompt(op, `URL for “${value}”`, { placeholder: "https://github.com/you/repo.git or git@github.com:you/repo.git", validate: "any", ok: "Add Remote", data: { name: value } });
        return this.run([["remote", "add", data.name, value]], cx);
      case "removeRemote":
        if (!value) return this.choose(op, "Remove a remote", this.remoteChoices(), { empty: "This repository has no remote" });
        if (!confirmed) return again(`Remove the remote “${value}”?`, "Its remote-tracking branches are removed here. Nothing changes on the server.", "Remove Remote");
        return this.run([["remote", "remove", value]], cx);
      // Stash
      case "stash": case "stashUntracked": case "stashStaged": {
        if (op === "stashStaged" ? !this.staged.length : !this.staged.length && !this.changes.length) return this.say(op === "stashStaged" ? "There are no staged changes to stash." : "There are no changes to stash.", cx);
        if (value === null && !data.asked) return this.prompt(op, { stash: "Stash", stashUntracked: "Stash (include untracked)", stashStaged: "Stash staged changes" }[op],
          { placeholder: "Message (optional)", validate: "optional", ok: "Stash", data: { asked: true } });
        const flag = { stash: [], stashUntracked: ["--include-untracked"], stashStaged: ["--staged"] }[op];
        if (this.open && !this.open.commit) { this.open = null; this.setLines([]); }
        return this.run([["stash", "push", ...flag, ...(value ? ["-m", value] : [])]], cx);
      }
      case "stashApplyLatest": return this.run([["stash", "apply"]], cx);
      case "stashPopLatest": return this.run([["stash", "pop"]], cx);
      case "stashApply": case "stashPop": case "stashDrop": case "stashView": {
        if (!value) return this.later(cx, async () => this.choose(op, { stashApply: "Apply a stash", stashPop: "Pop a stash", stashDrop: "Drop a stash", stashView: "View a stash" }[op],
          await this.stashChoices(), { empty: "There are no stashes" }));
        if (op === "stashView") return this.show({ stash: value, path: value, hash: "stash" }, cx);
        if (op === "stashDrop" && !confirmed) return again(`Drop ${value}?`, "Its changes are gone for good.", "Drop Stash");
        if (this.open?.stash === value && op !== "stashApply") { this.open = null; this.setLines([]); }
        return this.run([["stash", { stashApply: "apply", stashPop: "pop", stashDrop: "drop" }[op], value]], cx);
      }
      case "stashDropAll":
        if (!this.stashes) return this.say("There are no stashes.", cx);
        if (!confirmed) return again(`Drop all ${this.stashes} stashes?`, "Their changes are gone for good.", "Drop All");
        if (this.open?.stash) { this.open = null; this.setLines([]); }
        return this.run([["stash", "clear"]], cx);
      // Tags
      case "createTag":
        if (!data.name && !value) return this.prompt(op, data.at ? `New tag on ${data.at.slice(0, 7)}` : "New tag on HEAD", { placeholder: "Tag name, e.g. v1.2.0", validate: "tag", ok: "Next", data });
        if (!data.name) return this.prompt(op, `Message for “${value}”`, { placeholder: "Message (optional: empty makes a lightweight tag)", validate: "optional", ok: "Create Tag", data: { ...data, name: value } });
        return this.run([["tag", ...(value ? ["-a", data.name, "-m", value] : [data.name]), ...(data.at ? [data.at] : [])]], cx);
      case "deleteTag":
        if (!value) return this.later(cx, async () => this.choose(op, "Delete a tag", await this.refChoices(["refs/tags"]), { empty: "There are no tags" }));
        return this.run([["tag", "-d", value]], cx);
      case "deleteRemoteTag": return this.withRemote(op, value, data, "Delete a tag on which remote?", (remote) => {
        if (!value) return this.later(cx, async () => this.choose(op, `Delete a tag on ${remote}`, await this.refChoices(["refs/tags"]), { data: { ...data, remote }, empty: "There are no tags" }));
        if (!confirmed) return this.confirm(op, `Delete the tag “${value}” on ${remote}?`, "It is deleted on the server for everyone. The tag here stays.", { ok: "Delete Remote Tag", danger: true, value, data: { ...data, remote, confirmed: true } });
        this.run([["push", remote, "--delete", `refs/tags/${value}`]], cx);
      });
      // A merge, rebase, cherry-pick or revert in progress
      case "continue": return this.continueOp(cx);
      case "abort": return this.op && this.run([[this.op, "--abort"]], cx);
      case "skip": return this.op === "rebase" && this.run([["rebase", "--skip"]], cx);
      // Graph: a commit and the branches on it
      case "checkoutCommit": return this.run([["switch", "--detach", value]], cx);
      case "branchAt": return this.act("createBranch", null, { from: value }, cx);
      case "tagAt": return this.act("createTag", null, { at: value }, cx);
      case "cherryPick": return this.run([["cherry-pick", value]], cx);
      case "revertCommit": return this.run([["revert", "--no-edit", value]], cx);
      case "resetSoft": return this.run([["reset", "--soft", value]], cx);
      case "resetMixed": return this.run([["reset", "--mixed", value]], cx);
      case "resetHard":
        if (!confirmed) return again(`Reset hard to ${value.slice(0, 7)}?`, "Every uncommitted change and every commit after it on this branch is thrown away.", "Reset Hard");
        return this.run([["reset", "--hard", value]], cx);
      case "copyHash": return this.copy(value, cx);
      case "copyMessage": return this.later(cx, async () => this.copy((await this.read(["log", "-1", "--format=%B", value])).stdout.trim(), cx));
      case "checkoutRef": return this.switchTo({ kind: data.remote ? "remote" : "local", name: value }, cx);
      case "mergeRef": return this.run([["merge", value]], cx);
      case "rebaseRef": return this.run([["rebase", value]], cx);
      case "deleteRef": return this.deleteBranch(value, cx);
      // Files
      case "openChanges": return this.pick(value, Boolean(data.staged), cx);
      case "openFile": return this.openInEditor(value);
      case "stageFile": return this.stage(value, cx);
      case "unstageFile": return this.unstage(value, cx);
      case "discardFile": return this.askDiscard(this.changes.filter((f) => f.path === value), cx);
      case "acceptOurs": case "acceptTheirs":
        return this.run([["checkout", op === "acceptOurs" ? "--ours" : "--theirs", "--", value], ["add", "--", value]], cx);
      case "markResolved": return this.run([["add", "--", value]], cx);
      case "ignore": return this.run([{ sh: IGNORE, args: [`/${value}`], label: `add /${value} to .gitignore` }], cx);
      case "reveal": return exec("open", ["-R", `${this.root}/${value}`]).catch(() => null);
      case "copyPath": return this.copy(`${this.root}/${value}`, cx);
      case "copyRel": return this.copy(value, cx);
      // Blocks of a diff
      case "stageHunk": case "unstageHunk": case "revertHunk": return this.applyHunk(op, Number(value), confirmed, cx);
      case "refresh": return this.refresh(cx, true);
    }
  }

  // Commit what is staged; with nothing staged, everything (as VS Code's smart commit). Amend keeps the last
  // message when the box is empty; a merge keeps its prepared message.
  commit({ scope = "auto", amend = false, signoff = false, noVerify = false, empty = false, after = null } = {}, cx) {
    const message = this.message.trim();
    if (!this.root || this.busy || this.loading || this.context?.key !== key()) return;
    if (this.merges.length) return this.say("Resolve the merge conflicts first: stage each file once it is fixed.", cx);
    const merging = this.op === "merge";
    if (!amend && !merging && !message) return this.say("Type a commit message first.", cx);
    let stage = null;
    if (scope === "all") stage = this.changes.length ? ["add", "-A"] : null;
    else if (scope === "staged") { if (!this.staged.length && !amend && !empty) return this.say("There are no staged changes to commit.", cx); }
    else if (!amend && !this.staged.length && this.changes.length) stage = ["add", "-A"];
    if (!amend && !empty && !merging && !stage && !this.staged.length) return this.say("Nothing to commit.", cx);
    if (after === "sync" && !this.upstream && !this.publishable) return this.say("This branch has no upstream to sync with.", cx);
    const args = ["commit", ...(amend ? ["--amend"] : []), ...(signoff ? ["--signoff"] : []), ...(noVerify ? ["--no-verify"] : []),
      ...(empty ? ["--allow-empty"] : []), ...(message ? ["-m", message] : ["--no-edit"])];
    const then = after === "push" ? [["push"]]
      : after === "sync" ? (this.upstream ? [["pull"], ["push"]] : [["push", "-u", this.publishRemote(), this.onBranch]]) : [];
    this.run([stage, args, ...then].filter(Boolean), cx, () => { this.message = ""; this.input.set_value(""); });
  }

  // Undo Last Commit: its changes stay staged and its message goes back in the box.
  undoCommit(cx) {
    const head = this.commits[0];
    if (!this.hasHead || !head) return this.say("There is no commit to undo.", cx);
    let message = "";
    this.run([async () => { message = (await this.read(["log", "-1", "--format=%B", "HEAD"])).stdout.trim(); return head.parents.length ? ["reset", "--soft", "HEAD~1"] : ["update-ref", "-d", "HEAD"]; }],
      cx, () => { this.message = message; this.input.set_value(message); });
  }

  // The main button: continue an operation, commit, publish or sync, in that order.
  primary(cx) {
    if (this.op && !this.staged.length && !this.changes.length) return this.continueOp(cx);
    if (this.op && this.op !== "merge") return this.continueOp(cx);
    if (this.staged.length || this.changes.length || this.op === "merge") return this.commit({}, cx);
    if (this.publishable) return this.publish(null, cx);
    if (this.upstream && (this.ahead || this.behind)) return this.sync(false, cx);
    return this.commit({}, cx);
  }

  sync(rebase, cx) {
    if (this.publishable) return this.publish(null, cx);
    if (!this.upstream) return this.say("This branch has no upstream to sync with.", cx);
    this.run([["pull", ...(rebase ? ["--rebase"] : [])], ["push"]], cx);
  }

  // Publish Branch: push a branch that has no upstream yet and track it (origin, else the only or first remote).
  publish(remote, cx) {
    if (!this.root || this.busy || this.loading || !this.publishable || this.context?.key !== key()) return;
    const target = remote ?? this.publishRemote();
    if (!target) return this.say("No remote to publish to. Add one first: … › Remote › Add Remote…", cx);
    this.run([["push", "-u", target, this.onBranch]], cx);
  }

  continueOp(cx) {
    if (!this.op) return;
    if (this.merges.length) return this.say("Resolve the conflicts first: stage each file once it is fixed.", cx);
    const m = this.message.trim();
    const args = this.op === "merge" ? ["commit", ...(m ? ["-m", m] : ["--no-edit"])] : [this.op, "--continue"];
    this.run([args], cx, () => { this.message = ""; this.input.set_value(""); });
  }

  // git branch -d refuses an unmerged branch: then ask before -D.
  deleteBranch(name, cx) {
    if (!this.root || this.busy) return;
    const context = this.context;
    this.busy = true; this.note = null;
    cx.spawn(async (cx) => {
      const r = await this.git(["branch", "-d", name]).catch((e) => ({ code: 1, stderr: String(e) }));
      this.busy = false;
      if (r.code !== 0 && this.current(context)) {
        if (/not fully merged/i.test(r.stderr)) this.confirm("deleteBranchForce", `“${name}” is not fully merged`, "Its commits that are on no other branch are lost. Delete it anyway?", { ok: "Delete Anyway", danger: true, value: name });
        else this.note = r.stderr.trim().split("\n").pop();
      }
      this.refresh(cx, true); cx.notify();
    });
  }

  initRepo(cx) {
    const cwd = this.cwd ?? location().cwd, on = this.on ?? location().on;
    if (!cwd) return;
    cx.spawn(async (cx) => {
      const r = await exec("git", ["init"], { cwd, on }).catch((e) => ({ code: 1, stderr: String(e) }));
      this.log("git init", r);
      if (r.code !== 0) this.error = (r.stderr || "git init failed").trim();
      this.refresh(cx, true); cx.notify();
    });
  }

  clone(url, cx) {
    if (!url) return this.prompt("clone", "Clone a repository", { placeholder: "https://github.com/owner/repo.git", validate: "any", ok: "Choose Folder…" });
    if (location().on) return this.say("Clone works on this computer only.", cx);
    cx.spawn(async (cx) => {
      const parent = await pickFolder({ prompt: "Clone into" }).catch(() => null);
      if (!parent) return;
      const name = url.replace(/\/+$/, "").split(/[/:]/).pop().replace(/\.git$/, "") || "repo";
      this.cloning = true; cx.notify();
      const r = await exec("env", ["GIT_TERMINAL_PROMPT=0", "git", "clone", "--", url, `${parent}/${name}`], { cwd: parent, timeout: 600000 }).catch((e) => ({ code: 1, stderr: String(e) }));
      this.log(`git clone ${url}`, r);
      this.cloning = false;
      if (r.code !== 0) this.error = `Clone failed: ${(r.stderr || "").trim().split("\n").pop()}`;
      else run("terminal.open", { folder: `${parent}/${name}`, place: "down" });
      cx.notify();
    });
  }

  showOutput() {
    const text = OUTPUT.slice(-100).map((o) => {
      const time = o.at.toTimeString().slice(0, 8);
      return `${o.code === 0 ? ">" : "!"} ${o.label}   [${time}${o.code === 0 ? "" : `, exit ${o.code}`}]${o.text ? `\n${o.text}` : ""}`;
    }).join("\n\n");
    this.overlay({ mode: "output", text }, { kind: "dialog", width: 760, height: 520 });
  }

  // Stage, unstage or revert one block (hunk) of the open diff with git apply.
  applyHunk(op, at, confirmed, cx) {
    const o = this.open, patch = o?.patch;
    if (!patch || o.commit || o.stash) return;
    let end = patch.body.length;
    for (let j = at + 1; j < patch.body.length; j++) if (patch.body[j].startsWith("@@")) { end = j; break; }
    if (!patch.body[at]?.startsWith("@@")) return;
    if (op === "revertHunk" && !confirmed) return this.confirm(op, "Revert this block?", `Its changes in ${o.path.split("/").pop()} go back to the staged or committed version. This can't be undone.`, { ok: "Revert Block", danger: true, value: String(at), data: { confirmed: true } });
    const text = [...patch.head, ...patch.body.slice(at, end)].join("\n");
    const flags = op === "stageHunk" ? ["--cached"] : op === "unstageHunk" ? ["--cached", "-R"] : ["-R"];
    this.run([{ sh: APPLY, args: [text, ...flags], label: `git apply ${flags.join(" ")} (one block of ${o.path})` }], cx);
  }

  stage(path, cx) { this.run([["add", "-A", "--", path]], cx); }
  unstage(path, cx) { this.run([this.hasHead ? ["restore", "--staged", "--", path] : ["rm", "--cached", "-q", "--", path]], cx); }
  stageAll(cx) { this.run([["add", "-A"]], cx); }
  unstageAll(cx) { this.run([this.hasHead ? ["reset", "-q"] : ["rm", "-r", "--cached", "-q", "."]], cx); }

  // Discard asks first (this.ask): tracked files go back to their staged or committed version (git restore,
  // so staged changes stay); new files go to the macOS Trash here, or are removed with git clean on another
  // machine. Files in a merge conflict are left alone.
  askDiscard(files, cx) {
    const list = files.filter((f) => f.code !== "!");
    if (!list.length) return;
    this.ask = { files: list };
    cx.notify();
  }

  discard(files, cx) {
    this.ask = null;
    if (!this.root || this.busy) return;
    const root = this.root, on = this.on;
    const tracked = files.filter((f) => !f.fresh).map((f) => f.path);
    const fresh = files.filter((f) => f.fresh).map((f) => f.path);
    const trash = !on && window()?.platform === "macos";
    this.busy = true; this.note = null;
    cx.spawn(async (cx) => {
      try {
        for (let i = 0; i < tracked.length; i += 200) {
          const r = await this.git(["restore", "--", ...tracked.slice(i, i + 200)], { root, on });
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop());
        }
        for (let i = 0; i < fresh.length; i += 200) {
          const batch = fresh.slice(i, i + 200);
          const r = trash
            ? await exec("sh", ["-c", 'for p; do n=$(basename "$p"); d="$HOME/.Trash/$n"; [ -e "$d" ] && d="$HOME/.Trash/$n $(date +%H.%M.%S)"; mv -- "$p" "$d" || exit 1; done', "discard", ...batch], { cwd: root, timeout: 30000 })
            : await this.git(["clean", "-f", "-q", "--", ...batch], { root, on });
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || "could not remove new files");
        }
        if (this.open && files.some((f) => f.path === this.open.path) && !this.open.staged) { this.open = null; this.setLines([]); }
      } catch (e) { this.note = `Discard failed: ${e.message ?? e}`; }
      finally { this.busy = false; this.refresh(cx, true); cx.notify(); }
    });
    cx.notify();
  }

  confirmBar(t) {
    const files = this.ask.files, one = files.length === 1;
    const fresh = files.filter((f) => f.fresh).length;
    const what = one ? `“${files[0].path.split("/").pop()}”` : `${files.length} files`;
    const where = !this.on && window()?.platform === "macos" ? "moved to the Trash" : "deleted";
    const detail = fresh === files.length
      ? `${one ? "This new file is" : "These new files are"} ${where}.`
      : fresh ? `This can't be undone. ${fresh} new ${fresh === 1 ? "file is" : "files are"} ${where}.` : "This can't be undone.";
    return v_flex().flex_none().mx(8).mb(6).p(8).gap(6).rounded(6).bg("#2d1418").border_1().border_color("#ff617066")
      .child(div().text_size(12).font_semibold().text_color(t.foreground).child(`Discard changes in ${what}?`))
      .child(div().text_size(11).text_color(t.muted).child(detail))
      .child(h_flex().gap(6).justify_end()
        .child(div().id("discard-cancel").h(24).px(10).flex().items_center().rounded(5).cursor_pointer().bg(t.raised)
          .text_size(12).text_color(t.foreground).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { this.ask = null; cx.notify(); }).child("Cancel"))
        .child(div().id("discard-ok").h(24).px(10).flex().items_center().rounded(5).cursor_pointer().bg("#ff6170")
          .text_size(12).font_semibold().text_color("#2d1418").hover((s) => s.opacity(0.88))
          .on_click((_e, cx) => this.discard(this.ask.files, cx)).child(one ? "Discard File" : "Discard All")));
  }

  // ---- menus ----

  moreMenu() {
    const has = Boolean(this.remotes.length), changes = this.changes.length, staged = this.staged.length;
    const it = (op, label, extra = {}) => ({ op, label, ...extra });
    return [
      it("pull", "Pull", { disabled: !this.upstream }), it("push", "Push", { disabled: !this.onBranch || !has }), it("fetch", "Fetch", { disabled: !has }),
      it("checkout", "Checkout to…"),
      "-",
      { label: "Commit", sub: this.commitItems() },
      { label: "Changes", sub: [
        it("stageAll", "Stage All Changes", { disabled: !changes }), it("stageAllTracked", "Stage All Tracked Changes", { disabled: !changes }),
        it("stageAllUntracked", "Stage All Untracked Changes", { disabled: !this.changes.some((f) => f.fresh) }),
        it("unstageAll", "Unstage All Changes", { disabled: !staged }), "-",
        it("discardAll", "Discard All Changes", { danger: true, disabled: !changes }),
        it("discardAllTracked", "Discard All Tracked Changes", { danger: true, disabled: !this.changes.some((f) => !f.fresh) }),
        it("discardAllUntracked", "Discard All Untracked Changes", { danger: true, disabled: !this.changes.some((f) => f.fresh) }),
      ] },
      { label: "Pull, Push", sub: [
        it("sync", "Sync", { disabled: !this.upstream, hint: this.upstream ? `${this.behind}↓ ${this.ahead}↑` : null }), it("syncRebase", "Sync (Rebase)", { disabled: !this.upstream }), "-",
        it("pull", "Pull", { disabled: !this.upstream }), it("pullRebase", "Pull (Rebase)", { disabled: !this.upstream }), it("pullFrom", "Pull from…", { disabled: !has }), "-",
        it("push", "Push", { disabled: !this.onBranch || !has }), it("pushTo", "Push to…", { disabled: !this.onBranch || !has }),
        it("pushForce", "Push (Force)", { danger: true, disabled: !this.upstream }), it("pushToForce", "Push to… (Force)", { danger: true, disabled: !this.onBranch || !has }),
        it("pushFollowTags", "Push (Follow Tags)", { disabled: !this.onBranch || !has }), "-",
        it("fetch", "Fetch", { disabled: !has }), it("fetchPrune", "Fetch (Prune)", { disabled: !has }), it("fetchAll", "Fetch From All Remotes", { disabled: !has }),
        it("autoFetch", "Auto Fetch", { checked: this.autoFetch }),
      ] },
      { label: "Branch", sub: [
        it("merge", "Merge…"), it("rebase", "Rebase Branch…", { disabled: !this.hasHead }), "-",
        it("createBranch", "Create Branch…"), it("createBranchFrom", "Create Branch From…"), it("renameBranch", "Rename Branch…", { disabled: !this.onBranch }), "-",
        it("deleteBranch", "Delete Branch…", { danger: true }), it("deleteRemoteBranch", "Delete Remote Branch…", { danger: true, disabled: !has }), "-",
        it("publish", "Publish Branch…", { disabled: !this.publishable }),
      ] },
      { label: "Remote", sub: [it("addRemote", "Add Remote…"), it("removeRemote", "Remove Remote…", { danger: true, disabled: !has })] },
      { label: "Stash", sub: [
        it("stash", "Stash…", { disabled: !changes && !staged }), it("stashUntracked", "Stash (Include Untracked)…", { disabled: !changes && !staged }),
        it("stashStaged", "Stash Staged…", { disabled: !staged }), "-",
        it("stashApplyLatest", "Apply Latest Stash", { disabled: !this.stashes }), it("stashApply", "Apply Stash…", { disabled: !this.stashes }),
        it("stashPopLatest", "Pop Latest Stash", { disabled: !this.stashes }), it("stashPop", "Pop Stash…", { disabled: !this.stashes }), "-",
        it("stashView", "View Stash…", { disabled: !this.stashes, hint: this.stashes ? String(this.stashes) : null }),
        it("stashDrop", "Drop Stash…", { danger: true, disabled: !this.stashes }), it("stashDropAll", "Drop All Stashes…", { danger: true, disabled: !this.stashes }),
      ] },
      { label: "Tags", sub: [
        it("createTag", "Create Tag…", { disabled: !this.hasHead }), it("deleteTag", "Delete Tag…", { danger: true }),
        it("deleteRemoteTag", "Delete Remote Tag…", { danger: true, disabled: !has }), "-", it("pushTags", "Push Tags", { disabled: !has }),
      ] },
      "-",
      it("showOutput", "Show Git Output"), it("refresh", "Refresh"),
    ];
  }

  commitItems() {
    const it = (op, label, extra = {}) => ({ op, label, ...extra });
    const items = [
      it("commit", "Commit"), it("commitStaged", "Commit Staged", { disabled: !this.staged.length }), it("commitAll", "Commit All"), "-",
      it("commitPush", "Commit & Push"), it("commitSync", "Commit & Sync"), "-",
      it("commitAmend", "Commit (Amend)", { disabled: !this.hasHead }), it("commitStagedAmend", "Commit Staged (Amend)", { disabled: !this.hasHead }),
      it("commitAllAmend", "Commit All (Amend)", { disabled: !this.hasHead }), "-",
      it("commitSigned", "Commit (Signed Off)"), it("commitNoVerify", "Commit (No Verify)"), it("commitEmpty", "Commit Empty"), "-",
      it("undoCommit", "Undo Last Commit", { disabled: !this.hasHead }),
    ];
    if (this.op) items.push(it("abort", `Abort ${OP_NAME[this.op]}`, { danger: true }));
    if (this.publishable) {
      items.push("-");
      for (const r of this.remotes.length > 1 ? this.remotes : [this.publishRemote()]) items.push(it("publish", this.remotes.length > 1 ? `Publish Branch to ${r}` : "Publish Branch", { value: r }));
    }
    return items;
  }

  fileMenu(f, kind) {
    const mac = !this.on && window()?.platform === "macos";
    const it = (op, label, extra = {}) => ({ op, label, value: f.path, ...extra });
    const items = [it("openChanges", "Open Changes", { data: { staged: kind === "staged" } })];
    if (f.code !== "D") items.push(it("openFile", "Open File"));
    items.push("-");
    if (kind === "changes") items.push(it("stageFile", "Stage Changes"), it("discardFile", "Discard Changes", { danger: true }));
    if (kind === "staged") items.push(it("unstageFile", "Unstage Changes"));
    if (kind === "merge") items.push(it("acceptOurs", "Accept Current (HEAD)"), it("acceptTheirs", "Accept Incoming"), it("markResolved", "Mark as Resolved (Stage)"));
    items.push("-");
    if (f.fresh) items.push(it("ignore", "Add to .gitignore"));
    if (mac) items.push(it("reveal", "Reveal in Finder"), it("copyPath", "Copy Path"), it("copyRel", "Copy Relative Path"));
    return items.filter((x, i, all) => x !== "-" || (i > 0 && all[i - 1] !== "-" && i < all.length - 1));
  }

  commitMenu(c) {
    const it = (op, label, extra = {}) => ({ op, label, value: c.full, ...extra });
    const items = [
      it("checkoutCommit", "Checkout (Detached)"), it("branchAt", "Create Branch…"), it("tagAt", "Create Tag…"), "-",
      it("cherryPick", "Cherry Pick"), it("revertCommit", "Revert Commit"), "-",
      { label: "Reset Current Branch Here", sub: [
        it("resetSoft", "Soft: keep changes staged"), it("resetMixed", "Mixed: keep changes unstaged"), it("resetHard", "Hard: discard everything", { danger: true }),
      ] }, "-",
      it("copyHash", "Copy Commit Hash"), it("copyMessage", "Copy Commit Message"),
    ];
    for (const ref of c.refs) {
      const name = ref.startsWith("HEAD -> ") ? ref.slice(8) : ref;
      if (name === "HEAD" || name.startsWith("tag: ") || name === this.onBranch) continue;
      const remote = this.remotes.some((r) => name.startsWith(r + "/"));
      items.push({ header: name.toUpperCase() },
        { op: "checkoutRef", label: `Checkout ${name}`, value: name, data: { remote } },
        { op: "mergeRef", label: `Merge into ${this.onBranch ?? "HEAD"}`, value: name },
        { op: "rebaseRef", label: `Rebase ${this.onBranch ?? "HEAD"} onto it`, value: name });
      if (!remote) items.push({ op: "deleteRef", label: `Delete Branch ${name}`, value: name, danger: true });
    }
    return items;
  }

  // ---- branches (VS Code's "Checkout to…") ----

  openBranches(cx) {
    if (!this.root) return;
    this.branchMenu = !this.branchMenu;
    if (!this.branchMenu) { cx.notify(); return; }
    this.branchInput.set_value("");
    this.branchInput.focus();
    this.branches = null;
    const root = this.root, on = this.on, context = this.context;
    cx.spawn(async (cx) => {
      const r = await exec("git", [...READ, "for-each-ref", "--sort=-committerdate",
        "--format=%(refname)%1f%(refname:short)%1f%(committerdate:relative)%1f%(subject)", "refs/heads", "refs/remotes"], { cwd: root, on }).catch(() => null);
      if (!this.current(context)) return;
      const local = [], remote = [];
      for (const line of (r?.stdout ?? "").split("\n").filter(Boolean)) {
        const [ref, name, when, subject] = line.split("\x1f");
        if (ref.startsWith("refs/heads/")) local.push({ kind: "local", name, when, subject });
        else if (!ref.endsWith("/HEAD")) remote.push({ kind: "remote", name, when, subject });
      }
      // A remote branch that already has a local branch of the same name is reached through the local one.
      const names = new Set(local.map((b) => b.name));
      this.branches = [...local, ...remote.filter((b) => !names.has(b.name.replace(/^[^/]+\//, "")))];
      cx.notify();
    });
    cx.notify();
  }

  branchChoices() {
    const q = this.branchInput.value().trim();
    const all = this.branches ?? [];
    const found = q ? all.filter((b) => b.name.toLowerCase().includes(q.toLowerCase())) : all;
    const exists = all.some((b) => b.name === q || b.name.replace(/^[^/]+\//, "") === q);
    const valid = q && /^[A-Za-z0-9._\/-]+$/.test(q) && !q.includes("..") && !q.startsWith("-") && !q.endsWith("/") && !q.endsWith(".lock");
    return [...(valid && !exists ? [{ kind: "new", name: q }] : []), ...found];
  }

  // git switch never overwrites uncommitted changes: when it would, it refuses, and the panel shows why.
  switchTo(b, cx) {
    this.branchMenu = false;
    if (b.kind === "local" && b.name === this.branch) { cx.notify(); return; }
    const args = b.kind === "new" ? ["switch", "-c", b.name]
      : b.kind === "remote" ? ["switch", "--track", b.name]
      : ["switch", b.name];
    if (this.open) { this.open = null; this.setLines([]); }
    this.run([args], cx);
  }

  branchPicker(t) {
    const choices = this.branchChoices();
    const section = (label) => div().px(10).pt(6).pb(2).font_family(MONO).font_bold().text_size(10).text_color(t.dim).child(label);
    const row = (b) => h_flex().id(`br-${b.kind}-${b.name}`).h(26).px(10).gap(8).flex_none().items_center().cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.switchTo(b, cx))
      .tooltip(b.kind === "new" ? `git switch -c ${b.name}` : `${b.name}${b.subject ? ` · ${b.subject}` : ""}`)
      .child(svg(`${ICON}/${b.kind === "new" ? "plus" : "branch"}.svg`).size(12).flex_none()
        .text_color(b.kind === "remote" ? "#4fd8ff" : LIME))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground)
        .when(b.kind === "local" && b.name === this.branch, (e) => e.font_bold())
        .child(b.kind === "new" ? `Create new branch “${b.name}”` : b.name))
      .when(Boolean(b.when), (e) => e.child(div().flex_none().text_size(10.5).text_color(t.dim).child(b.when)))
      .when(b.kind === "local" && b.name === this.branch, (e) => e.child(svg(`${ICON}/check.svg`).size(12).flex_none().text_color(LIME)));
    const fresh = choices.filter((b) => b.kind === "new"), local = choices.filter((b) => b.kind === "local"), remote = choices.filter((b) => b.kind === "remote");
    return v_flex().id("branch-picker").absolute().top(36).left(8).right(8).max_h(380).rounded(8).border_1().border_color(t.input)
      .bg(t.popover).shadow_md().overflow_hidden()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_key_down((e, cx) => { if (e.key === "escape") { this.branchMenu = false; cx.stop_propagation(); cx.notify(); } })
      .child(div().m(6).h(28).px(8).flex().items_center().rounded(6).border_1().border_color(LIME).bg(t.background)
        .child(Input.new(this.branchInput).flex_1().h_full().bg("#00000000").text_size(12).text_color(t.foreground)))
      .child(v_flex().id("branch-list").flex_1().min_h(0).overflow_y_scroll().pb(6)
        .children(fresh.map(row))
        .when(local.length > 0, (e) => e.child(section("BRANCHES")).children(local.map(row)))
        .when(remote.length > 0, (e) => e.child(section("REMOTE BRANCHES")).children(remote.map(row)))
        .when(this.branches === null, (e) => e.child(div().px(10).py(6).text_size(12).text_color(t.dim).child("Loading branches…")))
        .when(this.branches !== null && !choices.length, (e) => e.child(div().px(10).py(6).text_size(12).text_color(t.dim).child("No matching branch"))));
  }

  gutter(size) { return Math.ceil(this.gutterChars * charWidth(size)) + 2; }

  hunkButton(id, text, tip, action, t, danger = false) {
    return div().id(id).h(16).px(6).flex_none().flex().items_center().rounded(4).cursor_pointer().bg(t.background)
      .text_size(10.5).font_semibold().text_color(danger ? "#ff8a8a" : LIME).hover((s) => s.bg(t.hover)).tooltip(tip)
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(text);
  }

  diffRow({ kind, number, text }, i, t, size) {
    const height = rowHeight(size);
    if (kind === "@") {
      const o = this.open, blocks = Boolean(o?.patch && !o.commit && !o.stash);
      return h_flex().w_full().px(12).h(height).flex_none().gap(6).items_center().bg(t.raised)
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(text))
        .when(blocks && !o.staged, (e) => e
          .child(this.hunkButton(`hunk-revert-${i}`, "↺ Revert", "Revert Block: put these lines back", (cx) => this.act("revertHunk", String(i), {}, cx), t, true))
          .child(this.hunkButton(`hunk-stage-${i}`, "+ Stage", "Stage Block: stage only these lines", (cx) => this.act("stageHunk", String(i), {}, cx), t)))
        .when(blocks && o.staged, (e) => e
          .child(this.hunkButton(`hunk-unstage-${i}`, "− Unstage", "Unstage Block", (cx) => this.act("unstageHunk", String(i), {}, cx), t)));
    }
    return h_flex().w_full().h(height).flex_none().gap(10).when(kind === "+", (e) => e.bg("#7ee78718")).when(kind === "-", (e) => e.bg("#ff617018"))
      .child(div().w(this.gutter(size)).flex_none().text_right().text_color(t.dim).child(number === undefined ? "" : String(number)))
      .child(div().flex_1().min_w(0).truncate().text_color(kind === "+" ? "#7ee787" : kind === "-" ? "#ff8a8a" : kind === "" ? t.muted : t.foreground).child(text));
  }

  // ---- drawing ----

  icon(id, name, tip, action, t, size = 14) {
    return div().id(id).size(22).flex_none().flex().items_center().justify_center().rounded(4).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .child(svg(`${ICON}/${name}.svg`).size(size));
  }

  section(id, label, count, t, actions) {
    const folded = this.folded[id];
    const hovered = this.hover === `section-${id}`;
    return h_flex().id(`section-${id}`).h(24).flex_none().pl(4).pr(6).gap(4).items_center().cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_hover((on, cx) => { this.hover = on ? `section-${id}` : this.hover === `section-${id}` ? null : this.hover; cx.notify(); })
      .on_click((_e, cx) => { this.folded[id] = !folded; cx.notify(); })
      .child(svg(`${ICON}/chevron-${folded ? "right" : "down"}.svg`).size(12).flex_none().text_color(t.muted))
      .child(div().flex_1().min_w(0).truncate().font_family(MONO).font_bold().text_size(10.5).text_color(t.muted).child(label))
      .when(hovered, (el) => el.children(actions ?? []))
      .when(count !== null, (el) => el.child(div().h(16).min_w(18).px(5).flex_none().rounded(8).bg(t.raised).flex().items_center().justify_center()
        .text_size(10).font_semibold().text_color(t.foreground).child(String(count))));
  }

  fileRow(f, kind, t) {
    const staged = kind === "staged";
    const parts = f.path.split("/"), name = parts.pop(), dir = parts.join("/");
    const id = `${kind[0]}:${f.path}`, selected = this.open?.path === f.path && Boolean(this.open.staged) === staged && !this.open.commit && !this.open.stash;
    const color = STATUS_COLOR[f.code] ?? t.muted, gone = f.code === "D";
    return h_flex().id(`file-${id}`).h(22).flex_none().pl(22).pr(6).gap(6).items_center().cursor_pointer()
      .when(selected, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
      .on_hover((on, cx) => { this.hover = on ? id : this.hover === id ? null : this.hover; cx.notify(); })
      .on_click((_e, cx) => this.pick(f.path, staged, cx))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu(this.fileMenu(f, kind)); })
      .tooltip(`${f.path} · ${STATUS_TIP[f.code] ?? f.code}${staged ? " (staged)" : ""} · right-click for more`)
      .child(svg(`${ICON}/file.svg`).size(13).flex_none().text_color(EXT_COLOR[extOf(name)] ?? t.muted))
      .child(h_flex().flex_1().min_w(0).gap(6).items_center()
        .child(div().flex_shrink_0().max_w(170).truncate().text_size(12.5).text_color(gone ? t.muted : t.foreground).when(gone, (e) => e.line_through()).child(name))
        .when(Boolean(dir), (e) => e.child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(dir))))
      .when(this.hover === id && kind === "changes", (e) => e.child(
        this.icon(`discard-${id}`, "discard", "Discard Changes", (cx) => this.askDiscard([f], cx), t, 12)))
      .when(this.hover === id, (e) => e.child(staged
        ? this.icon(`unstage-${id}`, "minus", "Unstage Changes", (cx) => this.unstage(f.path, cx), t, 12)
        : this.icon(`stage-${id}`, "plus", kind === "merge" ? "Mark as Resolved (Stage)" : "Stage Changes", (cx) => this.stage(f.path, cx), t, 12)))
      .child(div().w(12).flex_none().text_center().font_family(MONO).font_bold().text_size(11).text_color(color).child(f.code));
  }

  pill(ref, t) {
    const head = ref.startsWith("HEAD -> "), name = head ? ref.slice(8) : ref;
    const tag = name.startsWith("tag: "), remote = !tag && name.includes("/") && name !== "HEAD";
    const label = tag ? name.slice(5) : name;
    const c = tag ? "#ffb938" : remote ? "#4fd8ff" : LIME;
    return h_flex().flex_none().h(16).px(6).gap(3).items_center().rounded(8)
      .when(remote, (e) => e.border_1().border_color(c + "88")).when(!remote, (e) => e.bg(c + "26"))
      .text_size(10).font_semibold().text_color(c)
      .child(svg(`${ICON}/${tag ? "tag" : "branch"}.svg`).size(10))
      .child(div().max_w(110).truncate().child(label));
  }

  commitRow(c, i, n, t) {
    const head = c.refs.some((r) => r === "HEAD" || r.startsWith("HEAD -> "));
    const refs = c.refs.filter((r) => r !== "HEAD").slice(0, 3);
    const open = this.expanded === c.full;
    return h_flex().id(`commit-${c.hash}`).h(22).flex_none().pr(6).gap(6).items_center().cursor_pointer().hover((s) => s.bg(t.hover))
      .when(open, (e) => e.bg(t.selected))
      .on_click((_e, cx) => this.toggleCommit(c, cx))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu(this.commitMenu(c)); })
      .tooltip(`${c.hash} · ${c.author} · ${c.when ?? ""}\n${c.subject}\nClick for its files · right-click for more`)
      .child(div().relative().w(22).h_full().flex_none()
        .child(div().absolute().left(10).w(2).top(i === 0 ? 11 : 0).bottom(i === n - 1 ? 11 : 0).bg("#4a4a4a"))
        .child(div().absolute().left(6).top(7).size(10).rounded(5)
          .when(head, (e) => e.bg("#0c0c0c").border_2().border_color(LIME))
          .when(!head, (e) => e.bg(LIME))))
      .child(div().flex_shrink(1).min_w(0).truncate().text_size(12).when(head, (e) => e.font_bold()).text_color(t.foreground).child(c.subject))
      .children(refs.map((r) => this.pill(r, t)))
      .child(div().flex_none().min_w(0).truncate().max_w(90).text_size(11).text_color(t.dim).child(c.author));
  }

  // Under an expanded commit: its message, who and when, and the files it changed (click one for its diff).
  commitDetail(c, last, t) {
    const d = this.details?.get(c.full);
    const lane = (h) => div().relative().w(22).flex_none().h(h).when(!last, (e) => e.child(div().absolute().left(10).w(2).top(0).bottom(0).bg("#4a4a4a")));
    const rows = [];
    const msg = d?.message ?? c.subject;
    const extra = msg.split("\n").slice(1).join("\n").trim();
    rows.push(h_flex().flex_none().items_start().bg("#111111")
      .child(lane(extra ? 56 : 38).self_stretch())
      .child(v_flex().flex_1().min_w(0).py(4).pr(8).gap(2)
        .child(div().text_size(11).text_color(t.dim).font_family(MONO).child(`${c.author} · ${c.when ?? ""} · ${c.hash}`))
        .when(Boolean(extra), (e) => e.children(extra.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 2)
          .map((l) => div().truncate().text_size(11.5).text_color(t.muted).child(l))))
        .child(div().text_size(11).text_color(t.dim).child(d ? (d.error ?? `${d.files.length} ${d.files.length === 1 ? "file" : "files"} changed`) : "Loading files…"))));
    for (const f of d?.files ?? []) {
      const parts = f.path.split("/"), name = parts.pop(), dir = parts.join("/");
      const sel = this.open?.commit === c.full && this.open.path === f.path;
      const gone = f.code === "D";
      rows.push(h_flex().id(`cf-${c.hash}-${f.path}`).h(22).flex_none().pr(6).gap(6).items_center().cursor_pointer().bg("#111111")
        .when(sel, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.pickCommitFile(c, f, cx))
        .tooltip(`${f.path} · ${STATUS_TIP[f.code] ?? f.code} in ${c.hash}`)
        .child(lane(22))
        .child(div().w(6).flex_none())
        .child(svg(`${ICON}/file.svg`).size(13).flex_none().text_color(EXT_COLOR[extOf(name)] ?? t.muted))
        .child(h_flex().flex_1().min_w(0).gap(6).items_center()
          .child(div().flex_shrink_0().max_w(170).truncate().text_size(12).text_color(gone ? t.muted : t.foreground).when(gone, (e) => e.line_through()).child(name))
          .when(Boolean(dir), (e) => e.child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(dir))))
        .child(div().w(12).flex_none().text_center().font_family(MONO).font_bold().text_size(11).text_color(STATUS_COLOR[f.code] ?? t.muted).child(f.code)));
    }
    return rows;
  }

  // The main button's face: what Enter or a click does now.
  primaryFace() {
    const nothing = !this.staged.length && !this.changes.length;
    if (this.busy) return { label: "Working…", icon: "refresh", tip: "Git is running" };
    if (this.op && (nothing || this.op !== "merge")) return { label: `Continue ${OP_NAME[this.op]}`, icon: "check", tip: `git ${this.op === "merge" ? "commit" : `${this.op} --continue`}` };
    if (!nothing || this.op === "merge") return { label: this.staged.length || !this.changes.length ? "Commit" : "Commit All", icon: "check", tip: this.branch ? `Commit on "${this.branch}"` : "Commit" };
    if (this.publishable) return { label: "Publish Branch", icon: "publish", tip: this.publishRemote() ? `Publish "${this.onBranch}" to ${this.publishRemote()}` : "Publish Branch (no remote yet)" };
    if (this.upstream && (this.ahead || this.behind)) return { label: `Sync Changes ${this.behind ? `${this.behind}↓ ` : ""}${this.ahead ? `${this.ahead}↑` : ""}`.trim(), icon: "sync",
      tip: `Pull ${this.behind} and push ${this.ahead} commit${this.ahead === 1 ? "" : "s"} with ${this.upstream}` };
    return { label: "Commit", icon: "check", tip: "Nothing to commit" };
  }

  commitBox(t) {
    const ready = Boolean(this.root && !this.busy && !this.loading);
    const face = this.primaryFace();
    return v_flex().flex_none().px(8).pt(2).pb(6).gap(6)
      .child(div().id("commit-message").h(30).px(8).flex().items_center().rounded(6).border_1()
        .border_color(this.typing ? LIME : t.input).bg(t.background).cursor_text()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Input.new(this.input).flex_1().h_full().bg("#00000000").text_size(12).text_color(t.foreground)))
      .child(h_flex().h(28).rounded(6).overflow_hidden().bg(ready ? LIME : t.raised)
        .child(h_flex().id("commit").flex_1().min_w(0).h_full().gap(6).items_center().justify_center()
          .text_size(12.5).font_semibold().text_color(ready ? "#0d1a04" : t.dim)
          .when(ready, (e) => e.cursor_pointer().hover((s) => s.bg("#b0e64a")))
          .tooltip(face.tip)
          .on_click((_e, cx) => { if (ready) this.primary(cx); })
          .child(svg(`${ICON}/${face.icon}.svg`).size(13)).child(div().truncate().child(face.label)))
        .child(div().w(1).h(18).bg(ready ? "#0d1a0455" : t.border))
        .child(h_flex().id("commit-more").w(28).h_full().items_center().justify_center()
          .text_color(ready ? "#0d1a04" : t.dim)
          .when(ready, (e) => e.cursor_pointer().hover((s) => s.bg("#b0e64a")))
          .tooltip("More commit actions")
          .on_click((_e, cx) => { if (ready) this.menu(this.commitItems()); })
          .child(svg(`${ICON}/chevron-down.svg`).size(12))));
  }

  // A merge, rebase, cherry-pick or revert that stopped: what's left, and Abort / Skip / Continue.
  opBar(t) {
    const left = this.merges.length;
    const btn = (id, text, action, kind) => div().id(id).h(22).px(9).flex().items_center().rounded(5).cursor_pointer()
      .text_size(11.5).font_semibold()
      .when(kind === "primary", (e) => e.bg(LIME).text_color("#0d1a04")).when(kind !== "primary", (e) => e.bg(t.raised).text_color(kind === "danger" ? "#ff8a8a" : t.foreground))
      .hover((s) => s.opacity(0.88)).on_click((_e, cx) => action(cx)).child(text);
    return h_flex().flex_none().mx(8).mb(6).px(8).py(6).gap(6).items_center().rounded(6).bg("#2a2210").border_1().border_color("#ffb93866")
      .child(v_flex().flex_1().min_w(0)
        .child(div().text_size(11.5).font_semibold().text_color("#ffb938").child(`${OP_NAME[this.op]} in progress`))
        .child(div().text_size(10.5).text_color(t.muted).truncate().child(left ? `${left} conflict${left === 1 ? "" : "s"} left: fix, then stage` : "No conflicts left")))
      .child(btn("op-abort", "Abort", (cx) => this.act("abort", null, {}, cx), "danger"))
      .when(this.op === "rebase", (e) => e.child(btn("op-skip", "Skip", (cx) => this.act("skip", null, {}, cx))))
      .child(btn("op-continue", "Continue", (cx) => this.continueOp(cx), "primary"));
  }

  diffView(t) {
    const size = settings().font_size;
    const o = this.open;
    const file = !o.commit && !o.stash;
    return v_flex().flex_1().min_h(0)
      .child(h_flex().h(26).flex_none().px(6).gap(6).items_center().border_b(1).border_color(t.border)
        .child(this.icon("diff-back", "chevron-left", "Back to the graph", (cx) => { this.open = null; this.setLines([]); cx.notify(); }, t, 12))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(o.path))
        .when(Boolean(o.commit), (e) => e.child(div().flex_none().max_w(150).truncate().font_family(MONO).text_size(10.5).text_color(LIME)
          .tooltip(o.subject ?? "").child(o.hash)))
        .when(Boolean(o.stash), (e) => e
          .child(this.hunkButton("stash-apply", "Apply", "Apply this stash and keep it", (cx) => this.act("stashApply", o.stash, {}, cx), t))
          .child(this.hunkButton("stash-pop", "Pop", "Apply this stash and drop it", (cx) => this.act("stashPop", o.stash, {}, cx), t))
          .child(this.hunkButton("stash-drop", "Drop", "Drop this stash", (cx) => this.act("stashDrop", o.stash, {}, cx), t, true)))
        .when(file && this.changes.concat(this.staged).some((f) => f.path === o.path && f.code !== "D"), (e) => e
          .child(this.icon("diff-open", "file", "Open File", () => this.openInEditor(o.path), t, 12)))
        .when(file, (e) => e.child(div().flex_none().text_size(10.5).text_color(t.dim).child(o.staged ? "staged" : "working tree"))))
      .child(div().flex_1().min_h(0).relative().font_family(settings().font_family ?? MONO).text_size(size)
        .child(div().id("changes-diff-x").size_full().overflow_x_scrollbar()
          .child(div().w_full().min_w(Math.max(300, this.longest * charWidth(size) + this.gutter(size) + 20)).h_full()
            .child(v_virtual_list("changes-diff", this.rows.length, rowHeight(size), (i) => String(i),
              (range) => this.rows.slice(range.start, range.end).map((row, k) => this.diffRow(row, range.start + k, t, size))).size_full())))
        .child(Scrollbar.vertical("changes-diff").viewport_from_layout().absolute().inset_0()));
  }

  graphView(t) {
    const n = this.commits.length;
    const behind = this.upstream && this.behind ? ` · ${this.behind} incoming` : "";
    return v_flex().flex_1().min_h(0)
      .child(this.section("graph", `GRAPH${behind}`, null, t, [
        this.icon("graph-fetch", "refresh", "Fetch", (cx) => this.act("fetch", null, {}, cx), t, 12)]))
      .when(!this.folded.graph, (el) => el.child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("graph-list").absolute().inset_0().overflow_y_scroll().pb(6)
          .children(this.commits.flatMap((c, i) => [this.commitRow(c, i, n, t), ...(this.expanded === c.full ? this.commitDetail(c, i === n - 1, t) : [])]))
          .when(!n, (e) => e.child(div().px(10).py(6).text_size(11.5).text_color(t.dim).child(this.root ? "No commits yet" : ""))))
        .child(Scrollbar.vertical("graph-list").absolute().inset_0())));
  }

  // Not a git repository: Initialize Repository or Clone, as VS Code offers.
  emptyView(t) {
    const btn = (id, text, action) => div().id(id).h(28).flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_size(12.5).font_semibold().bg(LIME).text_color("#0d1a04").hover((s) => s.bg("#b0e64a")).on_click((_e, cx) => action(cx)).child(text);
    const notRepo = this.error === "Not a git repository";
    return v_flex().p(12).gap(10)
      .child(div().text_size(12).text_color(t.dim).child(this.cloning ? "Cloning…" : this.error || (this.loading ? "Loading…" : "No folder")))
      .when(notRepo && !this.cloning, (e) => e
        .child(div().text_size(11.5).text_color(t.muted).child("This folder isn't a Git repository yet."))
        .child(btn("sc-init", "Initialize Repository", (cx) => this.act("init", null, {}, cx)))
        .child(btn("sc-clone", "Clone Repository…", (cx) => this.act("clone", null, {}, cx))));
  }

  render(cx) {
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    const t = theme();
    const bare = props()?.bare === true;
    const lists = [
      ...(this.merges.length ? [
        this.section("merges", "MERGE CHANGES", this.merges.length, t, []),
        ...(this.folded.merges ? [] : this.merges.map((f) => this.fileRow(f, "merge", t))),
      ] : []),
      this.section("staged", "STAGED CHANGES", this.staged.length, t,
        [this.icon("unstage-all", "minus", "Unstage All Changes", (cx) => this.unstageAll(cx), t, 12)]),
      ...(this.folded.staged ? [] : this.staged.map((f) => this.fileRow(f, "staged", t))),
      this.section("changes", "CHANGES", this.changes.length, t,
        [this.icon("discard-all", "discard", "Discard All Changes", (cx) => this.askDiscard(this.changes, cx), t, 12),
         this.icon("stage-all", "plus", "Stage All Changes", (cx) => this.stageAll(cx), t, 12)]),
      ...(this.folded.changes ? [] : this.changes.map((f) => this.fileRow(f, "changes", t))),
    ];
    const rowsShown = lists.length;
    const z = Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;
    const room = this.size ? this.size.height / z - 190 : 600; // what the panel leaves for the lists and the graph
    const auto = Math.min(Math.max(rowsShown * 22 + 6, 60), 360);
    const listH = Math.max(60, Math.min(this.listH ?? auto, Math.max(60, room - 40)));
    if (this.listH !== null && this.drag) this.listH = listH;
    const syncTip = this.upstream ? `Sync with ${this.upstream}: pull ${this.behind}, push ${this.ahead}` : "";
    return v_flex().id("changes").relative().size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, (el) => el.bg(t.background).rounded(8).border_1().border_color(t.border))
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.typing) { this.typing = false; this.handle.focus(); cx.stop_propagation(); cx.notify(); }
      })
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      .on_window_mouse_move((e, cx) => {
        if (!this.drag) return;
        if (e.pressed_button !== "left") { this.drag = null; cx.notify(); return; }
        const z = Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;
        this.listH = Math.round(this.drag.h0 + (e.position.y - this.drag.y0) / z);
        cx.notify();
      })
      .on_window_mouse_up("left", (_e, cx) => {
        if (!this.drag) return;
        this.drag = null;
        localStorage.setItem("listH", String(this.listH));
        cx.notify();
      })
      // Title: SOURCE CONTROL, the branch, Sync or Publish, Commit, Refresh and "…"
      .child(h_flex().h(bare ? 32 : 38).flex_none().pl(12).pr(6).gap(4).items_center().border_b(1).border_color(t.border)
        .child(div().flex_none().font_family(MONO).font_semibold().text_size(bare ? 11.5 : 12).child("SOURCE CONTROL"))
        .when(Boolean(this.root), (e) => e.child(h_flex().id("branch-pick").min_w(0).h(24).px(6).gap(4).items_center().rounded(5).cursor_pointer()
          .text_size(11).text_color(this.branchMenu ? t.foreground : t.muted).when(this.branchMenu, (e) => e.bg(t.hover))
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Checkout to… (switch branch or create a new one)")
          .on_click((_e, cx) => this.openBranches(cx))
          .child(svg(`${ICON}/branch.svg`).size(11).flex_none()).child(div().min_w(0).truncate().child(this.branch ?? "no branch"))
          .child(svg(`${ICON}/chevron-down.svg`).size(10).flex_none())))
        .child(div().flex_1())
        .when(Boolean(this.root && this.upstream), (e) => e.child(h_flex().id("sync-top").h(22).px(5).gap(3).flex_none().items_center().rounded(4).cursor_pointer()
          .text_size(10.5).font_family(MONO).text_color(this.ahead || this.behind ? t.foreground : t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(syncTip)
          .on_click((_e, cx) => { cx.stop_propagation(); this.sync(false, cx); })
          .child(svg(`${ICON}/sync.svg`).size(12))
          .when(Boolean(this.behind || this.ahead), (e) => e.child(`${this.behind}↓ ${this.ahead}↑`))))
        .when(Boolean(this.root && this.publishable), (e) => e.child(this.icon("publish-top", "publish",
          this.publishRemote() ? `Publish Branch to ${this.publishRemote()}` : "Publish Branch", (cx) => this.publish(null, cx), t)))
        .when(Boolean(this.root), (e) => e
          .child(this.icon("commit-top", "check", "Commit", (cx) => this.commit({}, cx), t))
          .child(this.icon("refresh", "refresh", "Refresh", (cx) => this.refresh(cx, true), t))
          .child(this.icon("more-top", "more", "More Actions… (Pull, Push, Branch, Remote, Stash, Tags)", () => this.menu(this.moreMenu()), t))))
      .when(!this.root, (el) => el.child(this.emptyView(t)))
      .when(Boolean(this.root), (el) => el
        .child(this.commitBox(t))
        .when(Boolean(this.note), (e) => e.child(div().px(10).pb(6).text_size(11).text_color(/^Auto Fetch is on/.test(this.note) ? t.muted : "#ff6170").child(this.note)))
        .when(Boolean(this.op), (e) => e.child(this.opBar(t)))
        .when(Boolean(this.ask), (e) => e.child(this.confirmBar(t)))
        // The lists share the upper part; they scroll once they outgrow it.
        .child(div().flex_none().h(listH).relative()
          .child(v_flex().id("sc-lists").absolute().inset_0().overflow_y_scroll().pb(4).children(lists))
          .child(Scrollbar.vertical("sc-lists").absolute().inset_0()))
        // The bar between the lists and GRAPH: drag it down for a smaller graph, up for a bigger one;
        // double-click goes back to the automatic height.
        .child(div().id("sc-split").h(7).flex_none().relative().cursor_row_resize()
          .on_mouse_down("left", (e, cx) => {
            cx.stop_propagation();
            if (e.click_count === 2) { this.listH = null; localStorage.removeItem("listH"); cx.notify(); return; }
            this.drag = { y0: e.position.y, h0: listH };
            cx.notify();
          })
          .tooltip("Drag to resize the graph · double-click to reset")
          .child(div().absolute().left(0).right(0).top(3).h(1).bg(this.drag ? LIME : t.border))
          .hover((s) => s.bg("#a2db3614")))
        .when(this.limited, (e) => e.child(div().px(12).py(3).text_size(10.5).text_color(t.dim).child("Showing the first 1,000 changed files")))
        .child(this.open ? this.diffView(t) : this.graphView(t)))
      .when(this.branchMenu && Boolean(this.root), (el) => el.child(this.branchPicker(t)));
  }
}
