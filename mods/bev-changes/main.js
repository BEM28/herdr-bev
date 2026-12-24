// BEV Source Control: VS Code's Source Control panel in Twicklr colours. A commit box (Commit, Commit & Push,
// Amend, Publish Branch), Staged Changes and Changes with stage / unstage / discard (confirmed first), a commit Graph with branch
// pills, and a file's diff.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, v_virtual_list } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window, props } from "herdr";

const ICON = "mods/bev-changes";
const MONO = "Menlo";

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
    this.staged = []; this.changes = []; this.commits = []; this.branch = null;
    this.rows = []; this.longest = 0; this.gutterChars = 4; this.message = ""; this.handle = cx.focus_handle();
    this.folded = { staged: false, changes: false, graph: false };
    this.hover = null; this.menuOpen = false;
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
    this.input.on("submit", (_e, cx) => this.commit("commit", cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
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
      this.context = { key: next, on, dirtyAt: 0 }; this.root = null; this.staged = []; this.changes = []; this.commits = []; this.branch = null;
      this.open = null; this.setLines([]); this.message = ""; this.input.set_value(""); this.error = null; this.note = null; this.limited = false;
      this.loading = false; this.menuOpen = false; this.ask = null; this.branchMenu = false; this.branches = null;
      this.expanded = null; this.details = new Map(); this.upstream = null; this.remotes = []; this.publishable = false;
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
        if (top.code !== 0) { this.root = null; this.staged = []; this.changes = []; this.commits = []; this.open = null; this.setLines([]); this.error = "Not a git repository"; return; }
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
        const staged = [], changes = [];
        for (const entry of shown) {
          const x = entry[0], y = entry[1], path = entry.slice(3), xy = x + y;
          if (xy === "??") { changes.push({ path, code: "U", fresh: true }); continue; }
          if (xy.includes("U") || xy === "AA" || xy === "DD") { changes.push({ path, code: "!" }); continue; }
          if (STAGED[x]) staged.push({ path, code: STAGED[x] });
          if (WORKTREE[y]) changes.push({ path, code: WORKTREE[y] });
        }
        const hasHead = (await git(["rev-parse", "--verify", "-q", "HEAD"])).code === 0;
        const br = await git(["branch", "--show-current"]);
        let branch = br.code === 0 ? br.stdout.trim() : "";
        if (!branch && hasHead) branch = (await git(["rev-parse", "--short", "HEAD"])).stdout.trim() + " (detached)";
        // A branch without an upstream can be published (VS Code's "Publish Branch").
        let upstream = null, remotes = [];
        if (hasHead && br.code === 0 && br.stdout.trim()) {
          const up = await git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
          upstream = up.code === 0 ? up.stdout.trim() || null : null;
          const rm = await git(["remote"]);
          remotes = rm.code === 0 ? rm.stdout.split("\n").map((s) => s.trim()).filter(Boolean) : [];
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
        this.root = root; this.on = on; this.hasHead = hasHead; this.branch = branch || null;
        this.upstream = upstream; this.remotes = remotes;
        this.publishable = Boolean(hasHead && br.code === 0 && br.stdout.trim() && !upstream);
        this.staged = staged; this.changes = changes; this.commits = commits; this.limited = entries.length > 1000; this.error = null;
        const list = (o) => (o.staged ? staged : changes);
        if (this.open && !this.open.commit && !list(this.open).some((f) => f.path === this.open.path)) { this.open = null; this.setLines([]); }
        if (this.open?.commit) return; // already loaded; a commit doesn't change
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
    if (open.commit) {
      // A file in a commit: against its first parent, or the whole file for the first commit.
      const args = open.parent
        ? ["diff", "--no-ext-diff", "--no-textconv", "--no-color", open.parent, open.commit, "--", open.path]
        : ["show", "--no-ext-diff", "--no-textconv", "--no-color", "--format=", open.commit, "--", open.path];
      const r = await exec("git", [...READ, ...args], { cwd: root, on });
      if (r.code !== 0) throw new Error(r.stderr);
      const all = r.stdout.replace(/\n$/, "").split("\n"), first = all.findIndex((l) => l.startsWith("@@"));
      const lines = first < 0 ? [/Binary files/.test(r.stdout) ? "Binary file changed" : "No text diff available"] : all.slice(first);
      if (this.current(context) && this.open === open) this.setLines(lines.slice(0, 1500).map(line => line.length > 4000 ? line.slice(0, 4000) + "… (line truncated)" : line));
      return;
    }
    const file = (open.staged ? this.staged : this.changes).find((f) => f.path === open.path);
    if (!file) return;
    let lines;
    if (file.fresh) {
      const text = await readTextFile(`${root}/${file.path}`, { on }).catch(() => null);
      if (text === null) lines = ["Cannot preview this file (binary, too large, or unreadable)"];
      else if (text.includes("\0")) lines = ["Binary file · no text diff"];
      else {
        const body = text.slice(0, 400000).replace(/\n$/, "").split("\n").slice(0, 1500);
        lines = [`@@ -0,0 +1,${body.length} @@`, ...body.map(l => `+${l}`)];
      }
    } else {
      const r = await exec("git", [...READ, "diff", ...(open.staged ? ["--cached"] : []), "--no-ext-diff", "--no-textconv", "--no-color", "--", file.path], { cwd: root, on });
      if (r.code !== 0) throw new Error(r.stderr);
      const all = r.stdout.replace(/\n$/, "").split("\n"), first = all.findIndex((l) => l.startsWith("@@"));
      lines = first < 0 ? [/Binary files/.test(r.stdout) ? "Binary file changed" : "No text diff available"] : all.slice(first);
    }
    if (this.current(context) && this.open === open) this.setLines(lines.slice(0, 1500).map(line => line.length > 4000 ? line.slice(0, 4000) + "… (line truncated)" : line));
  }

  setLines(lines) {
    this.rows = diffRows(lines);
    this.longest = Math.max(0, ...this.rows.map(row => displayColumns(row.text)));
    this.gutterChars = Math.max(4, String(Math.max(0, ...this.rows.map(row => row.number ?? 0))).length);
  }

  pick(path, staged, cx) {
    const same = this.open?.path === path && this.open.staged === staged;
    this.open = same ? null : { path, staged };
    this.setLines([]); this.note = null;
    const context = this.context, open = this.open;
    if (open) cx.spawn(async (cx) => {
      try { await this.load(open, context); }
      catch (e) { if (this.current(context) && this.open === open) this.note = `Cannot preview this diff: ${e}`; }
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
    this.open = { path: f.path, commit: c.full, hash: c.hash, subject: c.subject, parent: d?.parent ?? null, code: f.code };
    this.setLines([]); this.note = null;
    const context = this.context, open = this.open;
    cx.spawn(async (cx) => {
      try { await this.load(open, context); }
      catch (e) { if (this.current(context) && this.open === open) this.note = `Cannot preview this diff: ${e}`; }
      cx.notify();
    });
    cx.notify();
  }

  // Runs git commands one after another in the repo, then refreshes; the first failure stops and shows.
  run(steps, cx, done) {
    if (!this.root || this.busy) return;
    const root = this.root, on = this.on, context = this.context;
    this.busy = true; this.note = null;
    cx.spawn(async (cx) => {
      try {
        for (const step of steps) {
          const args = typeof step === "function" ? step() : step;
          if (!args) continue;
          let r = await exec("git", args, { cwd: root, on, timeout: args[0] === "push" ? 120000 : 30000 });
          if (r.code !== 0 && args[0] === "push" && /no upstream|has no upstream/i.test(r.stderr)) {
            r = await exec("git", ["push", "-u", "origin", "HEAD"], { cwd: root, on, timeout: 120000 });
          }
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").slice(-3).join(" "));
        }
        if (this.current(context)) done?.();
      } catch (e) { if (this.current(context)) this.note = String(e.message ?? e); }
      finally { this.busy = false; this.refresh(cx, true); cx.notify(); }
    });
    cx.notify();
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
          const r = await exec("git", ["restore", "--", ...tracked.slice(i, i + 200)], { cwd: root, on, timeout: 30000 });
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop());
        }
        for (let i = 0; i < fresh.length; i += 200) {
          const batch = fresh.slice(i, i + 200);
          const r = trash
            ? await exec("sh", ["-c", 'for p; do n=$(basename "$p"); d="$HOME/.Trash/$n"; [ -e "$d" ] && d="$HOME/.Trash/$n $(date +%H.%M.%S)"; mv -- "$p" "$d" || exit 1; done', "discard", ...batch], { cwd: root, timeout: 30000 })
            : await exec("git", ["clean", "-f", "-q", "--", ...batch], { cwd: root, on, timeout: 30000 });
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

  // Commit what is staged; with nothing staged, everything (as VS Code's smart commit). Amend keeps the last
  // message when the box is empty.
  commit(mode, cx) {
    const message = this.message.trim();
    this.menuOpen = false;
    if (!this.root || this.busy || this.loading || this.context?.key !== key()) return;
    if (mode !== "amend" && !message) { this.note = "Type a commit message first."; cx.notify(); return; }
    if (mode !== "amend" && !this.staged.length && !this.changes.length) { this.note = "Nothing to commit."; cx.notify(); return; }
    const stageAll = !this.staged.length && this.changes.length > 0;
    const steps = [
      stageAll ? ["add", "-A"] : null,
      mode === "amend" ? ["commit", "--amend", ...(message ? ["-m", message] : ["--no-edit"])] : ["commit", "-m", message],
      mode === "push" ? ["push"] : null,
    ].filter(Boolean);
    this.run(steps, cx, () => { this.message = ""; this.input.set_value(""); });
  }

  // Publish Branch: push a branch that has no upstream yet and track it (origin, else the only or first remote).
  publishRemote() { return this.remotes.includes("origin") ? "origin" : this.remotes[0] ?? null; }

  publish(remote, cx) {
    this.menuOpen = false;
    if (!this.root || this.busy || this.loading || !this.publishable || this.context?.key !== key()) return;
    const target = remote ?? this.publishRemote();
    if (!target) { this.note = "No remote to publish to. Add one first: git remote add origin <url>"; cx.notify(); return; }
    this.run([["push", "-u", target, this.branch]], cx);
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
        .text_color(b.kind === "remote" ? "#4fd8ff" : "#a2db36"))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground)
        .when(b.kind === "local" && b.name === this.branch, (e) => e.font_bold())
        .child(b.kind === "new" ? `Create new branch “${b.name}”` : b.name))
      .when(Boolean(b.when), (e) => e.child(div().flex_none().text_size(10.5).text_color(t.dim).child(b.when)))
      .when(b.kind === "local" && b.name === this.branch, (e) => e.child(svg(`${ICON}/check.svg`).size(12).flex_none().text_color("#a2db36")));
    const fresh = choices.filter((b) => b.kind === "new"), local = choices.filter((b) => b.kind === "local"), remote = choices.filter((b) => b.kind === "remote");
    return v_flex().id("branch-picker").absolute().top(36).left(8).right(8).max_h(380).rounded(8).border_1().border_color(t.input)
      .bg(t.popover).shadow_md().overflow_hidden()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_key_down((e, cx) => { if (e.key === "escape") { this.branchMenu = false; cx.stop_propagation(); cx.notify(); } })
      .child(div().m(6).h(28).px(8).flex().items_center().rounded(6).border_1().border_color("#a2db36").bg(t.background)
        .child(Input.new(this.branchInput).flex_1().h_full().bg("#00000000").text_size(12).text_color(t.foreground)))
      .child(v_flex().id("branch-list").flex_1().min_h(0).overflow_y_scroll().pb(6)
        .children(fresh.map(row))
        .when(local.length > 0, (e) => e.child(section("BRANCHES")).children(local.map(row)))
        .when(remote.length > 0, (e) => e.child(section("REMOTE BRANCHES")).children(remote.map(row)))
        .when(this.branches === null, (e) => e.child(div().px(10).py(6).text_size(12).text_color(t.dim).child("Loading branches…")))
        .when(this.branches !== null && !choices.length, (e) => e.child(div().px(10).py(6).text_size(12).text_color(t.dim).child("No matching branch"))));
  }

  gutter(size) { return Math.ceil(this.gutterChars * charWidth(size)) + 2; }

  diffRow({ kind, number, text }, t, size) {
    const height = rowHeight(size);
    if (kind === "@") return div().w_full().px(12).h(height).flex_none().truncate().bg(t.raised).text_color(t.dim).child(text);
    return h_flex().w_full().h(height).flex_none().gap(10).when(kind === "+", (e) => e.bg("#7ee78718")).when(kind === "-", (e) => e.bg("#ff617018"))
      .child(div().w(this.gutter(size)).flex_none().text_right().text_color(t.dim).child(number === undefined ? "" : String(number)))
      .child(div().flex_1().min_w(0).truncate().text_color(kind === "+" ? "#7ee787" : kind === "-" ? "#ff8a8a" : t.foreground).child(text));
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

  fileRow(f, staged, t) {
    const parts = f.path.split("/"), name = parts.pop(), dir = parts.join("/");
    const id = `${staged ? "s" : "c"}:${f.path}`, selected = this.open?.path === f.path && this.open.staged === staged;
    const color = STATUS_COLOR[f.code] ?? t.muted, gone = f.code === "D";
    return h_flex().id(`file-${id}`).h(22).flex_none().pl(22).pr(6).gap(6).items_center().cursor_pointer()
      .when(selected, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
      .on_hover((on, cx) => { this.hover = on ? id : this.hover === id ? null : this.hover; cx.notify(); })
      .on_click((_e, cx) => this.pick(f.path, staged, cx))
      .tooltip(`${f.path} · ${STATUS_TIP[f.code] ?? f.code}${staged ? " (staged)" : ""}`)
      .child(svg(`${ICON}/file.svg`).size(13).flex_none().text_color(EXT_COLOR[extOf(name)] ?? t.muted))
      .child(h_flex().flex_1().min_w(0).gap(6).items_center()
        .child(div().flex_shrink_0().max_w(170).truncate().text_size(12.5).text_color(gone ? t.muted : t.foreground).when(gone, (e) => e.line_through()).child(name))
        .when(Boolean(dir), (e) => e.child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(dir))))
      .when(this.hover === id && !staged && f.code !== "!", (e) => e.child(
        this.icon(`discard-${id}`, "discard", "Discard Changes", (cx) => this.askDiscard([f], cx), t, 12)))
      .when(this.hover === id, (e) => e.child(staged
        ? this.icon(`unstage-${id}`, "minus", "Unstage Changes", (cx) => this.unstage(f.path, cx), t, 12)
        : this.icon(`stage-${id}`, "plus", "Stage Changes", (cx) => this.stage(f.path, cx), t, 12)))
      .child(div().w(12).flex_none().text_center().font_family(MONO).font_bold().text_size(11).text_color(color).child(f.code === "!" ? "!" : f.code));
  }

  pill(ref, t) {
    const head = ref.startsWith("HEAD -> "), name = head ? ref.slice(8) : ref;
    const tag = name.startsWith("tag: "), remote = !tag && name.includes("/") && name !== "HEAD";
    const label = tag ? name.slice(5) : name;
    const c = tag ? "#ffb938" : remote ? "#4fd8ff" : "#a2db36";
    return h_flex().flex_none().h(16).px(6).gap(3).items_center().rounded(8)
      .when(remote, (e) => e.border_1().border_color(c + "88")).when(!remote, (e) => e.bg(c + "26"))
      .text_size(10).font_semibold().text_color(c)
      .when(!tag, (e) => e.child(svg(`${ICON}/branch.svg`).size(10)))
      .child(div().max_w(110).truncate().child(label));
  }

  commitRow(c, i, n, t) {
    const head = c.refs.some((r) => r === "HEAD" || r.startsWith("HEAD -> "));
    const refs = c.refs.filter((r) => r !== "HEAD").slice(0, 3);
    const open = this.expanded === c.full;
    return h_flex().id(`commit-${c.hash}`).h(22).flex_none().pr(6).gap(6).items_center().cursor_pointer().hover((s) => s.bg(t.hover))
      .when(open, (e) => e.bg(t.selected))
      .on_click((_e, cx) => this.toggleCommit(c, cx))
      .tooltip(`${c.hash} · ${c.author} · ${c.when ?? ""}\n${c.subject}\nClick to see the files it changed`)
      .child(div().relative().w(22).h_full().flex_none()
        .child(div().absolute().left(10).w(2).top(i === 0 ? 11 : 0).bottom(i === n - 1 ? 11 : 0).bg("#4a4a4a"))
        .child(div().absolute().left(6).top(7).size(10).rounded(5)
          .when(head, (e) => e.bg("#0c0c0c").border_2().border_color("#a2db36"))
          .when(!head, (e) => e.bg("#a2db36"))))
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

  commitBox(t) {
    const ready = Boolean(this.root && !this.busy && !this.loading);
    // Nothing to commit on a branch that isn't on a remote yet: the main button publishes it, as in VS Code.
    const publishing = this.publishable && !this.staged.length && !this.changes.length;
    const label = this.busy ? "Working…" : publishing ? "Publish Branch"
      : this.staged.length || !this.changes.length ? "Commit" : "Commit All";
    const remote = this.publishRemote();
    const menu = [["push", "Commit & Push"], ["amend", "Amend Last Commit"]].map(([mode, text]) => [`commit-${mode}`, text, (cx) => this.commit(mode, cx)]);
    if (this.publishable) {
      const targets = this.remotes.length > 1 ? this.remotes : [remote];
      for (const r of targets) menu.push([`publish-${r ?? "none"}`, this.remotes.length > 1 ? `Publish Branch to ${r}` : "Publish Branch", (cx) => this.publish(r, cx)]);
    }
    return v_flex().flex_none().px(8).pt(2).pb(6).gap(6)
      .child(div().id("commit-message").h(30).px(8).flex().items_center().rounded(6).border_1()
        .border_color(this.typing ? "#a2db36" : t.input).bg(t.background).cursor_text()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Input.new(this.input).flex_1().h_full().bg("#00000000").text_size(12).text_color(t.foreground)))
      .child(h_flex().h(28).rounded(6).overflow_hidden().bg(ready ? "#a2db36" : t.raised)
        .child(h_flex().id("commit").flex_1().h_full().gap(6).items_center().justify_center()
          .text_size(12.5).font_semibold().text_color(ready ? "#0d1a04" : t.dim)
          .when(ready, (e) => e.cursor_pointer().hover((s) => s.bg("#b0e64a")))
          .tooltip(publishing ? (remote ? `Publish "${this.branch}" to ${remote}` : "Publish Branch (no remote yet)")
            : this.branch ? `Commit on "${this.branch}"` : "Commit")
          .on_click((_e, cx) => publishing ? this.publish(null, cx) : this.commit("commit", cx))
          .child(svg(`${ICON}/${publishing ? "publish" : "check"}.svg`).size(13)).child(label))
        .child(div().w(1).h(18).bg(ready ? "#0d1a0455" : t.border))
        .child(h_flex().id("commit-more").w(28).h_full().items_center().justify_center()
          .text_color(ready ? "#0d1a04" : t.dim)
          .when(ready, (e) => e.cursor_pointer().hover((s) => s.bg("#b0e64a")))
          .tooltip("More commit actions")
          .on_click((_e, cx) => { if (ready) { this.menuOpen = !this.menuOpen; cx.notify(); } })
          .child(svg(`${ICON}/chevron-down.svg`).size(12))))
      .when(this.menuOpen, (el) => el.child(v_flex().py(4).rounded(6).border_1().border_color(t.border).bg(t.popover)
        .children(menu.map(([id, text, action]) =>
          div().id(id).h(24).px(10).flex().items_center().cursor_pointer().text_size(12).text_color(t.foreground)
            .hover((s) => s.bg(t.hover)).on_click((_e, cx) => action(cx)).child(text)))));
  }

  diffView(t) {
    const size = settings().font_size;
    const o = this.open;
    return v_flex().flex_1().min_h(0)
      .child(h_flex().h(26).flex_none().px(6).gap(6).items_center().border_b(1).border_color(t.border)
        .child(this.icon("diff-back", "chevron-left", "Back to the graph", (cx) => { this.open = null; this.setLines([]); cx.notify(); }, t, 12))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(o.path))
        .when(Boolean(o.commit), (e) => e.child(div().flex_none().max_w(150).truncate().font_family(MONO).text_size(10.5).text_color("#a2db36")
          .tooltip(o.subject ?? "").child(o.hash)))
        .when(!o.commit, (e) => e.child(div().flex_none().text_size(10.5).text_color(t.dim).child(o.staged ? "staged" : "working tree"))))
      .child(div().flex_1().min_h(0).relative().font_family(settings().font_family ?? MONO).text_size(size)
        .child(div().id("changes-diff-x").size_full().overflow_x_scrollbar()
          .child(div().w_full().min_w(Math.max(300, this.longest * charWidth(size) + this.gutter(size) + 20)).h_full()
            .child(v_virtual_list("changes-diff", this.rows.length, rowHeight(size), (i) => String(i),
              (range) => this.rows.slice(range.start, range.end).map((row) => this.diffRow(row, t, size))).size_full())))
        .child(Scrollbar.vertical("changes-diff").viewport_from_layout().absolute().inset_0()));
  }

  graphView(t) {
    const n = this.commits.length;
    return v_flex().flex_1().min_h(0)
      .child(this.section("graph", "GRAPH", null, t, []))
      .when(!this.folded.graph, (el) => el.child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("graph-list").absolute().inset_0().overflow_y_scroll().pb(6)
          .children(this.commits.flatMap((c, i) => [this.commitRow(c, i, n, t), ...(this.expanded === c.full ? this.commitDetail(c, i === n - 1, t) : [])]))
          .when(!n, (e) => e.child(div().px(10).py(6).text_size(11.5).text_color(t.dim).child(this.root ? "No commits yet" : ""))))
        .child(Scrollbar.vertical("graph-list").absolute().inset_0())));
  }

  render(cx) {
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    const t = theme();
    const bare = props()?.bare === true;
    const lists = [
      this.section("staged", "STAGED CHANGES", this.staged.length, t,
        [this.icon("unstage-all", "minus", "Unstage All Changes", (cx) => this.unstageAll(cx), t, 12)]),
      ...(this.folded.staged ? [] : this.staged.map((f) => this.fileRow(f, true, t))),
      this.section("changes", "CHANGES", this.changes.length, t,
        [this.icon("discard-all", "discard", "Discard All Changes", (cx) => this.askDiscard(this.changes, cx), t, 12),
         this.icon("stage-all", "plus", "Stage All Changes", (cx) => this.stageAll(cx), t, 12)]),
      ...(this.folded.changes ? [] : this.changes.map((f) => this.fileRow(f, false, t))),
    ];
    const rowsShown = lists.length;
    const z = Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;
    const room = this.size ? this.size.height / z - 190 : 600; // what the panel leaves for the lists and the graph
    const auto = Math.min(Math.max(rowsShown * 22 + 6, 60), 360);
    const listH = Math.max(60, Math.min(this.listH ?? auto, Math.max(60, room - 40)));
    if (this.listH !== null && this.drag) this.listH = listH;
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
      // Title: SOURCE CONTROL, the branch, Commit and Refresh
      .child(h_flex().h(bare ? 32 : 38).flex_none().pl(12).pr(6).gap(6).items_center().border_b(1).border_color(t.border)
        .child(div().font_family(MONO).font_semibold().text_size(bare ? 11.5 : 12).child("SOURCE CONTROL"))
        .when(Boolean(this.root), (e) => e.child(h_flex().id("branch-pick").min_w(0).h(24).px(6).gap(4).items_center().rounded(5).cursor_pointer()
          .text_size(11).text_color(this.branchMenu ? t.foreground : t.muted).when(this.branchMenu, (e) => e.bg(t.hover))
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Switch branch or create a new one")
          .on_click((_e, cx) => this.openBranches(cx))
          .child(svg(`${ICON}/branch.svg`).size(11).flex_none()).child(div().min_w(0).truncate().child(this.branch ?? "no branch"))
          .child(svg(`${ICON}/chevron-down.svg`).size(10).flex_none())))
        .child(div().flex_1())
        .when(Boolean(this.root && this.publishable), (e) => e.child(this.icon("publish-top", "publish",
          this.publishRemote() ? `Publish Branch to ${this.publishRemote()}` : "Publish Branch", (cx) => this.publish(null, cx), t)))
        .child(this.icon("commit-top", "check", "Commit", (cx) => this.commit("commit", cx), t))
        .child(this.icon("refresh", "refresh", "Refresh", (cx) => this.refresh(cx, true), t)))
      .when(!this.root, (el) => el.child(div().p(12).text_size(12).text_color(t.dim)
        .child(this.error || (this.loading ? "Loading…" : "No folder"))))
      .when(Boolean(this.root), (el) => el
        .child(this.commitBox(t))
        .when(Boolean(this.note), (e) => e.child(div().px(10).pb(6).text_size(11).text_color("#ff6170").child(this.note)))
        .when(Boolean(this.ask), (e) => e.child(this.confirmBar(t)))
        // The two lists share the upper part; they scroll once they outgrow it.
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
          .child(div().absolute().left(0).right(0).top(3).h(1).bg(this.drag ? "#a2db36" : t.border))
          .hover((s) => s.bg("#a2db3614")))
        .when(this.limited, (e) => e.child(div().px(12).py(3).text_size(10.5).text_color(t.dim).child("Showing the first 1,000 changed files")))
        .child(this.open ? this.diffView(t) : this.graphView(t)))
      .when(this.branchMenu && Boolean(this.root), (el) => el.child(this.branchPicker(t)));
  }
}
