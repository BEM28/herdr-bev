import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, run, props, window, shared, setShared, updates, layout, openOverlay } from "herdr";

const MONO = "Menlo";
// The sidebar's title and subtitle; right-click the title to rename them (kept in this mod's localStorage).
const TITLE = "Bem Workspaces", SUBTITLE = "ENGINEERING FLOOR";

const notch = (c, [l, r, t, b]) => [
  div().absolute().left(l).right(r).top(t).bottom(b).rounded(6).bg(c),
];

// BEV (Twicklr style): a flat rounded panel with a 1px line; the old pixel frame's 2px shadow slot stays empty.
const box = (frame, fill, _shadow) => [
  div().absolute().left(0).right(2).top(0).bottom(2).rounded(7).border_1().border_color(frame).bg(fill),
];

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

export default class WorkspaceChrome extends View {
  init(_props, cx) {
    this.title = localStorage.getItem("brand.title") || TITLE;
    this.subtitle = localStorage.getItem("brand.subtitle") || SUBTITLE;
    this.editing = null;
  }

  // Edit both lines in place: Enter on the title moves to the subtitle, Enter there or a click
  // elsewhere saves, Esc cancels. An empty line goes back to its default.
  startEdit(cx) {
    if (this.editing) return;
    const title = InputState.new({ value: this.title, placeholder: TITLE });
    const subtitle = InputState.new({ value: this.subtitle, placeholder: SUBTITLE });
    const edit = { title, subtitle, inside: null };
    for (const [name, input] of [["title", title], ["subtitle", subtitle]]) {
      input.on("focus", () => { edit.inside = name; });
      input.on("blur", (_e, cx) => {
        if (edit.inside === name) edit.inside = null;
        cx.timer.after(150, (cx) => { if (this.editing === edit && !edit.inside) this.finishEdit(true, cx); });
      });
    }
    title.on("submit", () => subtitle.focus());
    subtitle.on("submit", (_e, cx) => this.finishEdit(true, cx));
    this.editing = edit;
    title.set_selected_range({ start: 0, end: this.title.length });
    title.focus();
    cx.timer.after(50, () => { if (this.editing === edit && !edit.inside) title.focus(); });
    cx.notify();
  }

  finishEdit(save, cx) {
    const edit = this.editing;
    if (!edit) return;
    this.editing = null;
    if (save) {
      this.title = edit.title.value().trim() || TITLE;
      this.subtitle = edit.subtitle.value().trim() || SUBTITLE;
      localStorage.setItem("brand.title", this.title);
      localStorage.setItem("brand.subtitle", this.subtitle);
    }
    cx.notify();
  }

  button(id, label, action) {
    const t = theme();
    return div().id(id).relative().size(26).flex_none().flex().items_center().justify_center().cursor_pointer()
      .hover(s => s.bg(t.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label);
  }
  render() {
    const t = theme();
    const collapsed = narrow();
    if (props()?.footer) {
      const row = (id, iconPath, label, action) => h_flex().id(id).relative().h(26).pl(8).pr(10).gap(7).items_center().cursor_pointer()
        .children(box(t.raised, t.chrome, t.surface))
        .font_family(MONO).font_bold().text_size(10).text_color(t.muted)
        .hover(s => s.text_color(t.foreground))
        .when(collapsed, el => el.w(30).px(0).justify_center().tooltip(label))
        .on_click(action)
        .child(svg(iconPath).size(15).flex_none())
        .when(!collapsed, el => el.child(label.toUpperCase()));
      const ready = div().size(6).bg(t.accent);
      return v_flex().size_full().bg(t.chrome).border_t(1).border_color(t.surface).px(collapsed ? 6 : 8).pt(4).pb(4).gap(3)
        .when(collapsed, el => el.items_center())
        .child(row("settings", "mods/bev-brand/settings.svg", "Settings", () => run("app.settings"))
          .when(Boolean(updates().app.ready), el => el.child(collapsed ? ready.absolute().top(3).right(4) : ready)))
        .child(row("machine", "mods/bev-brand/plus.svg", "Add machine", () => run("mod.open", { name: "bev-machine-add" })));
    }
    return h_flex().size_full().bg(t.chrome).pl(collapsed ? 6 : 14).pr(10).gap(4).items_center().text_size(13.5)
      .when(window()?.platform === "macos" && !window()?.fullscreen && !collapsed, el => el.pl(76))
      .when(!collapsed && Boolean(this.editing), el => el.child(v_flex().id("bev-title-edit").flex_1().min_w(0).gap(2)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); this.finishEdit(false, cx); } })
        .child(Input.new(this.editing.title).h(20).text_size(12.5).font_bold().text_color(t.foreground))
        .child(Input.new(this.editing.subtitle).h(16).text_size(9.5).font_family(MONO).font_bold().text_color(t.muted))))
      .when(!collapsed && !this.editing, el => el.child(h_flex().id("bev-title").flex_1().gap(9).items_center().cursor_pointer().rounded(4)
        .hover(s => s.bg(t.hover))
        .tooltip("Click: all sessions · Right-click: rename")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.startEdit(cx); })
        .on_click(() => openOverlay({ mod: "bev-sessions", kind: "popup", width: 360, height: 460, at: "pointer" }))
        .child(v_flex().flex_1().min_w(0).gap(0).child(div().truncate().font_bold().text_size(13.5).text_color(t.foreground).child(this.title))
          .child(div().truncate().font_family(MONO).font_bold().text_size(9.5).text_color(t.dim).child(this.subtitle.toUpperCase())))))
      .when(!collapsed, el => el.child(this.button("hotkeys", svg("mods/bev-brand/keyboard.svg").size(15).text_color(t.muted), () => run("mod.open", { name: "bev-hotkeys" }))))
      .when(!collapsed, el => el.child(this.button("search", svg("mods/bev-brand/search.svg").size(15).text_color(t.muted), () => run("mod.open", { name: "picker" }))))
      .when(!(collapsed && window()?.platform === "macos"), el => el.child(this.button("sidebar-toggle", svg("mods/bev-brand/sidebar.svg").size(15).text_color(t.muted), toggleSidebar)));
  }
}
