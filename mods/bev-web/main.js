// The Web panel: a page as a phone, tablet or desktop, rendered by a headless
// Chrome on the active space's machine and shown here as frames (Herdr has no
// web view). Clicks, scrolls and keys go back over the DevTools protocol.
import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, appHome, shared, nextCommand, props, layout, spaces, exec } from "herdr";
import { writeFile } from "fs/promises";
import { Buffer } from "buffer";
import { randomUUID } from "crypto";
import { Browser, stopBrowser } from "./chrome.js";
import { reachable, openInBrowser } from "./browser.js";

const ICONS = "mods/bev-web/icons";
// Frames rotate through files in another mod's folder, as in herdr-sim: a
// write inside this mod's folder would reload it, and a changed image is
// blank for a moment, so each new frame goes under the one on show.
const RING = 8;
const RELOAD_MS = 200;
const FRAME_MS = 50;
const frameFiles = (set) => Array.from({ length: RING }, (_, i) => `mods/bev-web-screen/${set}-${i}.jpg`);

const DEVICES = [
  { id: "phone", label: "Phone", icon: "smartphone", width: 390, height: 844, scale: 3, mobile: true },
  { id: "tablet", label: "Tablet", icon: "tablet", width: 820, height: 1180, scale: 2, mobile: true },
  { id: "desktop", label: "Desktop", icon: "monitor", width: 1280, height: 800, scale: 1, mobile: false },
];

// Ports a dev server might be on, listed from the machine's listening sockets.
// Chrome, Herdr and system services are left out.
const SERVERS = `lsof -nP -iTCP -sTCP:LISTEN -a -u "$(id -u)" -F cn 2>/dev/null`;
const NOT_SERVERS = /^(Google|Chrome|Chromium|Microsoft|Brave|herdr|ssh|ControlCe|rapportd|Spotify|Dropbox|Code|Cursor|Electron|figma|Discord|Slack|com\.apple)/i;

const HEADER = 34;
const TOOLBAR = 30;
const PAD = 10;
const BEZEL = 10;
const LINE = 20;
// Chrome's key modifiers: Alt 1, Ctrl 2, Meta 4, Shift 8.
const modifiers = (m) => (m.alt ? 1 : 0) | (m.control ? 2 : 0) | (m.platform ? 4 : 0) | (m.shift ? 8 : 0);
const SPECIAL_KEYS = {
  enter: ["Enter", 13, "\r"], backspace: ["Backspace", 8], tab: ["Tab", 9], escape: ["Escape", 27],
  delete: ["Delete", 46], left: ["ArrowLeft", 37], up: ["ArrowUp", 38], right: ["ArrowRight", 39],
  down: ["ArrowDown", 40], home: ["Home", 36], end: ["End", 35], pageup: ["PageUp", 33], pagedown: ["PageDown", 34],
};

const panes = (globalThis.__bevWebPanes ??= new Set());
function claimPaneSlot() {
  for (let i = 1; ; i++) {
    if (!panes.has(`pane-${i}`)) {
      panes.add(`pane-${i}`);
      return `pane-${i}`;
    }
  }
}

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

const activeMachine = () => spaces().find((s) => s.active)?.machine ?? null;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function fraction(e) {
  const p = e.local_position;
  const b = e.bounds;
  return p && b ? { x: clamp(p.x / b.width, 0, 1), y: clamp(p.y / b.height, 0, 1) } : null;
}

// "8080", ":8080", "localhost:3000/app", "example.com" -> a URL.
function toUrl(text) {
  const s = text.trim();
  if (!s) return null;
  if (/^:?\d{2,5}(\/.*)?$/.test(s)) return `http://localhost:${s.replace(/^:/, "")}`;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) || s.startsWith("about:")) return s;
  return `http://${s}`;
}

// This computer's id, so each friend's Web panel has its own browser profile.
function clientId() {
  let id = null;
  try { id = localStorage.getItem("bev-web.client"); } catch {}
  if (!id) {
    id = randomUUID().slice(0, 8);
    try { localStorage.setItem("bev-web.client", id); } catch {}
  }
  return id;
}

export default class WebPanel extends View {
  init(_props, cx) {
    this.view = props()?.frames ?? claimPaneSlot();
    this.frames = frameFiles(this.view);
    this.stack = this.frames.map((_, i) => i);
    this.next = 0;
    this.due = 0;
    this.profile = `${clientId()}-${this.view}`;
    this.device = DEVICES.find((d) => d.id === localStorage.getItem("bev-web.device")) ?? DEVICES[0];
    this.css = { width: this.device.width, height: this.device.height };
    this.aspect = this.device.width / this.device.height;
    this.size = { width: 360, height: 720 };
    this.phase = { kind: "idle" };
    this.browser = null;
    this.machine = activeMachine();
    this.url = this.savedUrl(this.machine);
    this.current = null;
    this.servers = [];
    this.serversAt = 0;
    this.streaming = false;
    this.pressed = false;
    this.lastMove = 0;
    this.lastOpen = shared("bev-web.open")?.at ?? 0;
    this.closed = false;
    this.focus = cx.focus_handle();
    this.typing = false;
    this.input = InputState.new({ placeholder: "localhost:8080, a port, or a URL", value: this.url ?? "" });
    this.input.on("submit", (_e, cx) => { this.go(this.input.value(), cx); this.focus.focus(); });
    this.input.on("focus", () => { this.typing = true; });
    this.input.on("blur", () => { this.typing = false; });
    cx.spawn((cx) => this.run(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        if ((await nextCommand()) === "focus") this.focus.focus();
        cx.notify();
      }
    });
  }

  async close() {
    this.closed = true;
    panes.delete(this.view);
    await this.shutdown();
  }

  savedUrl(machine) {
    try { return localStorage.getItem(`bev-web.url:${machine ?? "local"}`); } catch { return null; }
  }

  saveUrl(machine, url) {
    try { localStorage.setItem(`bev-web.url:${machine ?? "local"}`, url); } catch {}
  }

  // The panel's copy keeps running while the panel shows something else.
  hidden() {
    if (this.view !== "panel") return false;
    const root = layout();
    const panel = findNode(root, "panel");
    return !panel || panel.hidden || findNode(root, "panel-body")?.active !== "web";
  }

  set(phase, cx) {
    this.phase = phase;
    cx.notify();
  }

  async shutdown() {
    const browser = this.browser;
    this.browser = null;
    this.streaming = false;
    if (!browser) return;
    browser.close();
    await stopBrowser(browser.machine, browser.profile, browser.remotePort);
  }

  go(text, cx) {
    const url = toUrl(text);
    if (!url) return;
    this.url = url;
    this.saveUrl(this.machine, url);
    this.input.set_value(url);
    if (this.browser) this.browser.send("Page.navigate", { url }).catch(() => {});
    cx.notify();
  }

  async applyDevice() {
    const d = this.device;
    const b = this.browser;
    await b.send("Emulation.setDeviceMetricsOverride", { width: d.width, height: d.height, deviceScaleFactor: d.scale, mobile: d.mobile });
    await b.send("Emulation.setTouchEmulationEnabled", { enabled: d.mobile, maxTouchPoints: d.mobile ? 5 : 0 });
    await b.send("Emulation.setEmitTouchEventsForMouse", { enabled: d.mobile, configuration: d.mobile ? "mobile" : "desktop" });
    this.css = { width: d.width, height: d.height };
    this.aspect = d.width / d.height;
  }

  async startScreencast() {
    const d = this.device;
    // About two screen pixels per CSS pixel on show, capped for the network.
    const scale = Math.min(2, 1600 / Math.max(d.width, d.height));
    await this.browser.send("Page.startScreencast", {
      format: "jpeg", quality: 70, everyNthFrame: 1,
      maxWidth: Math.round(d.width * scale), maxHeight: Math.round(d.height * scale),
    });
    this.streaming = true;
  }

  async stopScreencast() {
    this.streaming = false;
    await this.browser?.send("Page.stopScreencast").catch(() => {});
  }

  async pickDevice(device, cx) {
    this.device = device;
    try { localStorage.setItem("bev-web.device", device.id); } catch {}
    cx.notify();
    if (!this.browser) return;
    await this.stopScreencast();
    await this.applyDevice().catch(() => {});
    await this.startScreencast().catch(() => {});
  }

  async history(step) {
    const b = this.browser;
    if (!b) return;
    const h = await b.send("Page.getNavigationHistory").catch(() => null);
    const entry = h?.entries?.[h.currentIndex + step];
    if (entry) await b.send("Page.navigateToHistoryEntry", { entryId: entry.id }).catch(() => {});
  }

  async openHere(cx) {
    const url = this.current ?? this.url;
    if (!url || url.startsWith("about:")) return;
    try {
      await openInBrowser(await reachable(this.machine, url));
    } catch (e) {
      this.set({ kind: "error", message: String(e.message ?? e) }, cx);
    }
  }

  async refreshServers() {
    if (Date.now() - this.serversAt < 5000) return;
    this.serversAt = Date.now();
    const r = await exec("sh", ["-c", SERVERS], { on: this.machine, timeout: 8000 }).catch(() => null);
    if (!r) return;
    const found = new Map();
    let command = "";
    for (const line of r.stdout.split("\n")) {
      if (line.startsWith("c")) command = line.slice(1);
      else if (line.startsWith("n")) {
        const port = Number(/:(\d+)$/.exec(line)?.[1]);
        if (port && !NOT_SERVERS.test(command) && port !== this.browser?.remotePort && !found.has(port)) found.set(port, command);
      }
    }
    this.servers = [...found].map(([port, command]) => ({ port, command })).sort((a, b) => a.port - b.port).slice(0, 8);
  }

  onEvent(msg, cx) {
    if (msg.method === "Page.screencastFrame") {
      const { data, sessionId, metadata } = msg.params;
      this.browser?.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
      const now = Date.now();
      if (now < this.due) return;
      this.due = Math.max(this.due, now - FRAME_MS) + FRAME_MS;
      if (metadata?.deviceWidth) this.css = { width: metadata.deviceWidth, height: metadata.deviceHeight };
      const slot = this.next;
      this.next = (slot + 1) % RING;
      writeFile(`${appHome()}/${this.frames[slot]}`, Buffer.from(data, "base64")).then(() => {
        if (this.phase.kind !== "live") this.phase = { kind: "live" };
        cx.timer.after(RELOAD_MS, (cx) => {
          this.stack = [...this.stack.filter((i) => i !== slot), slot];
          cx.notify();
        });
      }).catch(() => {});
    } else if (msg.method === "Page.frameNavigated" && !msg.params.frame.parentId) {
      this.current = msg.params.frame.url;
      if (!this.typing && this.current && !this.current.startsWith("about:")) this.input.set_value(this.current);
      cx.notify();
    }
  }

  async run(cx) {
    while (!this.closed) {
      try {
        const machine = activeMachine();
        if (machine !== this.machine) {
          await this.shutdown();
          this.machine = machine;
          this.url = this.savedUrl(machine);
          this.input.set_value(this.url ?? "");
        }
        // A Ctrl/Cmd-click on a localhost link (link.js) loads here too.
        const opened = shared("bev-web.open");
        if (opened && opened.at > this.lastOpen) {
          this.lastOpen = opened.at;
          if (opened.machine === machine) this.go(opened.url, cx);
        }
        if (this.hidden()) {
          if (this.streaming) await this.stopScreencast();
          await cx.sleep(500);
          continue;
        }
        await this.refreshServers();
        if (!this.url) {
          this.set({ kind: "idle" }, cx);
          await cx.sleep(1000);
          continue;
        }
        if (!this.browser || this.browser.closed) {
          this.browser = null;
          this.set({ kind: "starting" }, cx);
          const browser = await Browser.start(machine, this.profile);
          this.browser = browser;
          cx.spawn((cx) => browser.pump((msg) => this.onEvent(msg, cx)));
          await browser.send("Page.enable");
          await this.applyDevice();
          await browser.send("Page.navigate", { url: this.url });
        }
        if (!this.streaming) await this.startScreencast();
        await cx.sleep(1000);
      } catch (e) {
        if (this.closed) return;
        const message = String(e.message ?? e);
        await this.shutdown();
        this.set({ kind: "error", message: /cannot run sh|program not found/i.test(message) && !this.machine
          ? "The Web panel runs pages on a Mac. Open a space on the Mac to preview its web servers."
          : message }, cx);
        await cx.sleep(5000);
      }
    }
  }

  // ---- input

  point(p) {
    return { x: p.x * this.css.width, y: p.y * this.css.height };
  }

  mouse(type, p, extra = {}) {
    if (!this.browser || !p) return;
    const { x, y } = this.point(p);
    this.browser.send("Input.dispatchMouseEvent", { type, x, y, ...extra }).catch(() => {});
  }

  keyDown(e, cx) {
    const b = this.browser;
    if (!b || e.modifiers.platform) return;
    const mods = modifiers(e.modifiers);
    const special = SPECIAL_KEYS[e.key];
    if (special) {
      cx.stop_propagation();
      const [key, code, text] = special;
      b.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key, code: key, windowsVirtualKeyCode: code, modifiers: mods, ...(text ? { text } : {}) }).catch(() => {});
      b.send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: code, modifiers: mods }).catch(() => {});
      return;
    }
    const ch = e.key_char ?? (e.key === "space" ? " " : null);
    if (!ch) return;
    cx.stop_propagation();
    if (e.modifiers.control || e.modifiers.alt) {
      const vk = ch.toUpperCase().charCodeAt(0);
      b.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: ch, windowsVirtualKeyCode: vk, modifiers: mods }).catch(() => {});
      b.send("Input.dispatchKeyEvent", { type: "keyUp", key: ch, windowsVirtualKeyCode: vk, modifiers: mods }).catch(() => {});
    } else {
      b.send("Input.dispatchKeyEvent", { type: "keyDown", key: ch, text: ch, unmodifiedText: ch, modifiers: mods }).catch(() => {});
      b.send("Input.dispatchKeyEvent", { type: "keyUp", key: ch, modifiers: mods }).catch(() => {});
    }
  }

  // ---- drawing

  tool(t, id, icon, tip, enabled, action) {
    return h_flex().id(`web-${id}`).size(TOOLBAR - 4).flex_none().items_center().justify_center().rounded(6)
      .text_color(enabled ? t.muted : t.dim).tooltip(tip)
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => action(cx)))
      .when(!enabled, (el) => el.opacity(0.5))
      .child(svg(`${ICONS}/${icon}.svg`).size(14));
  }

  header(t) {
    const live = Boolean(this.browser);
    return h_flex().h(HEADER).flex_none().gap(4).items_center()
      .child(this.tool(t, "back", "arrow-left", "Back", live, (cx) => cx.spawn(() => this.history(-1))))
      .child(this.tool(t, "forward", "arrow-right", "Forward", live, (cx) => cx.spawn(() => this.history(1))))
      .child(this.tool(t, "reload", "rotate-cw", "Reload", live, () => this.browser?.send("Page.reload", {}).catch(() => {})))
      .child(h_flex().flex_1().min_w(0).h(HEADER - 6).px(8).gap(6).items_center().rounded(8)
        .border(1).border_color(t.border).bg(t.surface)
        .child(svg(`${ICONS}/globe.svg`).size(13).flex_none().text_color(this.phase.kind === "live" ? t.ansi2 : t.dim))
        .child(Input.new(this.input).flex_1().h_full().bg("#00000000").text_size(12).text_color(t.foreground)))
      .child(this.tool(t, "open", "external-link", this.machine ? "Open in your own browser (through a tunnel)" : "Open in your browser",
        Boolean(this.current ?? this.url), (cx) => cx.spawn((cx) => this.openHere(cx))))
      .child(this.tool(t, "close", "power", "Close the page and its browser (frees its memory)", live, (cx) => cx.spawn(async (cx) => {
        await this.shutdown();
        this.url = null;
        this.current = null;
        this.input.set_value("");
        this.set({ kind: "idle" }, cx);
      })));
  }

  toolbar(t) {
    const chip = (id, label, selected, tip, action) => h_flex().id(id).h(TOOLBAR - 6).px(8).gap(5).flex_none().items_center().rounded(6)
      .text_size(11).cursor_pointer().tooltip(tip)
      .text_color(selected ? t.foreground : t.muted).when(selected, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => action(cx));
    return h_flex().h(TOOLBAR).flex_none().gap(4).items_center().overflow_hidden()
      .children(DEVICES.map((d) => chip(`web-device-${d.id}`, d.label, d.id === this.device.id, `${d.label}: ${d.width}×${d.height}`,
        (cx) => cx.spawn((cx) => this.pickDevice(d, cx)))
        .child(svg(`${ICONS}/${d.icon}.svg`).size(12)).child(d.label)))
      .child(div().w(1).h(14).mx(2).flex_none().bg(t.border))
      .children(this.servers.map((s) => chip(`web-server-${s.port}`, s.port, this.url === `http://localhost:${s.port}`,
        `${s.command} on port ${s.port}${this.machine ? ` (${this.machine})` : ""}`, (cx) => this.go(String(s.port), cx))
        .child(div().text_color(t.ansi2).child(`:${s.port}`)).child(div().text_color(t.dim).truncate().max_w(60).child(s.command))));
  }

  note() {
    switch (this.phase.kind) {
      case "live": return null;
      case "starting": return `Starting a browser${this.machine ? ` on ${this.machine}` : ""}…`;
      case "error": return this.phase.message;
      default: return this.servers.length
        ? "Type a URL or a port above, or pick a running server."
        : `Run a web project${this.machine ? ` on ${this.machine}` : ""} (Flutter: flutter run -d web-server --web-port 8080), then type its port above.`;
    }
  }

  screen(w, h, radius) {
    return div().id("web-screen").relative().w(w).h(h).rounded(radius).overflow_hidden().bg("#ffffff")
      .children(this.stack.map((i) => image(this.frames[i]).absolute().top(0).left(0).w(w).h(h)))
      .on_mouse_down("left", (e) => {
        this.focus.focus();
        this.pressed = true;
        this.mouse("mousePressed", fraction(e), { button: "left", buttons: 1, clickCount: 1 });
      })
      .on_mouse_move((e) => {
        const now = Date.now();
        if (!this.pressed && now - this.lastMove < 60) return;
        this.lastMove = now;
        this.mouse("mouseMoved", fraction(e), this.pressed ? { button: "left", buttons: 1 } : { button: "none", buttons: 0 });
      })
      .on_mouse_up("left", (e) => {
        if (!this.pressed) return;
        this.pressed = false;
        this.mouse("mouseReleased", fraction(e), { button: "left", buttons: 0, clickCount: 1 });
      })
      .on_hover((hovered) => {
        if (!hovered && this.pressed) {
          this.pressed = false;
          this.mouse("mouseReleased", { x: 0, y: 0 }, { button: "left", buttons: 0, clickCount: 1 });
        }
      })
      .on_scroll_wheel((e) => {
        const d = e.delta_lines ? { x: e.delta_lines.x * LINE, y: e.delta_lines.y * LINE } : e.delta;
        this.mouse("mouseWheel", fraction(e), { deltaX: -d.x, deltaY: -d.y });
      });
  }

  render() {
    const t = theme();
    const note = this.note();
    const framed = this.device.mobile;
    const bezel = framed ? BEZEL : 0;
    const maxH = this.size.height - HEADER - TOOLBAR - 4 * PAD - 2 * bezel - 2;
    const maxW = this.size.width - 2 * PAD - 2 * bezel - 2;
    const screenH = Math.max(120, Math.min(maxH, maxW / this.aspect));
    const screenW = Math.round(screenH * this.aspect);
    const radius = framed ? Math.round(screenW * (this.device.id === "phone" ? 0.13 : 0.05)) : 6;
    const screen = note == null
      ? this.screen(screenW, screenH, radius)
      : v_flex().w(screenW).h(screenH).rounded(radius).bg("#000000").items_center().justify_center().p(20)
          .child(div().text_size(12).text_color(t.dim).text_center().child(note));
    return v_flex().id("bev-web").relative().size_full().p(PAD).gap(PAD / 2)
      .track_focus(this.focus)
      .on_key_down((e, cx) => this.keyDown(e, cx))
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      .child(this.header(t))
      .child(this.toolbar(t))
      .child(v_flex().flex_1().items_center().justify_center()
        .child(framed
          ? div().p(bezel).rounded(radius + bezel).bg("#1c1c1e").border(1).border_color("#3a3a3c").child(screen)
          : div().rounded(radius + 1).border(1).border_color(t.border).child(screen)));
  }
}
