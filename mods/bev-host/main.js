// How full the active space's machine is: CPU, memory and disk in the top bar,
// green, amber or red. Click for the projects weighing on it, whose they are
// (the Herdr session that started them), and a Close button for each.
// It notifies when the machine gets low, so someone closes something in time.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, props, spaces, shared, setShared, openOverlay, notify, window, checking } from "herdr";
import { readStats, closeProject, levelOf } from "./stats.js";

const MONO = "JetBrains Mono, Menlo, monospace";
const COLORS = { ok: "#a2db36", warn: "#ffb938", critical: "#ff6170" };
const POLL_MS = 5000;
const STATS = "bev-host.stats";

const activeSpace = () => spaces().find((s) => s.active) ?? null;
const gb = (bytes) => (bytes >= 10e9 ? (bytes / 1e9).toFixed(0) : (bytes / 1e9).toFixed(1));
const mb = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`);
const who = (owner) => (owner === "owner" ? "owner" : owner ?? "shared");
// Disks shown: the system disk and the space's, the fullest first.
const fullest = (disks) => [...disks].sort((a, b) => a.free / a.total - b.free / b.total);

export default class HostStats extends View {
  init(_props, cx) {
    this.popup = Boolean(props()?.popup);
    this.confirm = null;
    this.closing = new Set();
    this.error = null;
    if (checking() || this.popup) return;
    this.busy = false;
    this.lastLevel = "ok";
    this.poll(cx);
    cx.timer.every(POLL_MS, (cx) => this.poll(cx));
  }

  key() {
    const space = activeSpace();
    return `${space?.machine ?? "local"}`;
  }

  // One reader (the bar's copy) feeds every copy through shared state.
  async poll(cx) {
    if (this.busy || window()?.visible === false) return;
    this.busy = true;
    const space = activeSpace();
    const machine = space?.machine ?? null;
    try {
      const stats = await readStats(machine, space?.folder || "");
      const all = { ...(shared(STATS) ?? {}), [machine ?? "local"]: { ...stats, machine } };
      setShared(STATS, all);
      this.error = null;
      this.alert(machine, stats);
    } catch (e) {
      this.error = String(e.message ?? e);
    } finally {
      this.busy = false;
      cx.notify();
    }
  }

  // A toast when it gets worse, not on every poll.
  alert(machine, stats) {
    const { level, reasons } = levelOf(stats);
    const rank = { ok: 0, warn: 1, critical: 2 };
    if (rank[level] > rank[this.lastLevel]) {
      const heavy = stats.projects.slice(0, 3).map((p) => `${p.label} (${mb(p.rss)}, ${who(p.owner)})`).join(", ");
      notify({
        title: `${machine ?? "This Mac"} is ${level === "critical" ? "almost out of room" : "getting full"}`,
        body: `${reasons.join(", ")}. Close a project you don't need${heavy ? `: ${heavy}` : ""}. Click the usage in the top bar.`,
        level: level === "critical" ? "error" : "warning",
      });
    }
    this.lastLevel = level;
  }

  stats() {
    return shared(STATS)?.[this.key()] ?? null;
  }

  async close(p, cx) {
    const machine = activeSpace()?.machine ?? null;
    this.confirm = null;
    this.closing.add(p.pid);
    cx.notify();
    try {
      await closeProject(machine, p);
    } catch (e) {
      this.error = String(e.message ?? e);
    }
    this.closing.delete(p.pid);
    const s = this.stats();
    if (s) {
      const all = { ...(shared(STATS) ?? {}) };
      all[this.key()] = { ...s, projects: s.projects.filter((q) => q.pid !== p.pid) };
      setShared(STATS, all);
    }
    cx.notify();
  }

  // ---- the top bar

  meter(t, label, value, level) {
    return h_flex().gap(4).items_center()
      .child(div().text_color(t.dim).child(label))
      .child(div().text_color(COLORS[level]).child(value));
  }

  bar(t) {
    const s = this.stats();
    const space = activeSpace();
    const name = (space?.machine ?? "this mac").toUpperCase();
    const { level } = levelOf(s);
    const disk = s ? fullest(s.disks)[0] : null;
    const memLevel = !s || s.memUsed == null ? "ok" : s.pressure >= 4 || s.memUsed >= 92 ? "critical" : s.pressure >= 2 || s.memUsed >= 80 ? "warn" : "ok";
    const diskLevel = !disk ? "ok" : disk.free < 5e9 ? "critical" : disk.free < 15e9 ? "warn" : "ok";
    const cpuLevel = !s ? "ok" : s.cpu >= 90 ? "warn" : "ok";
    return h_flex().id("bev-host").size_full().px(10).gap(10).items_center().bg(t.chrome).border_b(1).border_color(t.surface)
      .font_family(MONO).text_size(10.5).cursor_pointer().hover((el) => el.bg(t.hover))
      .tooltip(s ? `${space?.machine ?? "This Mac"}: click for running projects` : this.error ?? "Reading usage…")
      .on_click(() => openOverlay({ mod: "bev-host", kind: "popup", frame: "none", width: 420, height: 460, props: { popup: true } }))
      .child(div().size(7).flex_none().rounded(4).bg(s ? COLORS[level] : t.dim))
      .child(div().truncate().max_w(110).font_bold().text_color(t.muted).child(name))
      .when(Boolean(s), (el) => el
        .child(this.meter(t, "CPU", `${s.cpu}%`, cpuLevel))
        .child(this.meter(t, "RAM", s.memUsed == null ? "?" : `${s.memUsed}%`, memLevel))
        .when(Boolean(disk), (el) => el.child(this.meter(t, "DISK", `${gb(disk.free)}G`, diskLevel))))
      .when(!s && Boolean(this.error), (el) => el.child(div().truncate().text_color(t.dim).child("usage unavailable")));
  }

  // ---- the popup

  gauge(t, label, used, detail, level) {
    const pct = Math.max(0, Math.min(100, used));
    return v_flex().gap(4)
      .child(h_flex().items_center().text_size(11)
        .child(div().w(46).text_color(t.dim).child(label))
        .child(div().flex_1().text_color(t.muted).child(detail))
        .child(div().text_color(COLORS[level]).child(`${Math.round(pct)}%`)))
      .child(div().h(5).w_full().rounded(3).bg(t.surface)
        .child(div().h_full().w(`${pct}%`).rounded(3).bg(COLORS[level])));
  }

  row(t, p) {
    const busy = this.closing.has(p.pid);
    const asking = this.confirm === p.pid;
    const folder = p.folder && p.folder !== "/" ? p.folder.split("/").filter(Boolean).slice(-2).join("/") : null;
    const button = h_flex().id(`close-${p.pid}`).h(24).px(9).flex_none().items_center().rounded(6).text_size(11)
      .cursor_pointer().border(1)
      .when(asking, (el) => el.bg(COLORS.critical).border_color(COLORS.critical).text_color("#111111"))
      .when(!asking, (el) => el.border_color(t.border).text_color(t.muted).hover((s) => s.border_color(COLORS.critical).text_color(COLORS.critical)))
      .when(busy, (el) => el.opacity(0.5))
      .tooltip(asking ? "Click again to close it" : `Close ${p.label}${p.owner && p.owner !== "owner" ? ` (${p.owner}'s)` : ""}`)
      .on_click((_e, cx) => {
        if (busy) return;
        if (asking) cx.spawn((cx) => this.close(p, cx));
        else { this.confirm = p.pid; cx.notify(); }
      })
      .child(busy ? "Closing…" : asking ? "Sure?" : "Close");
    return h_flex().px(12).py(8).gap(10).items_center().border_b(1).border_color(t.surface)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().gap(6).items_center()
          .child(div().truncate().text_size(12).text_color(t.foreground).child(p.label))
          .child(div().px(5).rounded(4).bg(t.surface).text_size(10).text_color(p.owner && p.owner !== "owner" ? COLORS.warn : t.dim).child(who(p.owner))))
        .child(div().truncate().text_size(10.5).text_color(t.dim)
          .child([mb(p.rss), `CPU ${Math.round(p.cpu)}%`, p.elapsed, folder].filter(Boolean).join(" · "))))
      .child(button);
  }

  details(t) {
    const s = this.stats();
    const space = activeSpace();
    const name = space?.machine ?? "This Mac";
    if (!s) {
      return v_flex().size_full().p(16).bg(t.popover).rounded(10).border(1).border_color(t.border)
        .child(div().text_size(12).text_color(t.dim).child(this.error ?? `Reading ${name}…`));
    }
    const { level, reasons } = levelOf(s);
    const memLevel = s.pressure >= 4 || s.memUsed >= 92 ? "critical" : s.pressure >= 2 || s.memUsed >= 80 ? "warn" : "ok";
    const headline = level === "ok" ? "Plenty of room" : `${reasons.join(", ")}: close what you don't need`;
    return v_flex().size_full().bg(t.popover).rounded(10).border(1).border_color(t.border).overflow_hidden().font_family(MONO)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(h_flex().px(14).pt(12).pb(8).gap(8).items_center()
        .child(div().size(8).rounded(4).bg(COLORS[level]))
        .child(div().flex_1().truncate().font_bold().text_size(12.5).text_color(t.foreground).child(name))
        .child(div().text_size(10.5).text_color(t.dim).child(`${s.ncpu} cores · ${gb(s.mem)} GB`)))
      .child(div().px(14).pb(10).text_size(11).text_color(COLORS[level]).child(headline))
      .child(v_flex().px(14).pb(12).gap(10)
        .child(this.gauge(t, "CPU", s.cpu, `${s.ncpu} cores`, s.cpu >= 90 ? "warn" : "ok"))
        .child(this.gauge(t, "RAM", s.memUsed ?? 0, `${gb((s.mem * (s.memUsed ?? 0)) / 100)} of ${gb(s.mem)} GB${s.swapMB > 1024 ? ` · swap ${gb(s.swapMB * 1e6)} GB` : ""}`, memLevel))
        .children(fullest(s.disks).map((d) => this.gauge(t, "DISK", 100 - (d.free / d.total) * 100,
          `${d.mount} · ${gb(d.free)} GB free`, d.free < 5e9 ? "critical" : d.free < 15e9 ? "warn" : "ok"))))
      .child(div().px(14).py(6).bg(t.surface).text_size(10.5).text_color(t.dim).child(`RUNNING PROJECTS (${s.projects.length})`))
      .child(v_flex().id("bev-host-projects").flex_1().overflow_y_scroll()
        .children(s.projects.length
          ? s.projects.map((p) => this.row(t, p))
          : [div().p(14).text_size(11).text_color(t.dim).child("Nothing heavy running.")]))
      .when(Boolean(this.error), (el) => el.child(div().px(14).py(6).text_size(10.5).text_color(COLORS.critical).child(this.error)));
  }

  render() {
    const t = theme();
    return this.popup ? this.details(t) : this.bar(t);
  }
}
