import { exec, appHome } from "herdr";

export const SDK = 'sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"';

// Starts a program in its own session, so it outlives the exec that started
// it: herdr-core ends an exec's whole process group, nohup included.
// herdr-core ends whatever still carries the exec's HC_SCOPE when the exec
// returns, setsid or not, so the program starts without it.
export const DETACH = `detach() {
  set -- env -u HC_SCOPE -u HC_SESSION "$@"
  if command -v setsid >/dev/null 2>&1; then setsid "$@" </dev/null >/dev/null 2>&1 &
  else perl -MPOSIX -e 'fork and exit; POSIX::setsid(); fork and exit; open STDIN, "</dev/null"; open STDOUT, ">/dev/null"; open STDERR, ">&STDOUT"; exec @ARGV or exit 127' "$@"
  fi
}`;


import { tunnel } from "./tunnel.js";

// Runs `adb -s <serial> <args...>` through sh so the SDK path resolves as in a terminal.
// `on`: the machine the emulator lives on, null for this one.
const adb = (serial, args, on = null) => exec("sh", ["-c", `${SDK}; s="$1"; shift; exec "$sdk/platform-tools/adb" -s "$s" "$@"`, "sh", serial, ...args], { on });

// USB HID keyboard usages (what the key handler produces) -> Android key codes.
const KEYCODES = {
  40: 66, 41: 111, 42: 67, 43: 61, 44: 62, 45: 69, 46: 70, 47: 71, 48: 72, 49: 73, 51: 74, 52: 75, 53: 68,
  54: 55, 55: 56, 56: 76, 74: 122, 75: 92, 76: 112, 77: 123, 78: 93, 79: 22, 80: 21, 81: 20, 82: 19,
};
for (let u = 4; u <= 29; u++) KEYCODES[u] = u + 25;
for (let u = 30; u <= 38; u++) KEYCODES[u] = u - 22;
KEYCODES[39] = 7;
const SHIFT = 225;
const MODIFIERS = new Set([224, 225, 226, 227]);
const BUTTONS = { home: 3, lock: 26 };
const VOLUME = { 233: 24, 234: 25 };

// The emulator's serial (emulator-5554) for an AVD name, or null when it isn't running.
export async function serialOf(avd, on = null) {
  const r = await exec("sh", ["-c", `${SDK}
for s in $("$sdk/platform-tools/adb" devices | awk '/^emulator-/ {print $1}'); do
  [ "$("$sdk/platform-tools/adb" -s "$s" emu avd name 2>/dev/null | head -1 | tr -d '\\r')" = "$1" ] && echo "$s" && exit 0
done`, "sh", avd], { on });
  return r.stdout.trim() || null;
}

// Ends the emulator: frees its memory on that machine.
export async function stopAndroid(device) {
  const serial = await serialOf(device.avd, device.machine);
  if (serial) await adb(serial, ["emu", "kill"], device.machine);
}

export async function startAndroid(device) {
  const on = device.machine;
  const serial = await serialOf(device.avd, on);
  if (!serial) throw new Error(`${device.name} has no adb connection yet`);
  const m = /(\d+)x(\d+)/.exec((await adb(serial, ["shell", "wm", "size"], on)).stdout);
  const size = m ? { width: Number(m[1]), height: Number(m[2]) } : { width: 1080, height: 2220 };
  const remotePort = await startStream(serial, on);
  const { host, port } = await tunnel(on, remotePort);
  return { device, machine: on, remotePort, serial, size, input: new AdbInput(serial, size, on), host, port, path: "/stream" };
}

// About the width the panel shows the screen at on a Retina display.
const STREAM_WIDTH = 540;

// Starts android-stream.mjs for the emulator unless one already serves it
// (another view of the same emulator), and returns once it listens. One helper
// per emulator, on a port from its console port: emulator-5554 -> 32554. It is
// started through the login shell, whose PATH finds a working node.
async function startStream(serial, on = null) {
  const consolePort = serial.split("-")[1];
  const port = String(27000 + Number(consolePort));
  // On another machine the helper is its own BEV copy (REMOTE: found there).
  const script = [
    DETACH,
    '[ "$1" = REMOTE ] && set -- "$HOME/.config/herdr-app/mods/herdr-sim/android-stream.mjs" "$2" "$3" "$4"',
    'nc -z 127.0.0.1 "$3" && exit 0',
    '[ -f "$1" ] || { echo "no $1 there: install BEV on that machine" >&2; exit 2; }',
    'detach "${SHELL:-/bin/zsh}" -lic \'exec node "$@"\' node "$1" "$2" "$3" "$4"',
    'for i in $(seq 50); do sleep 0.1; nc -z 127.0.0.1 "$3" && exit 0; done',
    'exit 1',
  ].join("\n");
  const helper = on ? "REMOTE" : `${appHome()}/mods/herdr-sim/android-stream.mjs`;
  const r = await exec("sh", ["-c", script, "sh", helper, consolePort, port, String(STREAM_WIDTH)], { on });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "the emulator's screen stream didn't start");
  return Number(port);
}

// The same surface as serve-sim's Input, over `adb shell input`. Points are 0..1.
export class AdbInput {
  constructor(serial, size, on = null) {
    this.serial = serial;
    this.size = size;
    this.on = on;
    this.queue = Promise.resolve();
    this.move = null;
    this.held = new Set();
  }

  // Commands run one at a time, in order. Input is fire-and-forget, so a failure is logged.
  run(command) {
    this.queue = this.queue.then(command).catch((e) => console.log(`adb input: ${e.message ?? e}`));
    return this.queue;
  }

  shell(args) {
    return this.run(() => adb(this.serial, ["shell", ...args], this.on));
  }

  px(p) {
    return [String(Math.round(p.x * (this.size.width - 1))), String(Math.round(p.y * (this.size.height - 1)))];
  }

  // Moves that pile up behind a slow command collapse into the latest one.
  touch(type, p) {
    if (type === "move") {
      const queued = this.move != null;
      this.move = p;
      if (queued) return this.queue;
      return this.run(() => {
        const at = this.move;
        this.move = null;
        return at && adb(this.serial, ["shell", "input", "motionevent", "MOVE", ...this.px(at)], this.on);
      });
    }
    this.move = null;
    return this.shell(["input", "motionevent", type === "begin" ? "DOWN" : "UP", ...this.px(p)]);
  }

  key(type, usage) {
    if (MODIFIERS.has(usage)) return type === "down" ? this.held.add(usage) : this.held.delete(usage);
    const code = KEYCODES[usage];
    if (type !== "down" || code == null) return;
    return this.held.has(SHIFT)
      ? this.shell(["input", "keycombination", "59", String(code)])
      : this.shell(["input", "keyevent", String(code)]);
  }

  button(name) {
    return BUTTONS[name] != null && this.shell(["input", "keyevent", String(BUTTONS[name])]);
  }

  hid(_page, usage) {
    return VOLUME[usage] != null && this.shell(["input", "keyevent", String(VOLUME[usage])]);
  }

  // dx, dy: a fraction of the screen; positive scrolls toward what is below / right.
  scroll(dx, dy, p) {
    const to = { x: clamp01(p.x - dx), y: clamp01(p.y - dy) };
    return this.shell(["input", "swipe", ...this.px(p), ...this.px(to), "120"]);
  }

  rotate() {
    // adb joins shell arguments into one command line, so this goes as one string.
    return this.shell(["settings put system accelerometer_rotation 0; r=$(settings get system user_rotation); settings put system user_rotation $(( (${r:-0} + 1) % 4 ))"]);
  }

  close() {}
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
