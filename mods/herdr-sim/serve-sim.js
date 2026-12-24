import { exec } from "herdr";
import { WebSocket } from "websocket";
import { tunnel } from "./tunnel.js";
import { DETACH } from "./android.js";

// For a viewer on another computer, sim-shrink (beside this file, compiled on
// the simulator's Mac on first use) re-serves the stream smaller: full frames
// are ~180 KB, too much for Wi-Fi through an SSH tunnel. Long edge 1000 px,
// JPEG quality 0.55, at most 24 fps: ~35 KB a frame.
const SHRINK = [
  DETACH,
  'src="$HOME/.config/herdr-app/mods/herdr-sim/sim-shrink.swift"',
  '[ -f "$src" ] || { echo "no $src there: install BEV on that machine" >&2; exit 2; }',
  'port="$3"; dir="${TMPDIR:-/tmp}/bev-sim"; mkdir -p "$dir"',
  // A shrinker on this port for another device (helpers reuse ports) goes.
  'if nc -z 127.0.0.1 "$port" 2>/dev/null; then',
  '  [ "$(cat "$dir/$port.src" 2>/dev/null)" = "$1 $2" ] && exit 0',
  '  pkill -f "sim-shrink-[0-9a-f]* [0-9]* [^ ]* $port " ; sleep 0.3',
  'fi',
  'bin="$dir/sim-shrink-$(shasum "$src" | cut -c1-12)"',
  'if [ ! -x "$bin" ]; then',
  '  xcrun swiftc -O "$src" -o "$bin.$$" 2>"$dir/build.log" && mv "$bin.$$" "$bin" || { tail -3 "$dir/build.log" >&2; exit 3; }',
  'fi',
  'echo "$1 $2" > "$dir/$port.src"',
  'detach "$bin" "$1" "$2" "$port" 1000 0.55 24',
  'i=0; while [ $i -lt 50 ]; do nc -z 127.0.0.1 "$port" 2>/dev/null && exit 0; sleep 0.1; i=$((i+1)); done',
  'echo "the stream shrinker did not start" >&2; exit 4',
].join("\n");

const shrinkPort = (helperPort) => 26000 + (helperPort % 1000);

async function startShrink(helperPort, path, on) {
  const port = shrinkPort(helperPort);
  const r = await exec("sh", ["-c", SHRINK, "sh", String(helperPort), path, String(port)], { on, timeout: 120000 });
  if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").pop() || "the stream shrinker didn't start");
  return port;
}

// Run through an interactive login shell so npx resolves the same node the
// person's terminals do; the login-only PATH can point at a different one.
// On Xcode 27 serve-sim types through a Device Hub bridge that drops keys
// unless Device Hub is the frontmost app; without it, keys take the same
// path as touches.
const SERVE_SIM = "SERVE_SIM_DISABLE_DEVICE_HUB_KEYBOARD=1 exec \"${SHELL:-/bin/zsh}\" -lic 'npx --yes serve-sim@0.1.49 \"$@\"' serve-sim \"$@\"";

// The helper's /ws input protocol: one tag byte, then a JSON body.
const TAG = { touch: 0x03, button: 0x04, key: 0x06, rotate: 0x07, scroll: 0x0b, keyboard: 0x0c };
// Simulator.app's Rotate Left order.
const ROTATE = {
  portrait: "landscape_left",
  landscape_left: "portrait_upside_down",
  portrait_upside_down: "landscape_right",
  landscape_right: "portrait",
};
// A touch that starts in the bottom 7% is tagged as the home-indicator edge,
// so iOS reads a swipe up from there as going home (serve-sim's own band).
const HOME_BAND = 0.93;
const EDGE_BOTTOM = 3;
export const touchEdge = (p) => (p.y >= HOME_BAND ? EDGE_BOTTOM : 0);

// gpui key names -> USB HID keyboard usages, as Maestro maps KeyboardEvent.code.
const USAGES = {
  enter: 40, escape: 41, backspace: 42, tab: 43, space: 44,
  "-": 45, "=": 46, "[": 47, "]": 48, "\\": 49, ";": 51, "'": 52, "`": 53, ",": 54, ".": 55, "/": 56,
  home: 74, pageup: 75, delete: 76, end: 77, pagedown: 78, right: 79, left: 80, down: 81, up: 82,
};
for (let i = 0; i < 26; i++) USAGES[String.fromCharCode(97 + i)] = 4 + i;
for (let i = 0; i < 10; i++) USAGES["1234567890"[i]] = 30 + i;
for (let i = 1; i <= 12; i++) USAGES[`f${i}`] = 57 + i;
// A shifted symbol is its unshifted key with Shift held.
const UNSHIFTED = {
  "!": "1", "@": "2", "#": "3", $: "4", "%": "5", "^": "6", "&": "7", "*": "8", "(": "9", ")": "0",
  _: "-", "+": "=", "{": "[", "}": "]", "|": "\\", ":": ";", '"': "'", "~": "`", "<": ",", ">": ".", "?": "/",
};
const MODIFIERS = [["control", 224], ["shift", 225], ["alt", 226]];

// `on`: the machine the simulator lives on (a space's machine), null for this one.
// The first run downloads serve-sim, hence the long timeout.
export async function serveSim(args, on = null) {
  const r = await exec("sh", ["-c", SERVE_SIM, "sh", ...args], { on, timeout: 180000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || "serve-sim failed");
  return r.stdout.trim().split("\n").findLast((line) => line.startsWith("{")) ?? "{}";
}

export async function startHelper(device) {
  const on = device.machine;
  // `--list` reports every running helper whatever udid it gets, as one
  // object or as `streams`, so find this device's ourselves.
  const listed = JSON.parse(await serveSim(["--list", "-q", device.id], on));
  const running = listed.running ? (listed.streams ?? [listed]).find((s) => s.device === device.id) : null;
  const helper = running ?? JSON.parse(await serveSim(["--detach", "-q", device.id], on));
  // The helper listens on its machine's localhost; from another computer the
  // stream and input go through a tunnel to it.
  const url = new URL(helper.streamUrl);
  const remotePort = Number(url.port);
  const { host, port } = await tunnel(on, remotePort);
  // Input and config live beside the stream: http://host:port/helper/<udid>.
  const base = `http://${host}:${port}${url.pathname.replace(/\/stream\.mjpeg$/, "")}`;
  const session = { device, machine: on, remotePort, host, port, path: url.pathname, base, owned: !running, input: new Input(base) };
  if (!on) return session;
  // From another computer the frames come through sim-shrink; input stays direct.
  const shrinkRemote = await startShrink(remotePort, url.pathname, on);
  const shrunk = await tunnel(on, shrinkRemote);
  return { ...session, shrinkRemote, port: shrunk.port, path: "/stream.mjpeg" };
}

// HID usages for a gpui key event: null for keys the device has no use for
// and for cmd chords, which stay Herdr's.
export function keyUsages(event) {
  if (event.modifiers.platform) return null;
  let key = event.key;
  let shift = event.modifiers.shift;
  if (UNSHIFTED[key]) [key, shift] = [UNSHIFTED[key], true];
  if (/^[A-Z]$/.test(key)) [key, shift] = [key.toLowerCase(), true];
  const usage = USAGES[key];
  if (!usage) return null;
  const held = { ...event.modifiers, shift };
  return { usage, modifiers: MODIFIERS.filter(([name]) => held[name]).map(([, usage]) => usage) };
}

// No TextEncoder here; every body is ASCII (numbers and fixed names).
function frame(tag, body) {
  const json = body === undefined ? "" : JSON.stringify(body);
  const bytes = new Uint8Array(json.length + 1);
  bytes[0] = tag;
  for (let i = 0; i < json.length; i++) bytes[i + 1] = json.charCodeAt(i);
  return bytes;
}

// One /ws connection per helper. Points are normalized 0..1 of the screen.
export class Input {
  constructor(base) {
    this.base = base;
    this.socket = null;
    this.closed = false;
    this.queue = Promise.resolve();
    this.send(null);
  }

  // Writes go out one at a time, in order; a dropped socket reconnects once.
  // Input is fire-and-forget, so a failure is logged rather than thrown.
  send(tag, body) {
    this.queue = this.queue
      .then(() => this.write(tag == null ? null : frame(tag, body), true))
      .catch((e) => console.log(`serve-sim input: ${e.message ?? e}`));
    return this.queue;
  }

  async write(bytes, retry) {
    if (this.closed) return;
    try {
      if (!this.socket) {
        const socket = await WebSocket.connect(`${this.base.replace(/^http/, "ws")}/ws`);
        if (this.closed) return void socket.close();
        this.socket = socket;
      }
      if (bytes) await this.socket.write(bytes);
    } catch (e) {
      this.socket = null;
      if (!retry) throw e;
      await this.write(bytes, false);
    }
  }

  close() {
    this.closed = true;
    this.socket?.close();
    this.socket = null;
  }

  // A gesture keeps the edge its first touch had.
  touch(type, p, edge = 0) {
    return this.send(TAG.touch, edge ? { type, x: p.x, y: p.y, edge } : { type, x: p.x, y: p.y });
  }

  button(button) {
    return this.send(TAG.button, { button });
  }

  hid(page, usage) {
    return this.send(TAG.button, { button: "hid", page, usage, phase: "press" });
  }

  key(type, usage) {
    return this.send(TAG.key, { type, usage });
  }

  // dx, dy: a fraction of the screen; positive scrolls toward what is below / right.
  scroll(dx, dy, p) {
    return this.send(TAG.scroll, { dx, dy, x: p.x, y: p.y });
  }

  softwareKeyboard() {
    return this.send(TAG.keyboard);
  }

  async rotate() {
    const config = await (await fetch(`${this.base}/config`)).json();
    return this.send(TAG.rotate, { orientation: ROTATE[config.orientation] ?? "portrait" });
  }
}
