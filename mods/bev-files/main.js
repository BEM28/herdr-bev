// A lazy file browser for the focused pane's folder, with bounded read-only previews.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
// Pixel HQ's Files panel, except a click on a file opens it in the Editor (mods/bev-editor).
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window, props, shared, setShared, run, openOverlay } from "herdr";

const notch = (c, [l, r, t, b]) => [
  div().absolute().left(l).right(r).top(t).bottom(b).rounded(6).bg(c),
];
// BEV (Twicklr style): a flat rounded panel with a 1px line; the old pixel frame's 2px shadow slot stays empty.
const box = (frame, fill, _shadow) => [
  div().absolute().left(0).right(2).top(0).bottom(2).rounded(7).border_1().border_color(frame).bg(fill),
];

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
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  // An editor pane has no folder of its own: show the project of the editor in this tab.
  const editor = shared("bev-editor.active");
  if (pane?.mod === "bev-editor" && editor && editor.tab === pane.tab) return { cwd: editor.root, on: editor.machine ?? null, space: space?.id };
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
// AI mode: the focused pane runs a coding agent. FILES then lists what changed instead of the tree.
function aiMode() {
  const f = focused();
  return Boolean(f?.pane && panes().find(p => p.pane === f.pane)?.program?.agent);
}
// Modification times (seconds) of $@, one per line, 0 for a missing file (GNU stat, then BSD stat).
const MTIMES = 'for f; do if [ -e "$f" ]; then stat -c %Y "$f" 2>/dev/null || stat -f %m "$f" 2>/dev/null || echo 0; else echo 0; fi; done';
const ago = (sec) => {
  const d = Math.max(0, Date.now() / 1000 - sec);
  return d < 15 ? "now" : d < 60 ? `${Math.round(d)}s` : d < 3600 ? `${Math.round(d / 60)}m` : d < 86400 ? `${Math.round(d / 3600)}h` : `${Math.round(d / 86400)}d`;
};
// Outside git: files written in the last two hours (heavy build and dependency folders skipped), at most 300.
const RECENT = 'find "$1" -maxdepth 7 \\( -name node_modules -o -name .git -o -name build -o -name .dart_tool -o -name Pods -o -name .next -o -name dist -o -name DerivedData -o -name .build -o -name .gradle -o -name target -o -name .venv -o -name Library \\) -prune -o -type f -mmin -120 -print 2>/dev/null | head -300';
const MARK_COLOR = { A: "#7EE787", M: "#FFB938", D: "#FF6170", U: "#FF6170" };
// Drag & move: put $1 in folder $2 under the same name; stops on a taken name or a folder into itself.
const MOVE = 'src=$1 dest=$2 n=$(basename "$1"); case "$dest/" in "$src/"*) echo "A folder can\'t go inside itself." >&2; exit 4;; esac; [ -e "$dest/${n}" ] && { echo "“${n}” already exists in that folder." >&2; exit 4; }; mv -- "$src" "$dest/${n}"';
const parentOf = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

const under = (root, path) => `${root.endsWith("/") ? root : root + "/"}${path}`;
// The same borrowing as the Editor (mods/bev-editor): Dart reads best as java, Swift as rust.
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js", dart: "java", kt: "java", kts: "java", gradle: "java", swift: "rust",
  toml: "yaml", yml: "yaml", lock: "yaml", jsonc: "json", arb: "json", svelte: "html", vue: "html", astro: "html", xml: "html", plist: "html", scss: "css",
  md: "markdown", sh: "bash", zsh: "bash", env: "bash", py: "python", rs: "rust", rb: "ruby", h: "c", m: "c", mm: "cpp", hpp: "cpp", cc: "cpp" };
const PER_FOLDER = 500, TOTAL = 5000;
// Finds what a right-clicked path can open in: $1 the path, $2 the panel's root. Prints "xcode\t<path>"
// (an .xcworkspace/.xcodeproj, or a Flutter project's ios/Runner workspace) and "android\t<dir>".
const DETECT = `p=$1; root=\${2%/}; X=; A=
case "$p" in *.xcworkspace|*.xcodeproj) X=$p;; esac
d=$p; [ -d "$d" ] || d=$(dirname "$d")
while :; do
  if [ -z "$X" ]; then
    if [ -d "$d/ios/Runner.xcworkspace" ]; then X="$d/ios/Runner.xcworkspace"
    elif [ -d "$d/ios/Runner.xcodeproj" ]; then X="$d/ios/Runner.xcodeproj"
    elif [ "\${d##*/}" = ios ] && [ -d "$d/Runner.xcworkspace" ]; then X="$d/Runner.xcworkspace"; fi
  fi
  if [ -z "$A" ]; then
    for f in build.gradle build.gradle.kts settings.gradle settings.gradle.kts; do
      if [ -f "$d/android/$f" ]; then A="$d/android"; break; fi
      if [ "\${d##*/}" = android ] && [ -f "$d/$f" ]; then A=$d; break; fi
    done
  fi
  if [ -n "$X" ] && [ -n "$A" ]; then break; fi
  if [ "$d" = "$root" ] || [ "$d" = / ] || [ -z "$d" ]; then break; fi
  d=$(dirname "$d")
done
[ -d /Applications/Xcode.app ] || X=
[ -d "/Applications/Android Studio.app" ] || A=
[ -n "$X" ] && printf 'xcode\\t%s\\n' "$X"
[ -n "$A" ] && printf 'android\\t%s\\n' "$A"
exit 0`;
const MENU_ROW = 28, MENU_SEP = 9;

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows" && !settings()?.wsl) return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export default class Files extends View {
  init(_props, cx) {
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    this.drag = null; this.dropTo = null; this.hoverDir = null; this.dragged = false;
    this.mtimes = {}; this.gitTop = null; this.diffAbs = null;
    this.aiView = localStorage.getItem("aiView") ?? "changed";
    // While an agent writes, its files' times move: look again every few seconds in AI mode.
    cx.timer.every(3000, cx => { if (aiMode() && this.aiView === "changed" && !this.loading && this.context) { this.context.catchUp = true; this.refreshIfDue(cx); } });
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
    // "Open in Editor" and new files from the right-click menu (mods/bev-files-menu).
    this.seenAction = shared("bev-files.action")?.id ?? null;
    cx.timer.every(200, cx => {
      const a = shared("bev-files.action");
      if (!a || a.id === this.seenAction) return;
      this.seenAction = a.id;
      if (a.kind === "open" && (a.machine ?? null) === (this.on ?? null) && this.root && a.abs.startsWith(this.root.replace(/\/+$/, "") + "/")) {
        this.openInEditor(a.abs.slice(this.root.replace(/\/+$/, "").length + 1), cx);
      }
    });
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading) return;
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

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? under(root, path) : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        this.saved.set(this.context.key, { folders: this.folders, file: this.file });
        this.context.watch?.pending?.cancel();
      }
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, dirtyAt: 0 }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.marks = {}; this.show(null); this.error = null; this.limited = false;
      this.loading = false;
      if (saved?.file) this.show(saved.file, cx);
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) return;
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        this.watch(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        const marks = {};
        let covered = dirtyAtListing;
        if (top?.code === 0) {
          const root = top.stdout.trim();
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[under(root, entry.slice(3))] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks; this.error = null;
        this.gitTop = top?.code === 0 ? top.stdout.trim() : null;
        this.recent = false;
        if (!this.gitTop && aiMode() && this.aiView === "changed") {
          // Not a repo: list what was written lately instead (scanned at most every 10s).
          if (!this.recentScan || this.recentScan.cwd !== cwd || Date.now() - this.recentScan.at > 10000) {
            const r = await exec("sh", ["-c", RECENT, "recent", cwd], { on, timeout: 6000 }).catch(() => null);
            if (!this.current(context)) return;
            const found = {};
            for (const line of (r?.stdout ?? "").split("\n").filter(Boolean)) found[line] = "M";
            this.recentScan = { cwd, at: Date.now(), marks: found };
          }
          this.marks = { ...this.recentScan.marks }; this.recent = true;
        }
        await this.loadTimes(context, on);
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  // Shows the file in the editor of its project in this space (see mods/bev-editor), else opens a new one.
  openInEditor(path, cx) {
    if (!this.root) return;
    const abs = under(this.root, path), machine = this.on ?? null;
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

  // When each changed file was last written, and a fresh diff for the one on show if it moved.
  async loadTimes(context, on) {
    const files = Object.keys(this.marks).filter(abs => !abs.endsWith("/")).slice(0, 300);
    if (!files.length) { this.mtimes = {}; return; }
    const r = await exec("sh", ["-c", MTIMES, "mtimes", ...files], { on, timeout: 8000 }).catch(() => null);
    if (!r || r.code !== 0 || !this.current(context)) return;
    const lines = r.stdout.split("\n"), next = {};
    files.forEach((abs, i) => { next[abs] = Number(lines[i]) || 0; });
    const moved = this.diffAbs && next[this.diffAbs] !== this.mtimes[this.diffAbs];
    this.mtimes = next;
    if (moved) this.showDiff(this.diffAbs, null, true);
  }

  // A changed file's diff against the last commit (a new file shows whole), in the panel.
  showDiff(abs, cx, again) {
    const on = this.on ?? undefined;
    // Outside git there is nothing to compare with: show the file itself.
    if (!this.gitTop) {
      const root = this.root?.replace(/\/+$/, "");
      if (root && abs.startsWith(root + "/")) { this.show(abs.slice(root.length + 1), cx); this.diffAbs = abs; }
      return;
    }
    const top = this.gitTop;
    if (!again) { this.show(null); this.diffAbs = abs; this.file = abs.startsWith(top + "/") ? abs.slice(top.length + 1) : abs; }
    const want = abs;
    const run = async () => {
      let r = await exec("git", ["diff", "--no-color", "HEAD", "--", abs], { cwd: top, on }).catch(() => null);
      if (r && r.code === 0 && !r.stdout.trim()) r = await exec("git", ["diff", "--no-color", "--no-index", "--", "/dev/null", abs], { cwd: top, on }).catch(() => null);
      if (this.diffAbs !== want) return;
      const text = (r?.stdout ?? "").trim() || (this.marks[abs] === "D" ? "(deleted)" : "(no changes)");
      const body = text.length > 400000 ? text.slice(0, 400000) + "\n… (diff truncated)" : text;
      if (this.code && again) this.code.set_value(body);
      else {
        this.code?.release();
        this.code = EditorState.new({ language: "diff", readonly: true, value: body,
          syntax: { keyword: "#B49CFF", string: "#7EE787", comment: "#7A7A7A", function: "#6FB3FF", type: "#FFB938", number: "#FF8A8A", constant: "#4FD8FF" } });
      }
    };
    if (cx) cx.spawn(async (cx) => { await run(); cx.notify(); });
    else run();
  }

  // The AI view: changed files, most recently written first.
  changedRows(t) {
    const top = this.gitTop ?? (this.recent ? this.root?.replace(/\/+$/, "") : null);
    if (!top) return [div().p(8).text_size(12).text_color(t.dim).child(this.loading ? "Loading…" : "Not a git repository: nothing to track")];
    const list = Object.entries(this.marks).map(([abs, mark]) => ({ abs, mark, at: this.mtimes[abs] ?? 0 }))
      .sort((a, b) => b.at - a.at || a.abs.localeCompare(b.abs));
    if (!list.length) return [v_flex().p(14).gap(4).items_center()
      .child(div().text_size(12.5).text_color(t.muted).child("No changes yet"))
      .child(div().text_size(11.5).text_color(t.dim).child(this.recent ? "Nothing in this folder was written in the last 2 hours." : "Files the AI edits show up here, newest first."))];
    const now = Date.now() / 1000;
    return list.slice(0, 300).map(({ abs, mark, at }) => {
      const rel = abs.startsWith(top + "/") ? abs.slice(top.length + 1) : abs;
      const folder = rel.endsWith("/"), clean = rel.replace(/\/$/, "");
      const name = clean.split("/").pop(), dir = clean.includes("/") ? clean.slice(0, clean.lastIndexOf("/")) : "";
      const live = at > 0 && now - at < 20;
      const color = MARK_COLOR[mark] ?? "#FFB938";
      return h_flex().id(`changed-${abs}`).h(34).flex_none().px(10).gap(8).items_center().cursor_pointer()
        .when(this.diffAbs === abs, el => el.bg(t.selected))
        .hover(s => s.bg(t.hover))
        .on_click((_e, cx) => { if (!folder) this.showDiff(abs, cx); })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); if (this.root && abs.startsWith(this.root.replace(/\/+$/, "") + "/")) this.openMenu(abs.slice(this.root.replace(/\/+$/, "").length + 1).replace(/\/$/, ""), folder, cx); })
        .child(svg(`mods/bev-files/${folder ? "folder" : "file"}.svg`).size(14).flex_none().text_color(color))
        .child(v_flex().flex_1().min_w(0).gap(0)
          .child(div().truncate().text_size(12.5).text_color(mark === "D" ? t.dim : t.foreground).when(mark === "D", el => el.line_through()).child(name))
          .when(Boolean(dir), el => el.child(div().truncate().text_size(10.5).font_family("Menlo").text_color(t.dim).child(dir))))
        .child(live
          ? h_flex().flex_none().gap(4).px(6).h(16).items_center().rounded(8).bg("#A2DB361f").text_size(10).font_semibold().text_color("#A2DB36")
              .child(div().size(5).rounded(3).bg("#A2DB36").loop("opacity", { from: 0.25, to: 1, period: 700, easing: "ease-in-out" })).child("editing")
          : div().flex_none().text_size(10.5).font_family("Menlo").text_color(t.dim).child(at ? ago(at) : ""))
        .child(div().flex_none().w(10).text_size(11).font_bold().text_color(color).child(mark));
    });
  }

  // A folder (path relative to the root, "" = the root) the dragged item may go into: not where it is, not itself.
  canDrop(d, folder) {
    if (!d || folder === null || folder === parentOf(d.path)) return false;
    return !(d.dir && (folder === d.path || folder.startsWith(d.path + "/")));
  }

  // The mouse came up: move the dragged item into the folder under it, if any.
  drop(cx) {
    const d = this.drag, to = this.dropTo;
    this.drag = null; this.dropTo = null; this.hoverDir = null;
    if (!d?.moved) return;
    // The release can land on the row it started on: that click must not open the file.
    this.dragged = true;
    cx.timer.after(80, () => { this.dragged = false; });
    cx.notify();
    if (!this.canDrop(d, to) || !this.root) return;
    const root = this.root.replace(/\/+$/, ""), on = this.on ?? undefined;
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", MOVE, "move", under(root, d.path), to ? under(root, to) : root], { on, timeout: 20000 }).catch((e) => ({ code: 1, stderr: String(e) }));
      if (r.code !== 0) {
        openOverlay({ mod: "bev-files-menu", kind: "dialog", width: 420, height: 170,
          props: { mode: "notice", title: `Couldn't move “${d.name}”`, message: (r.stderr || r.stdout || "").trim().split("\n").pop() || "The move failed." } });
        return;
      }
      if (to) this.folders.add(to);
      // Re-list now (or right after a listing already running), with fresh git marks.
      if (this.context) { this.context.dirtyAt ||= Date.now(); this.context.catchUp = true; }
      this.refresh(cx);
      cx.notify();
    });
  }

  // Right-click on a row (path relative to the root, "" for the root itself).
  openMenu(path, dir, cx) {
    if (!this.root) return;
    const root = this.root.replace(/\/+$/, ""), abs = path ? under(root, path) : root;
    const machine = this.on ?? null, mac = !machine && window()?.platform === "macos";
    cx.spawn(async () => {
      let xcode = null, android = null;
      if (mac) {
        const r = await exec("sh", ["-c", DETECT, "detect", abs, root], { timeout: 4000 }).catch(() => null);
        for (const line of (r?.stdout ?? "").split("\n")) {
          const [kind, value] = line.split("\t");
          if (kind === "xcode") xcode = value;
          if (kind === "android") android = value;
        }
      }
      const items = [];
      const group = (...ids) => { const kept = ids.filter(Boolean); if (kept.length) { if (items.length) items.push("-"); items.push(...kept); } };
      if (dir) group("newFile", "newFolder");
      else group("open", mac && "openDefault");
      group(mac && "reveal", "terminal");
      const clip = shared("bev-files.clipboard");
      const canPaste = Boolean(clip) && (clip.machine ?? null) === machine;
      group(path && "cut", path && "copy", canPaste && "paste");
      group(mac && "copyPath", mac && path && "copyRel");
      if (path) group("rename", mac && "trash");
      group(xcode && "xcode", android && "android");
      const height = 8 + items.reduce((h, id) => h + (id === "-" ? MENU_SEP : MENU_ROW), 0);
      openOverlay({ mod: "bev-files-menu", kind: "popup", at: "pointer", width: 250, height,
        props: { mode: "menu", items, abs, rel: path, root, dir, machine, xcode, android, pasteName: canPaste ? clip.abs.split("/").pop() : null } });
    });
  }

  show(path, cx) {
    this.code?.release(); this.code = null; this.file = path; this.fileError = null; this.diffAbs = null;
    if (!path || !cx) return;
    const context = this.context, root = this.root, on = this.on;
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(under(root, path), { on });
        if (this.file !== path || !this.current(context)) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        const t = theme(), ext = path.includes(".") ? path.split(".").pop() : "txt";
        this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: true,
          value: text.length > 400000 ? text.slice(0, 400000) + "\n… (file truncated)" : text,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
      } catch { if (this.file === path && this.current(context)) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    const clip = shared("bev-files.clipboard");
    const cutAbs = clip?.op === "cut" && (clip.machine ?? null) === (this.on ?? null) ? clip.abs : null;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[under(this.root, path)];
      // Dragging: a folder row takes the item, a file row its folder; a closed folder opens after a moment's hover.
      const into = entry.dir ? path : prefix, d = this.drag?.moved ? this.drag : null;
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(0).cursor_pointer()
        .when(!d, el => el.hover(s => s.bg(t.hover)))
        .when(Boolean(d) && d.path === path, el => el.opacity(0.4))
        .when(Boolean(d) && entry.dir && this.dropTo === path, el => el.bg(t.selected).border_l(2).border_color(t.accent))
        .on_mouse_down("left", (e) => { this.drag = { path, dir: entry.dir, name: entry.name, x: e.position.x, y: e.position.y, moved: false }; })
        .on_mouse_move((_e, cx) => {
          if (!this.drag?.moved) return;
          const next = this.canDrop(this.drag, into) ? into : null;
          if (entry.dir && !open && next !== null) {
            if (this.hoverDir?.path !== path) this.hoverDir = { path, at: Date.now() };
            else if (Date.now() - this.hoverDir.at > 700) { this.hoverDir = null; this.toggle(path, cx); }
          }
          if (this.dropTo !== next) { this.dropTo = next; cx.notify(); }
        })
        .on_click((_e, cx) => { if (this.dragged) return; entry.dir ? this.toggle(path, cx) : this.openInEditor(path, cx); })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.openMenu(path, entry.dir, cx); })
        .child(entry.dir ? svg(`mods/bev-files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(svg(`mods/bev-files/${entry.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(entry.name))
        .when(cutAbs === under(this.root, path), el => el.opacity(0.45))
        .when(Boolean(mark), el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  render(cx) {
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    const t = theme();
    const font = this.code ? settings() : null;
    const bare = props()?.bare === true;
    const ai = aiMode(), changed = ai && this.aiView === "changed" && !this.file;
    return v_flex().id("files").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, el => el.relative().children(box("#383838", "#0c0c0c", "#0a0a0a")))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, el => el.text_size(12.5))
        .when(!bare, el => el.border_b(1).border_color(t.border))
        .when(Boolean(this.file), el => el.child(div().id("files-back").w(20).cursor_pointer().text_color(t.muted).on_click((_e, cx) => { this.show(null); cx.notify(); }).child(svg("mods/bev-files/chevron-left.svg").size(12).text_color(t.muted))))
        .child((bare ? div().font_medium() : div().font_semibold()).font_family("Menlo").child("FILES"))
        .when(ai && !this.file, el => el.child(h_flex().flex_none().h(22).p(2).gap(2).rounded(6).bg("#111111").border_1().border_color(t.border)
          .children([["changed", "Changed"], ["all", "All"]].map(([id, text]) => div().id(`ai-view-${id}`).h(16).px(7).rounded(4).flex().items_center()
            .cursor_pointer().text_size(10.5).font_family("Menlo").font_bold()
            .when(this.aiView === id, el => el.bg("#1f1f1f").text_color("#A2DB36"))
            .when(this.aiView !== id, el => el.text_color(t.dim).hover(s => s.text_color(t.foreground)))
            .tooltip(id === "changed" ? "Files the AI changed, newest first" : "The whole folder")
            .on_click((_e, cx) => { this.aiView = id; localStorage.setItem("aiView", id); cx.notify(); })
            .child(text)))))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(bare ? 12.5 : 12).text_color(t.dim).child(this.file ?? this.root?.split(/[\\/]/).pop() ?? "")))
      .when(changed, el => el.child(v_flex().id("files-changed").flex_1().min_h(0).overflow_y_scrollbar().py(4)
        .child(h_flex().h(24).flex_none().px(10).items_center().text_size(10.5).font_family("Menlo").text_color(t.dim)
          .child(div().flex_1().child(this.recent ? `${Object.keys(this.marks).length} written in the last 2h` : `${Object.keys(this.marks).length} changed`))
          .child(div().child((this.gitTop ?? this.root ?? "").replace(/\/+$/, "").split("/").pop())))
        .children(this.changedRows(t))))
      .when(!this.file && !changed, el => el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6)
        .on_mouse_down("right", (_e, cx) => this.openMenu("", true, cx))
        .on_window_mouse_move((e, cx) => {
          const d = this.drag;
          if (d && !d.moved && Math.abs(e.position.x - d.x) + Math.abs(e.position.y - d.y) > 5) { d.moved = true; cx.notify(); }
        })
        .on_window_mouse_up("left", (_e, cx) => this.drop(cx))
        .children(this.rows("", 0, [], t))
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(!this.file && !changed && Boolean(this.drag?.moved), el => el.child(h_flex().h(30).flex_none().px(12).gap(6).items_center().border_t(1).border_color(t.border)
        .bg("#111111").text_size(11.5).font_family("Menlo")
        .child(div().flex_none().text_color(this.dropTo === null ? t.dim : t.accent).child(this.dropTo === null ? "Drop on a folder" : "Move"))
        .when(this.dropTo !== null, el => el.child(div().min_w(0).truncate().text_color(t.foreground)
          .child(`${this.drag.name} → ${this.dropTo || this.root?.split(/[\\/]/).pop() || "/"}`)))))
      .when(Boolean(this.file), el => el.child(this.code
        ? Editor.new(this.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0)
        : div().p(12).text_color(t.dim).child(this.fileError || "Loading file…")));
  }
}
