// The FILES panel's right-click menu (mods/bev-files), and the small name / confirm dialogs its
// items open. props: { mode: "menu" | "prompt" | "confirm", items, op, abs, rel, root, dir, machine,
// xcode, android, overlay }. "Open" requests go back to the panel through shared "bev-files.action".
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, openOverlay, theme, exec, run, shared, setShared } from "herdr";

const MONO = "Menlo";
const ROW = 28;
const SEP = 9;

const LABELS = {
  open: "Open in Editor",
  openDefault: "Open with Default App",
  newFile: "New File…",
  newFolder: "New Folder…",
  reveal: "Reveal in Finder",
  terminal: "Open Terminal Here",
  cut: "Cut",
  copy: "Copy",
  paste: "Paste",
  copyPath: "Copy Path",
  copyRel: "Copy Relative Path",
  rename: "Rename…",
  trash: "Move to Trash",
  xcode: "Open iOS in Xcode",
  android: "Open Android in Android Studio",
};

const dirname = (p) => p.replace(/\/+$/, "").replace(/\/[^/]*$/, "") || "/";
const basename = (p) => p.replace(/\/+$/, "").split("/").pop();

// Names typed in the dialogs: relative, no "..", nothing empty.
function badName(name, allowSlash) {
  if (!name.trim()) return "Type a name.";
  if (name.startsWith("/") || name.startsWith("~")) return "Use a name relative to this folder.";
  if (!allowSlash && name.includes("/")) return "A name can't contain “/”.";
  if (name.split("/").some((part) => part === ".." || part === "." || part === "")) return "That name isn't allowed.";
  return null;
}

const SCRIPTS = {
  newFile: 'p=$1; [ -e "$p" ] && { echo "Something with that name already exists." >&2; exit 4; }; mkdir -p "$(dirname "$p")" && : > "$p"',
  newFolder: 'p=$1; [ -e "$p" ] && { echo "Something with that name already exists." >&2; exit 4; }; mkdir -p "$p"',
  rename: 'a=$1 b=$2; [ -e "$b" ] && { echo "Something with that name already exists." >&2; exit 4; }; mkdir -p "$(dirname "$b")" && mv -- "$a" "$b"',
  // macOS Trash: same name, or the name plus the time when that one is taken.
  trash: 'p=$1; n=$(basename "$p"); t="$HOME/.Trash/$n"; [ -e "$t" ] && t="$HOME/.Trash/$n $(date +%H.%M.%S)"; mv -- "$p" "$t"',
  copy: 'printf %s "$1" | pbcopy',
  // Cut or copy $1 into folder $2. A copy beside a taken name becomes "name copy.ext" ("name copy 2.ext"…), as in
  // Finder; a cut onto a taken name stops, and a cut into its own folder does nothing. Prints where it went.
  paste: `src=$1 dest=$2 op=$3 n=$(basename "$1")
case "$dest/" in "$src/"*) echo "A folder can't go inside itself." >&2; exit 4;; esac
[ -e "$src" ] || { echo "“\${n}” is no longer there." >&2; exit 4; }
[ "$op" = cut ] && [ "$(dirname "$src")" = "$dest" ] && { printf %s "$src"; exit 0; }
t="$dest/$n"
if [ -e "$t" ]; then
  [ "$op" = cut ] && { echo "“\${n}” already exists in this folder." >&2; exit 4; }
  stem=\${n%.*} ext=
  if [ ! -d "$src" ] && [ -n "$stem" ] && [ "$stem" != "$n" ]; then ext=".\${n##*.}"; else stem=$n; fi
  t="$dest/$stem copy$ext" i=2
  while [ -e "$t" ]; do t="$dest/$stem copy $i$ext"; i=$((i+1)); done
fi
if [ "$op" = cut ]; then mv -- "$src" "$t"; else cp -Rp -- "$src" "$t"; fi && printf %s "$t"`,
};

export default class FilesMenu extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.error = null;
    this.busy = false;
    this.handle = cx.focus_handle();
    if (p.mode === "prompt") {
      const value = p.op === "rename" ? basename(p.abs) : "";
      this.input = InputState.new({ value });
      // Select the name without its extension, as Finder and VS Code do.
      if (value) {
        const dot = value.lastIndexOf(".");
        this.input.set_selected_range({ start: 0, end: dot > 0 && !p.dir ? dot : value.length });
      }
      this.input.on("change", (_e, cx) => { if (this.error) { this.error = null; cx.notify(); } });
      this.input.on("submit", (_e, cx) => cx.spawn((cx) => this.submit(cx)));
      this.input.focus();
      cx.timer.after(400, () => this.input.focus());
    } else {
      this.handle.focus();
    }
  }

  close() {
    closeOverlay(props().overlay);
  }

  // Asks the FILES panel to open a file in the editor (the panel does the editor handshake).
  requestOpen(abs) {
    setShared("bev-files.action", { id: `${Date.now()}-${Math.random()}`, kind: "open", abs, machine: props().machine ?? null });
  }

  dialog(mode, op, extra = {}) {
    const p = props() ?? {};
    this.close();
    openOverlay({ mod: "bev-files-menu", kind: "dialog", width: 420, height: mode === "confirm" ? 170 : 200,
      props: { ...p, ...extra, mode, op, overlay: undefined } });
  }

  async sh(script, args) {
    const r = await exec("sh", ["-c", script, "bev-files", ...args], { on: props().machine ?? undefined, timeout: 20000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || `failed (${r.code})`);
    return r;
  }

  pick(id) {
    const p = props() ?? {};
    const folder = p.dir ? p.abs : dirname(p.abs);
    switch (id) {
      case "open": this.close(); this.requestOpen(p.abs); return;
      case "newFile": case "newFolder": case "rename": this.dialog("prompt", id); return;
      case "trash": this.dialog("confirm", "trash"); return;
      // Cut/Copy only remember the item (shared with the FILES panel, which dims a cut one); Paste moves or copies it.
      case "cut": case "copy":
        setShared("bev-files.clipboard", { op: id, abs: p.abs, dir: !!p.dir, machine: p.machine ?? null });
        this.close(); return;
      case "paste": this.paste(folder); return;
    }
    this.close();
    const local = (cmd, args) => exec(cmd, args).catch(() => null);
    switch (id) {
      case "openDefault": local("open", [p.abs]); break;
      case "reveal": local("open", ["-R", p.abs]); break;
      case "terminal": run("terminal.open", { folder, place: "down" }); break;
      case "copyPath": local("sh", ["-c", SCRIPTS.copy, "copy", p.abs]); break;
      case "copyRel": local("sh", ["-c", SCRIPTS.copy, "copy", p.rel || "."]); break;
      case "xcode": local("open", ["-a", "Xcode", p.xcode]); break;
      case "android": local("open", ["-a", "Android Studio", p.android]); break;
    }
  }

  paste(folder) {
    const clip = shared("bev-files.clipboard");
    this.close();
    if (!clip || (clip.machine ?? null) !== (props().machine ?? null)) return;
    this.sh(SCRIPTS.paste, [clip.abs, folder, clip.op])
      .then(() => { if (clip.op === "cut") setShared("bev-files.clipboard", null); })
      .catch((e) => openOverlay({ mod: "bev-files-menu", kind: "dialog", width: 420, height: 170,
        props: { mode: "notice", title: `Couldn't paste “${basename(clip.abs)}”`, message: String(e.message ?? e) } }));
  }

  async submit(cx) {
    const p = props() ?? {};
    if (this.busy) return;
    const name = this.input.value().trim();
    const problem = badName(name, p.op !== "rename");
    if (problem) { this.error = problem; cx.notify(); return; }
    const folder = p.dir ? p.abs : dirname(p.abs);
    this.busy = true;
    cx.notify();
    try {
      if (p.op === "newFile") {
        const target = `${folder}/${name}`;
        await this.sh(SCRIPTS.newFile, [target]);
        this.requestOpen(target);
      } else if (p.op === "newFolder") {
        await this.sh(SCRIPTS.newFolder, [`${folder}/${name}`]);
      } else if (p.op === "rename") {
        if (name === basename(p.abs)) { this.close(); return; }
        await this.sh(SCRIPTS.rename, [p.abs, `${dirname(p.abs)}/${name}`]);
      }
      this.close();
    } catch (e) {
      this.error = String(e.message ?? e);
      this.busy = false;
      cx.notify();
    }
  }

  async confirm(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.notify();
    try {
      await this.sh(SCRIPTS.trash, [props().abs]);
      this.close();
    } catch (e) {
      this.error = String(e.message ?? e);
      this.busy = false;
      cx.notify();
    }
  }

  // ---- drawing ----

  menu(t) {
    const p = props() ?? {};
    return v_flex().id("files-menu").track_focus(this.handle).size_full().py(4).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.close(); cx.stop_propagation(); } })
      .children((p.items ?? []).map((id, i) => id === "-"
        ? div().h(SEP).flex_none().flex().items_center().px(8).child(div().h(1).w_full().bg(t.border))
        : h_flex().id(`menu-${id}`).h(ROW).flex_none().mx(4).px(10).gap(10).items_center().rounded(5).cursor_pointer()
          .text_size(12.5).text_color(id === "trash" ? t.blocked : t.foreground)
          .hover((s) => s.bg(t.hover))
          .on_click(() => this.pick(id))
          .child(div().flex_1().min_w(0).truncate().child(id === "paste" && p.pasteName ? `Paste “${p.pasteName}”` : LABELS[id] ?? id))));
  }

  button(id, text, primary, danger, action, t) {
    const bg = danger ? t.blocked : primary ? t.solid : t.raised;
    return h_flex().id(id).h(32).px(14).items_center().rounded(8).border_1().border_color(primary || danger ? bg : t.input).bg(bg)
      .text_color(primary || danger ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .when(this.busy, (el) => el.opacity(0.6))
      .hover((s) => s.opacity(0.88)).on_click(action).child(text);
  }

  prompt(t) {
    const p = props() ?? {};
    const titles = { newFile: "New file", newFolder: "New folder", rename: `Rename ${basename(p.abs)}` };
    const where = p.op === "rename" ? dirname(p.rel || p.abs) : (p.dir ? p.rel : dirname(p.rel)) || basename(p.root ?? "");
    return v_flex().id("files-prompt").track_focus(this.handle).size_full().p(18).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.close(); cx.stop_propagation(); } })
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child(titles[p.op] ?? "Name"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().pt(12).pb(7).text_size(11.5).text_color(t.dim).truncate()
        .child(p.op === "newFile" ? `In ${where || "."} · a path like src/a.ts makes folders too` : `In ${where || "."}`))
      .child(Input.new(this.input).h(36).px(10).rounded(8).border_1().border_color(this.error ? t.blocked : t.accent).bg(t.background)
        .font_family(MONO).text_size(12.8).text_color(t.foreground))
      .child(div().h(18).pt(5).text_size(11.5).text_color(t.blocked).truncate().child(this.error ?? ""))
      .child(h_flex().pt(10).gap(8).justify_end()
        .child(this.button("fm-cancel", "Cancel", false, false, () => this.close(), t))
        .child(this.button("fm-ok", p.op === "rename" ? "Rename" : "Create", true, false, (_e, cx) => cx.spawn((cx) => this.submit(cx)), t)));
  }

  confirmView(t) {
    const p = props() ?? {};
    return v_flex().id("files-confirm").track_focus(this.handle).size_full().p(18).gap(10).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "enter") cx.spawn((cx) => this.confirm(cx));
        else if (e.key === "escape") this.close();
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().truncate().child(`Move “${basename(p.abs)}” to the Trash?`))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().flex_1().text_size(12.5).text_color(this.error ? t.blocked : t.muted)
        .child(this.error ?? (p.dir ? "The folder and everything in it go to the Trash. You can put them back from there." : "You can put it back from the Trash.")))
      .child(h_flex().gap(8).justify_end()
        .child(this.button("fc-cancel", "Cancel", false, false, () => this.close(), t))
        .child(this.button("fc-ok", "Move to Trash", false, true, (_e, cx) => cx.spawn((cx) => this.confirm(cx)), t)));
  }

  notice(t) {
    const p = props() ?? {};
    return v_flex().id("files-notice").track_focus(this.handle).size_full().p(18).gap(10).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape" || e.key === "enter") { this.close(); cx.stop_propagation(); } })
      .child(div().text_size(15).font_semibold().truncate().child(p.title ?? "Couldn't do that"))
      .child(div().flex_1().text_size(12.5).text_color(t.blocked).child(p.message ?? ""))
      .child(h_flex().justify_end().child(this.button("fn-ok", "OK", true, false, () => this.close(), t)));
  }

  render() {
    const t = theme();
    const mode = props()?.mode;
    if (mode === "notice") return this.notice(t);
    if (mode === "prompt" && this.input) return this.prompt(t);
    if (mode === "confirm") return this.confirmView(t);
    return this.menu(t);
  }
}
