import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, run, props, window, shared, setShared, updates, layout, openOverlay } from "herdr";

const MONO = "Menlo";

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
      .when(!collapsed, el => el.child(h_flex().id("bev-title").flex_1().gap(9).items_center().cursor_pointer().rounded(4)
        .hover(s => s.bg(t.hover))
        .tooltip("All sessions")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => openOverlay({ mod: "bev-sessions", kind: "popup", width: 360, height: 460, at: "pointer" }))
        .child(v_flex().flex_1().min_w(0).gap(0).child(div().truncate().font_bold().text_size(13.5).text_color(t.foreground).child("Bem Workspaces"))
          .child(div().font_family(MONO).font_bold().text_size(9.5).text_color(t.dim).child("ENGINEERING FLOOR")))))
      .when(!collapsed, el => el.child(this.button("hotkeys", svg("mods/bev-brand/keyboard.svg").size(15).text_color(t.muted), () => run("mod.open", { name: "bev-hotkeys" }))))
      .when(!collapsed, el => el.child(this.button("search", svg("mods/bev-brand/search.svg").size(15).text_color(t.muted), () => run("mod.open", { name: "picker" }))))
      .when(!(collapsed && window()?.platform === "macos"), el => el.child(this.button("sidebar-toggle", svg("mods/bev-brand/sidebar.svg").size(15).text_color(t.muted), toggleSidebar)));
  }
}
