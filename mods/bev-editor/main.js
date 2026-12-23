// Editor: a small IDE pane. Files come from the FILES panel (mods/bev-files); open files show as
// tabs over an editable code editor with syntax colours, Prettier / dart format, save with cmd-s.
// Opened as a tab with props { folder, machine } (see bev-tabs's EDITOR button).
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, TextView } from "gpui-base";
import { props, focused, exec, readTextFile, writeTextFile, theme, settings, nextCommand, run, home, checking, shared, setShared, spaces, panes } from "herdr";

const MONO = "Menlo";
const ICONS = "mods/bev-editor";
// Herdr's highlighter has grammars for js, python, json, html, css, rust, go, yaml, bash, markdown, java, c, cpp,
// scala, ruby, lua, php and sql (tested 2026-12-23). Other languages borrow the closest one: TypeScript reads well
// as js, Dart as java (class, final, int, types, strings), Swift as rust, Kotlin as java, Svelte/Vue as html.
const LANG = {
  ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js",
  dart: "java", kt: "java", kts: "java", gradle: "java", groovy: "java", cs: "java", swift: "rust", zig: "rust",
  toml: "yaml", yml: "yaml", lock: "yaml", jsonc: "json", json5: "json", arb: "json", webmanifest: "json",
  svelte: "html", vue: "html", astro: "html", htm: "html", xml: "html", plist: "html", svg: "html", xib: "html", storyboard: "html",
  scss: "css", sass: "css", less: "css", pcss: "css",
  md: "markdown", markdown: "markdown", mdx: "markdown",
  sh: "bash", zsh: "bash", bash: "bash", env: "bash", gitignore: "bash", dockerignore: "bash", dockerfile: "bash", makefile: "bash", properties: "bash", xcconfig: "bash",
  py: "python", pyi: "python", rs: "rust", rb: "ruby", podfile: "ruby", gemfile: "ruby", rakefile: "ruby",
  h: "c", m: "c", mm: "cpp", hpp: "cpp", cc: "cpp", cxx: "cpp",
};
// What the status line calls a file.
const KIND = {
  ts: "TypeScript", tsx: "TSX", mts: "TypeScript", cts: "TypeScript", js: "JavaScript", jsx: "JSX", mjs: "JavaScript", cjs: "JavaScript",
  dart: "Dart", kt: "Kotlin", kts: "Kotlin", swift: "Swift", java: "Java", cs: "C#", py: "Python", rs: "Rust", go: "Go", rb: "Ruby",
  svelte: "Svelte", vue: "Vue", astro: "Astro", html: "HTML", htm: "HTML", css: "CSS", scss: "SCSS", json: "JSON", yaml: "YAML", yml: "YAML",
  toml: "TOML", md: "Markdown", sh: "Shell", zsh: "Shell", sql: "SQL", php: "PHP", lua: "Lua", c: "C", h: "C", cpp: "C++", xml: "XML",
  gradle: "Gradle", plist: "Plist", arb: "ARB", env: "Env", dockerfile: "Dockerfile", makefile: "Makefile",
};
const MAX_BYTES = 2_000_000;
// An editor learns its tab when it is laid out or clicked: only the shown tab's panes are, so the
// active tab is its own. It records { "<tab>": { root, machine } } in REGISTRY; the FILES panel sends
// a clicked file to the editor of that project in the shown space through REQUEST { id, abs, tab }.
const REGISTRY = "bev-editor.tabs";
const REQUEST = "bev-editor.open";
const PRETTIER = new Set(["js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts", "json", "jsonc", "json5", "css", "scss", "less", "html", "htm", "vue", "md", "markdown", "mdx", "yaml", "yml", "graphql", "gql"]);
// $1 the real path (for the project's Prettier config), $2 the unsaved text, $3 where the result goes, $4 the extension.
// Runs through the login shell so nvm's node and Flutter's dart are on PATH; output goes to a file so shell chatter can't mix in.
const FORMAT = `target=$1 src=$2 out=$3 ext=$4
sh_="\${SHELL:-/bin/zsh}"
if [ "$ext" = dart ]; then
  cp "$src" "$out" || exit 1
  exec "$sh_" -lic 'dart format "$1" >/dev/null' fmt "$out"
fi
d=$(dirname "$target"); P=
while :; do
  if [ -x "$d/node_modules/.bin/prettier" ]; then P="$d/node_modules/.bin/prettier"; break; fi
  if [ "$d" = / ] || [ -z "$d" ]; then break; fi
  d=$(dirname "$d")
done
if [ -n "$P" ]; then
  exec "$sh_" -lic 'cd "$(dirname "$2")" && "$1" --stdin-filepath "$2" < "$3" > "$4"' fmt "$P" "$target" "$src" "$out"
fi
exec "$sh_" -lic 'cd "$(dirname "$1")" && npx --yes prettier@3 --stdin-filepath "$1" < "$2" > "$3"' fmt "$target" "$src" "$out"`;
// Markdown files get a rendered preview beside (split) or instead of (preview) the code.
const isMarkdown = (path) => ["md", "markdown", "mdx"].includes(extOf(path));
const canFormat = (path) => extOf(path) === "dart" || PRETTIER.has(extOf(path));

const full = (root, rel) => (rel ? `${root.replace(/\/+$/, "")}/${rel}` : root);
const baseName = (p) => p.split("/").pop();
function extOf(p) {
  const b = baseName(p).toLowerCase(), i = b.lastIndexOf(".");
  return i > 0 ? b.slice(i + 1) : b;
}
const languageOf = (p) => LANG[extOf(p)] ?? extOf(p);
// Two-space or four-space files keep their indent; tabs stay tabs.
function indentOf(text) {
  const lines = text.split("\n", 400);
  if (lines.filter((l) => l.startsWith("\t")).length > lines.length / 10) return { size: 4, tabs: true };
  const four = lines.filter((l) => /^ {4}\S/.test(l)).length, two = lines.filter((l) => /^ {2}\S/.test(l)).length;
  return { size: four > two ? 4 : 2, tabs: false };
}
// The Twicklr code palette, every key the highlighter takes.
function syntaxOf(_t) {
  return {
    keyword: "#B49CFF", string: "#7EE787", "string.escape": "#FFD27A", comment: "#7F8B77", function: "#6FB3FF",
    type: "#FFB938", number: "#FF8A8A", constant: "#4FD8FF", boolean: "#4FD8FF", variable: "#F1F6EA",
    operator: "#A8B49F", punctuation: "#A8B49F",
    heading: "#A2DB36", strong: "#F1F6EA", emphasis: "#CDBEFF", code: "#7EE787", quote: "#7F8B77", list: "#B49CFF", link: "#6FB3FF",
  };
}

export default class CodeEditor extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.machine = p.machine ?? null;
    this.root = null;
    this.files = [];                // { path, state, saved, dirty, loading, error, conflict, confirmClose }
    this.active = null;
    this.note = null;
    this.tab = null;
    this.seenRequest = shared(REQUEST)?.id ?? null;
    this.formatOnSave = localStorage.getItem("formatOnSave") === "1";
    this.mdView = localStorage.getItem("mdView") ?? "split";
    this.previewAt = 0;
    if (checking()) return;
    cx.timer.every(250, (cx) => { this.takeRequest(cx); this.announce(); });
    cx.spawn(async (cx) => {
      this.root = await this.findRoot(p.folder);
      this.register();
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem("open") ?? "null"); } catch {}
      const rel = (s) => (typeof s === "string" && s.startsWith("/") ? this.relative(s) : null);
      for (const path of saved?.files ?? []) { const r = rel(path); if (r) this.open(r, cx, false); }
      const act = rel(saved?.active);
      if (act && this.files.some((f) => f.path === act)) this.active = act;
      const first = p.open && this.relative(p.open);
      if (first) this.open(first, cx);
      cx.notify();
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "save") await this.save(this.current(), cx);
        else if (c === "close") this.close(this.active, cx);
        else if (c === "focus") this.current()?.state?.focus();
        else if (c === "terminal") this.terminal();
        else if (c === "format") await this.format(this.current(), cx);
        cx.notify();
      }
    });
  }

  // The project is the folder it was opened on (the FILES panel's folder, or the focused terminal's),
  // the same rule FILES uses, so a repo that holds many projects doesn't swallow them.
  async findRoot(folder) {
    return (folder || focused()?.cwd || home()).replace(/\/+$/, "") || "/";
  }

  current() { return this.files.find((f) => f.path === this.active) ?? null; }

  // A path under our project, relative to its root; null for anything outside it.
  relative(abs) {
    if (!this.root || typeof abs !== "string") return null;
    const root = this.root.replace(/\/+$/, "");
    return abs.startsWith(root + "/") ? abs.slice(root.length + 1) : null;
  }

  // Called from layout and clicks, which only happen while this editor's tab is shown.
  learnTab() {
    const tab = spaces().find((s) => s.active)?.tabs.find((x) => x.active)?.id ?? null;
    if (!tab || !panes().some((p) => p.tab === tab && p.mod === "bev-editor")) return;
    this.tab = tab;
    this.register();
  }

  register() {
    if (!this.tab || !this.root) return;
    const all = shared(REGISTRY) ?? {};
    const live = new Set(panes().filter((p) => p.mod === "bev-editor").map((p) => p.tab));
    const mine = all[this.tab];
    if (mine?.root === this.root && (mine.machine ?? null) === this.machine && Object.keys(all).every((k) => live.has(k))) return;
    const next = Object.fromEntries(Object.entries(all).filter(([k]) => live.has(k) && k !== this.tab));
    next[this.tab] = { root: this.root, machine: this.machine };
    setShared(REGISTRY, next);
  }

  // While this editor's tab is the one shown, FILES shows this project (an editor pane has no folder of its own).
  announce() {
    if (!this.tab || !this.root) return;
    const space = spaces().find((s) => s.active);
    if (!space?.tabs.some((x) => x.id === this.tab && x.active)) return;
    const now = shared("bev-editor.active");
    if (now?.tab === this.tab && now.root === this.root && (now.machine ?? null) === this.machine) return;
    setShared("bev-editor.active", { tab: this.tab, root: this.root, machine: this.machine });
  }

  // A file the FILES panel sent to this editor's tab.
  takeRequest(cx) {
    const req = shared(REQUEST);
    if (!req || req.taken || req.id === this.seenRequest || !this.tab || req.tab !== this.tab) return;
    const rel = this.relative(req.abs);
    if (!rel) return;
    this.seenRequest = req.id;
    setShared(REQUEST, { ...req, taken: true });
    this.open(rel, cx);
  }

  async format(file, cx) {
    if (!file || file.loading || file.failed || file.formatting) return false;
    if (this.machine) { this.flash("Formatting runs only on this computer", cx); return false; }
    const ext = extOf(file.path);
    if (!canFormat(file.path)) { this.flash(`No formatter for .${ext} files`, cx); return false; }
    file.formatting = true;
    cx.notify();
    const dir = `${home()}/.cache/bev-editor`;
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const src = `${dir}/in-${id}.${ext}`, out = `${dir}/out-${id}.${ext}`;
    const before = file.state.value();
    try {
      await exec("mkdir", ["-p", dir]);
      await writeTextFile(src, before, null);
      const r = await exec("sh", ["-c", FORMAT, "fmt", full(this.root, file.path), src, out, ext], { timeout: 120000 });
      if (r.code !== 0) {
        const why = (r.stderr || r.stdout).trim().split("\n").filter(Boolean).slice(-2).join(" · ");
        throw new Error(why || `formatter exited with ${r.code}`);
      }
      const formatted = await readTextFile(out);
      if (!formatted) throw new Error("the formatter returned nothing");
      if (file.state.value() !== before) { this.flash("Text changed while formatting; try again", cx); return false; }
      if (formatted !== before) {
        // Replace the whole text as one edit, so ⌘Z undoes the formatting.
        const sel = file.state.selected_range();
        file.state.set_selected_range({ start: 0, end: before.length });
        file.state.replace(formatted);
        const at = Math.min(sel.start, formatted.length);
        file.state.set_selected_range({ start: at, end: at });
      }
      this.flash(formatted === before ? "Already formatted" : `Formatted with ${ext === "dart" ? "dart format" : "Prettier"}`, cx);
      return true;
    } catch (e) {
      file.error = `Format failed: ${e.message ?? e}`;
      return false;
    } finally {
      file.formatting = false;
      exec("rm", ["-f", src, out]).catch(() => null);
      cx.notify();
    }
  }

  remember() {
    localStorage.setItem("open", JSON.stringify({ files: this.files.map((f) => full(this.root, f.path)),
      active: this.active ? full(this.root, this.active) : null }));
  }

  // Runs from a click or init, so the editor state is made outside a task (states made in tasks end with them).
  open(path, cx, focus = true) {
    const existing = this.files.find((f) => f.path === path);
    if (existing) {
      this.active = path;
      if (focus) existing.state?.focus();
      this.remember();
      cx.notify();
      return;
    }
    const t = theme(), s = settings();
    const state = EditorState.new({ language: languageOf(path), value: "", readonly: Boolean(this.machine),
      font_family: s.font_family, font_size: s.font_size, syntax: syntaxOf(t) });
    const file = { path, state, saved: null, dirty: false, loading: true, failed: false, error: null, conflict: false, confirmClose: false };
    state.on("change", (_e, cx) => {
      if (file.loading) return;
      const text = state.value();
      const dirty = file.saved === null || text.length !== file.saved.length || text !== file.saved;
      if (dirty !== file.dirty || file.confirmClose) { file.dirty = dirty; file.confirmClose = false; cx.notify(); }
      // A shown Markdown preview follows the typing (redrawn at most every 150ms).
      else if (isMarkdown(file.path) && this.mdView !== "code" && file.path === this.active) {
        const now = Date.now();
        if (now - this.previewAt > 150) { this.previewAt = now; cx.notify(); }
        else if (!this.previewPending) { this.previewPending = true; cx.timer.after(160, (cx) => { this.previewPending = false; this.previewAt = Date.now(); cx.notify(); }); }
      }
    });
    this.files.push(file);
    this.active = path;
    this.remember();
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(full(this.root, path), { on: this.machine });
        if (text === null) throw new Error("This file no longer exists");
        if (text.length > MAX_BYTES) throw new Error("File is too large to edit here (over 2 MB)");
        if (text.includes("\0")) throw new Error("Binary file");
        const indent = indentOf(text);
        file.saved = text;
        state.set_tab_size(indent.size, indent.tabs);
        state.set_value(text);
        if (focus && this.active === path) state.focus();
      } catch (e) {
        file.failed = true;
        file.error = String(e.message ?? e);
      } finally {
        file.loading = false;
        cx.notify();
      }
    });
    cx.notify();
  }

  async save(file, cx) {
    if (!file || file.loading || file.failed || !file.dirty && !file.conflict) return;
    if (this.machine) { this.flash("Files on another machine are read-only here", cx); return; }
    if (this.formatOnSave && canFormat(file.path)) await this.format(file, cx);
    const target = full(this.root, file.path), text = file.state.value();
    try {
      // `expected` makes the write fail if the file changed on disk since we read it.
      const expected = file.conflict ? await readTextFile(target).catch(() => null) : file.saved;
      await writeTextFile(target, text, expected);
      file.saved = text;
      file.dirty = false;
      file.conflict = false;
      file.error = null;
      this.flash(`Saved ${baseName(file.path)}`, cx);
    } catch (e) {
      const now = await readTextFile(target).catch(() => null);
      if (now !== file.saved) {
        file.conflict = true;
        file.error = "Changed on disk since it was opened. Save again to overwrite it, or Reload to take the disk version.";
      } else {
        file.error = `Could not save: ${e.message ?? e}`;
      }
    }
    cx.notify();
  }

  reload(file, cx) {
    cx.spawn(async (cx) => {
      const text = await readTextFile(full(this.root, file.path), { on: this.machine }).catch(() => null);
      if (text === null) { file.error = "This file no longer exists"; cx.notify(); return; }
      file.loading = true;
      file.saved = text;
      file.state.set_value(text);
      file.loading = false;
      file.dirty = false;
      file.conflict = false;
      file.error = null;
      cx.notify();
    });
  }

  close(path, cx) {
    const i = this.files.findIndex((f) => f.path === path);
    if (i < 0) return;
    const file = this.files[i];
    if (file.dirty && !file.confirmClose) {
      file.confirmClose = true;
      this.active = path;
      cx.notify();
      return;
    }
    file.state.release();
    this.files.splice(i, 1);
    if (this.active === path) this.active = (this.files[i] ?? this.files[i - 1])?.path ?? null;
    this.remember();
    cx.notify();
  }

  terminal() {
    if (!this.root) return;
    run("terminal.open", { folder: this.root, place: "down" });
  }

  flash(text, cx) {
    this.note = text;
    const shown = text;
    cx.timer.after(2500, (cx) => { if (this.note === shown) { this.note = null; cx.notify(); } });
    cx.notify();
  }

  // ---- drawing ----

  iconButton(id, icon, tip, action, t) {
    return div().id(id).size(24).flex_none().flex().items_center().justify_center().rounded(4).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => action(cx)).child(svg(`${ICONS}/${icon}.svg`).size(14));
  }

  // Code | Split | Preview for a Markdown file (remembered for every Markdown file).
  viewSwitch(t) {
    return h_flex().flex_none().h(22).p(2).gap(2).mr(6).rounded(6).bg(t.chrome).border_1().border_color(t.border)
      .children([["code", "Code"], ["split", "Split"], ["preview", "Preview"]].map(([id, text]) => div().id(`md-${id}`).h(16).px(7).rounded(4)
        .flex().items_center().cursor_pointer().font_family(MONO).font_bold().text_size(10.5)
        .when(this.mdView === id, (el) => el.bg(t.selected).text_color(t.accent))
        .when(this.mdView !== id, (el) => el.text_color(t.dim).hover((s) => s.text_color(t.foreground)))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { this.mdView = id; localStorage.setItem("mdView", id); cx.notify(); })
        .child(text)));
  }

  // The rendered Markdown, scrolled on its own; links open in the browser.
  preview(f, t) {
    return v_flex().id(`md-preview-${f.path}`).flex_1().min_w(0).min_h(0).bg(t.background).px(24).py(18)
      .child(TextView.markdown(`md-${f.path}`, f.state.value()).scrollable(true).selectable(true).size_full());
  }

  tabs(t) {
    return h_flex().id("editor-tabs").h(32).flex_none().items_center().bg(t.chrome).border_b(1).border_color(t.border).overflow_x_scrollbar()
      .children(this.files.map((f) => {
        const on = f.path === this.active;
        return h_flex().id(`tab-${f.path}`).h_full().pl(10).pr(6).gap(6).items_center().flex_none().cursor_pointer()
          .border_r(1).border_color(t.border)
          .bg(on ? t.background : t.chrome)
          .when(on, (el) => el.border_t(2).border_color(t.accent))
          .hover((s) => s.bg(on ? t.background : t.hover))
          .tooltip(f.path)
          .on_click((_e, cx) => this.open(f.path, cx))
          .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); this.close(f.path, cx); })
          .child(div().max_w(180).truncate().text_size(12).text_color(on ? t.foreground : t.muted).child(baseName(f.path)))
          .child(div().id(`close-${f.path}`).size(16).flex_none().flex().items_center().justify_center().rounded(3)
            .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); this.close(f.path, cx); })
            .child(f.dirty ? div().size(7).rounded(4).bg(t.accent) : svg(`${ICONS}/x.svg`).size(11)));
      }))
      .child(div().flex_1())
      .when(Boolean(this.current() && isMarkdown(this.current().path)), (el) => el.child(this.viewSwitch(t)))
      .when(Boolean(this.current() && canFormat(this.current().path) && !this.machine), (el) => el.child(
        this.iconButton("format", "format", this.current()?.formatting ? "Formatting…" : "Format document (⌥⇧F)", (cx) => cx.spawn((cx) => this.format(this.current(), cx)), t)))
      .child(this.iconButton("save", "save", "Save (⌘S)", (cx) => cx.spawn((cx) => this.save(this.current(), cx)), t))
      .child(this.iconButton("terminal", "terminal", "Open a terminal below, in the project folder", () => this.terminal(), t).mr(4));
  }

  body(t) {
    const f = this.current();
    if (!f) {
      return v_flex().flex_1().min_h(0).items_center().justify_center().gap(6).bg(t.background)
        .child(div().font_family(MONO).font_bold().text_size(13).text_color(t.muted).child("EDITOR"))
        .child(div().text_size(12).text_color(t.dim).child("Open a file from the FILES panel. ⌘S saves, ⌥⇧F formats, ⌘W closes the file."));
    }
    const s = settings();
    const banner = f.confirmClose
      ? { text: "Unsaved changes. Close again to discard them, or press ⌘S to save.", color: t.blocked }
      : f.error ? { text: f.error, color: f.conflict ? t.blocked : t.dim } : null;
    return v_flex().flex_1().min_h(0).bg(t.background)
      .when(Boolean(banner), (el) => el.child(h_flex().flex_none().px(12).py(6).gap(10).items_center().bg(t.surface).border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).text_size(12).text_color(banner.color).child(banner.text))
        .when(f.conflict, (el) => el.child(div().id("reload").px(8).py(2).rounded(4).cursor_pointer().text_size(12).bg(t.raised)
          .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.reload(f, cx)).child("Reload")))))
      .child(f.loading
        ? div().p(12).text_size(12).text_color(t.dim).child("Opening…")
        : f.failed
          ? div().flex_1()
          : !isMarkdown(f.path) || this.mdView === "code"
            ? Editor.new(f.state).font_family(s.font_family).text_size(s.font_size).flex_1().min_h(0)
            : this.mdView === "preview"
              ? this.preview(f, t)
              : h_flex().flex_1().min_h(0)
                .child(v_flex().flex_1().min_w(0).h_full().child(Editor.new(f.state).font_family(s.font_family).text_size(s.font_size).flex_1().min_h(0)))
                .child(div().w(1).h_full().flex_none().bg(t.border))
                .child(this.preview(f, t)));
  }

  status(t) {
    const f = this.current();
    const state = !f ? "" : this.machine ? "read-only (remote)" : f.dirty ? "modified" : "saved";
    return h_flex().h(22).flex_none().px(10).gap(12).items_center().bg(t.chrome).border_t(1).border_color(t.border)
      .font_family(MONO).text_size(10.5).text_color(t.dim)
      .child(div().flex_1().min_w(0).truncate().child(f ? f.path : this.root ?? ""))
      .when(Boolean(this.note), (el) => el.child(div().text_color(t.ansi2).child(this.note)))
      .when(Boolean(f?.formatting), (el) => el.child(div().text_color(t.accent).child("formatting…")))
      .when(!this.machine, (el) => el.child(div().id("format-on-save").cursor_pointer().hover((s) => s.text_color(t.foreground))
        .text_color(this.formatOnSave ? t.accent : t.dim)
        .tooltip("Run Prettier / dart format before every save")
        .on_click((_e, cx) => { this.formatOnSave = !this.formatOnSave; localStorage.setItem("formatOnSave", this.formatOnSave ? "1" : "0"); cx.notify(); })
        .child(`format on save: ${this.formatOnSave ? "on" : "off"}`)))
      .when(Boolean(f), (el) => el.child(div().child(KIND[extOf(f.path)] ?? languageOf(f.path))).child(div().text_color(f.dirty ? t.accent : t.dim).child(state)));
  }

  render() {
    const t = theme();
    return h_flex().id("bev-editor").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .on_mouse_down("left", () => this.learnTab())
      .on_size_change(() => this.learnTab())
      .child(v_flex().flex_1().min_w(0).h_full().min_h(0)
        .child(this.tabs(t))
        .child(this.body(t))
        .child(this.status(t)));
  }

  // Frees every editor state when the pane or tab goes.
  async close() {
    for (const f of this.files) f.state?.release();
    this.files = [];
  }
}
