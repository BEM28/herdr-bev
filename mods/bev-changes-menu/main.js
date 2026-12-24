// Source Control's popups (mods/bev-changes): the "…", commit, file and commit right-click menus (with
// submenus), a quick pick with a filter, a one-line prompt, a confirmation and the Git output. What is chosen
// goes back to the panel that opened it through shared "bev-changes.action": { id, token, op, value, data }.
// props: { mode: "menu" | "pick" | "prompt" | "confirm" | "output", token, op, data, overlay, … }.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { props, closeOverlay, theme, setShared } from "herdr";

const MONO = "Menlo";
const ICON = "mods/bev-changes";
const ROW = 28, SEP = 9, HEAD = 24;
const LIME = "#a2db36";

// Git's rules for branch and tag names (git check-ref-format), without lookbehind.
function badRef(s) {
  return !s || s.startsWith("-") || s.startsWith("/") || s.endsWith("/") || s.endsWith(".") || s.endsWith(".lock")
    || s.includes("..") || s.includes("//") || s.includes("@{") || s === "@" || /[\s~^:?*\[\\\x00-\x1f\x7f]/.test(s)
    || s.split("/").some((part) => part.startsWith("."));
}

function invalid(kind, value) {
  const s = value.trim();
  if (kind === "optional") return null;
  if (!s) return "Type a value first.";
  if ((kind === "branch" || kind === "tag") && badRef(s)) return `That isn't a valid ${kind} name.`;
  if (kind === "remote" && !/^[A-Za-z0-9._-]+$/.test(s)) return "Use letters, digits, “.”, “_” or “-”.";
  return null;
}

export default class ChangesMenu extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.handle = cx.focus_handle();
    this.stack = [{ label: null, items: p.items ?? [] }];
    this.sel = 0; this.error = null;
    if (p.mode === "pick" || p.mode === "prompt") {
      this.input = InputState.new({ placeholder: p.placeholder ?? "", value: p.value ?? "" });
      if (p.mode === "prompt" && p.value) this.input.set_selected_range({ start: 0, end: p.value.length });
      this.input.on("change", (_e, cx) => { this.sel = 0; this.error = null; cx.notify(); });
      this.input.on("submit", (_e, cx) => { if (p.mode === "pick") this.pickAt(this.sel); else this.submit(cx); });
      this.input.focus();
      cx.timer.after(300, () => this.input.focus());
    } else {
      this.handle.focus();
    }
  }

  close() { closeOverlay(props().overlay); }

  send(op, value, extra) {
    const p = props() ?? {};
    setShared("bev-changes.action", { id: `${Date.now()}-${Math.random()}`, token: p.token, op, value: value ?? null, data: { ...(p.data ?? {}), ...(extra ?? {}) } });
    this.close();
  }

  // ---- menu ----

  choose(item, cx) {
    if (item.disabled) return;
    if (item.sub) { this.stack.push({ label: item.label, items: item.sub }); cx.notify(); return; }
    this.send(item.op, item.value, item.data);
  }

  menu(t) {
    const level = this.stack[this.stack.length - 1];
    const rows = [];
    if (this.stack.length > 1) {
      rows.push(h_flex().id("menu-back").h(ROW).flex_none().mx(4).px(8).gap(6).items_center().rounded(5).cursor_pointer()
        .text_size(12).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { this.stack.pop(); cx.notify(); })
        .child(svg(`${ICON}/chevron-left.svg`).size(11)).child(div().font_semibold().child(level.label)));
      rows.push(div().h(SEP).flex_none().flex().items_center().px(8).child(div().h(1).w_full().bg(t.border)));
    }
    level.items.forEach((item, i) => {
      if (item === "-") { rows.push(div().h(SEP).flex_none().flex().items_center().px(8).child(div().h(1).w_full().bg(t.border))); return; }
      if (item.header) { rows.push(div().h(HEAD).flex_none().px(14).pt(8).font_family(MONO).font_bold().text_size(10).text_color(t.dim).child(item.header)); return; }
      const color = item.disabled ? t.dim : item.danger ? t.blocked : t.foreground;
      rows.push(h_flex().id(`menu-${this.stack.length}-${i}`).h(ROW).flex_none().mx(4).px(10).gap(8).items_center().rounded(5)
        .text_size(12.5).text_color(color)
        .when(!item.disabled, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => this.choose(item, cx))
        .child(div().w(12).flex_none().text_color(LIME).child(item.checked ? "✓" : ""))
        .child(div().flex_1().min_w(0).truncate().child(item.label))
        .when(Boolean(item.hint), (e) => e.child(div().flex_none().font_family(MONO).text_size(10.5).text_color(t.dim).child(item.hint)))
        .when(Boolean(item.sub), (e) => e.child(svg(`${ICON}/chevron-right.svg`).size(11).flex_none().text_color(t.muted))));
    });
    return v_flex().id("sc-menu").track_focus(this.handle).size_full().relative().bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { this.close(); cx.stop_propagation(); }
        else if ((e.key === "left" || e.key === "backspace") && this.stack.length > 1) { this.stack.pop(); cx.notify(); cx.stop_propagation(); }
      })
      .child(v_flex().id("sc-menu-rows").absolute().inset_0().py(4).overflow_y_scroll().children(rows))
      .child(Scrollbar.vertical("sc-menu-rows").absolute().inset_0());
  }

  // ---- quick pick ----

  choices() {
    const p = props() ?? {};
    const q = this.input.value().trim(), ql = q.toLowerCase();
    const all = p.choices ?? [];
    const found = q ? all.filter((c) => `${c.label} ${c.detail ?? ""}`.toLowerCase().includes(ql)) : all;
    const fresh = p.allowNew && q && !badRef(q) && !all.some((c) => c.value === q)
      ? [{ value: q, label: p.allowNew.replace("%s", q), icon: "plus", color: LIME, fresh: true }] : [];
    return [...fresh, ...found];
  }

  pickAt(i) {
    const c = this.choices()[i];
    if (c) this.send(props().op, c.value, { fresh: Boolean(c.fresh), ...(c.data ?? {}) });
  }

  pick(t) {
    const p = props() ?? {};
    const list = this.choices(), sel = Math.min(this.sel, Math.max(0, list.length - 1));
    return v_flex().id("sc-pick").size_full().p(10).gap(8).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { this.close(); cx.stop_propagation(); return; }
        if (e.key === "down") { this.sel = Math.min(list.length - 1, sel + 1); cx.notify(); cx.stop_propagation(); }
        if (e.key === "up") { this.sel = Math.max(0, sel - 1); cx.notify(); cx.stop_propagation(); }
      })
      .child(h_flex().items_center().child(div().flex_1().text_size(13.5).font_semibold().truncate().child(p.title ?? "Pick one"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().h(32).px(8).flex().items_center().rounded(6).border_1().border_color(LIME).bg(t.background)
        .child(Input.new(this.input).flex_1().h_full().bg("#00000000").text_size(12.5).text_color(t.foreground)))
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("sc-pick-list").absolute().inset_0().overflow_y_scroll()
          .children(list.map((c, i) => h_flex().id(`pick-${i}`).h(30).flex_none().px(8).gap(8).items_center().rounded(5).cursor_pointer()
            .when(i === sel, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
            .on_click(() => this.pickAt(i))
            .when(Boolean(c.icon), (e) => e.child(svg(`${ICON}/${c.icon}.svg`).size(12).flex_none().text_color(c.color ?? t.muted)))
            .child(div().flex_shrink_0().max_w(240).truncate().text_size(12.5).child(c.label))
            .when(Boolean(c.detail), (e) => e.child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(c.detail)))))
          .when(!list.length, (e) => e.child(div().px(8).py(6).text_size(12).text_color(t.dim).child(p.empty ?? "Nothing matches"))))
        .child(Scrollbar.vertical("sc-pick-list").absolute().inset_0()));
  }

  // ---- prompt, confirm, output ----

  submit(cx) {
    const p = props() ?? {};
    const value = this.input.value();
    const problem = invalid(p.validate ?? "any", value);
    if (problem) { this.error = problem; cx.notify(); return; }
    this.send(p.op, p.validate === "optional" ? value.trim() : value.trim());
  }

  button(id, text, kind, action, t) {
    const bg = kind === "danger" ? t.blocked : kind === "primary" ? LIME : t.raised;
    const fg = kind === "danger" ? t.solid_foreground : kind === "primary" ? "#0d1a04" : t.foreground;
    return h_flex().id(id).h(30).px(14).items_center().rounded(7).border_1().border_color(kind ? bg : t.input).bg(bg)
      .text_color(fg).text_size(12.5).font_medium().cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action).child(text);
  }

  prompt(t) {
    const p = props() ?? {};
    return v_flex().id("sc-prompt").size_full().p(16).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.close(); cx.stop_propagation(); } })
      .child(h_flex().items_center().child(div().flex_1().text_size(14).font_semibold().truncate().child(p.title ?? ""))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().pt(8).pb(7).text_size(11.5).text_color(t.dim).truncate().child(p.detail ?? ""))
      .child(Input.new(this.input).h(34).px(10).rounded(7).border_1().border_color(this.error ? t.blocked : LIME).bg(t.background)
        .font_family(MONO).text_size(12.5).text_color(t.foreground))
      .child(div().h(18).pt(5).text_size(11.5).text_color(t.blocked).truncate().child(this.error ?? ""))
      .child(h_flex().pt(8).gap(8).justify_end()
        .child(this.button("sp-cancel", "Cancel", null, () => this.close(), t))
        .child(this.button("sp-ok", p.ok ?? "OK", "primary", (_e, cx) => this.submit(cx), t)));
  }

  confirm(t) {
    const p = props() ?? {};
    return v_flex().id("sc-confirm").track_focus(this.handle).size_full().p(16).gap(10).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "enter") this.send(p.op, p.value);
        else if (e.key === "escape") this.close();
        else return;
        cx.stop_propagation();
      })
      .child(div().text_size(14).font_semibold().child(p.title ?? "Are you sure?"))
      .child(div().flex_1().text_size(12.5).text_color(t.muted).child(p.message ?? ""))
      .child(h_flex().gap(8).justify_end()
        .child(this.button("sc-cancel", "Cancel", null, () => this.close(), t))
        .child(this.button("sc-ok", p.ok ?? "OK", p.danger ? "danger" : "primary", () => this.send(p.op, p.value), t)));
  }

  output(t) {
    const p = props() ?? {};
    const lines = (p.text ?? "").split("\n");
    return v_flex().id("sc-output").track_focus(this.handle).size_full().bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape" || e.key === "enter") { this.close(); cx.stop_propagation(); } })
      .child(h_flex().h(40).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().text_size(13.5).font_semibold().child("Git Output"))
        .child(this.button("so-clear", "Clear", null, () => this.send("clearOutput"), t))
        .child(this.button("so-close", "Close", "primary", () => this.close(), t)))
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("sc-output-lines").absolute().inset_0().p(10).overflow_y_scroll().font_family(MONO).text_size(11.5)
          .children(lines.map((line, i) => div().id(`ol-${i}`).flex_none().min_h(16)
            .text_color(line.startsWith("> ") ? LIME : line.startsWith("! ") ? t.blocked : t.muted).child(line || " ")))
          .when(!p.text, (e) => e.child(div().text_color(t.dim).child("No Git commands run yet."))))
        .child(Scrollbar.vertical("sc-output-lines").absolute().inset_0()));
  }

  render() {
    const t = theme();
    const mode = props()?.mode;
    if (mode === "pick" && this.input) return this.pick(t);
    if (mode === "prompt" && this.input) return this.prompt(t);
    if (mode === "confirm") return this.confirm(t);
    if (mode === "output") return this.output(t);
    return this.menu(t);
  }
}
