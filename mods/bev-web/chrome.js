// A headless Chrome on a machine (the active space's), driven over the
// DevTools protocol through a tunnel to its debugging port. It loads pages on
// that machine, so its localhost is the machine's: no tunnel for the page.
import { exec } from "herdr";
import { WebSocket } from "websocket";
import { Buffer } from "buffer";
import { tunnel, closeTunnel } from "./tunnel.js";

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

// One browser per profile (this computer and view): started once, found again
// after a reload through the DevToolsActivePort file Chrome writes. Prints the port.
const LAUNCH = `${DETACH}
d="\${TMPDIR:-/tmp}/bev-web/$1"
f="$d/DevToolsActivePort"
if [ -s "$f" ] && nc -z 127.0.0.1 "$(head -1 "$f")" 2>/dev/null; then head -1 "$f"; exit 0; fi
b=""
for c in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \\
  "$HOME/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \\
  "/Applications/Chromium.app/Contents/MacOS/Chromium" \\
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" \\
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" \\
  /usr/bin/google-chrome /usr/bin/chromium /usr/bin/chromium-browser; do
  if [ -x "$c" ]; then b="$c"; break; fi
done
[ -n "$b" ] || { echo "no Chrome, Chromium, Edge or Brave on this machine" >&2; exit 3; }
mkdir -p "$d"; rm -f "$f"
# Lean: no keychain, sync, updates or extensions. A new profile takes ~6 s, a
# kept one under 1-3 s, so the profile stays between starts.
detach "$b" --headless=new --remote-debugging-port=0 '--remote-allow-origins=*' --user-data-dir="$d" \\
  --no-first-run --no-default-browser-check --use-mock-keychain --password-store=basic \\
  --disable-component-update --disable-background-networking --disable-sync --disable-default-apps \\
  --disable-extensions --disable-features=Translate,OptimizationHints,MediaRouter \\
  --hide-scrollbars --mute-audio about:blank
i=0
while [ $i -lt 300 ]; do
  if [ -s "$f" ]; then head -1 "$f"; exit 0; fi
  sleep 0.1; i=$((i + 1))
done
echo "the browser didn't start" >&2; exit 1`;

// Ends the browser and keeps its profile, so the next start is quick.
const STOP = `d="\${TMPDIR:-/tmp}/bev-web/$1"
pkill -f -- "--user-data-dir=$d" 2>/dev/null
rm -f "$d/DevToolsActivePort"`;

export async function stopBrowser(machine, profile, remotePort) {
  await exec("sh", ["-c", STOP, "sh", profile], { on: machine }).catch(() => {});
  if (remotePort) await closeTunnel(machine, remotePort);
}

export class Browser {
  static async start(machine, profile) {
    const r = await exec("sh", ["-c", LAUNCH, "sh", profile], { on: machine, timeout: 45000 });
    if (r.code !== 0) throw new Error(r.stderr.trim() || "couldn't start the browser");
    const remotePort = Number(r.stdout.trim().split("\n").pop());
    const { port } = await tunnel(machine, remotePort);
    const base = `http://127.0.0.1:${port}`;
    const list = await (await fetch(`${base}/json/list`)).json();
    let page = list.find((t) => t.type === "page");
    if (!page) page = await (await fetch(`${base}/json/new?about:blank`, { method: "PUT" })).json();
    // Chrome names its own port in the URL; here it is the tunnel's.
    const url = page.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/, `ws://127.0.0.1:${port}`);
    const socket = await WebSocket.connect(url);
    return new Browser(machine, profile, remotePort, socket);
  }

  constructor(machine, profile, remotePort, socket) {
    this.machine = machine;
    this.profile = profile;
    this.remotePort = remotePort;
    this.socket = socket;
    this.nextId = 0;
    this.pending = new Map();
    this.closed = false;
  }

  // Resolves with the result, rejects with the protocol's error.
  send(method, params = {}) {
    if (this.closed) return Promise.reject(new Error("the browser is closed"));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.write(JSON.stringify({ id, method, params })).catch((e) => {
        this.pending.delete(id);
        reject(e);
      });
    });
  }

  // Reads until the connection ends; events go to onEvent.
  async pump(onEvent) {
    for (;;) {
      const raw = await this.socket.read().catch(() => null);
      if (raw == null || this.closed) break;
      let msg;
      try {
        msg = JSON.parse(typeof raw === "string" ? raw : Buffer.from(raw).toString("utf8"));
      } catch {
        continue;
      }
      if (msg.id != null) {
        const waiting = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) waiting?.reject(new Error(msg.error.message));
        else waiting?.resolve(msg.result);
      } else {
        onEvent(msg);
      }
    }
    this.closed = true;
    for (const { reject } of this.pending.values()) reject(new Error("the browser went away"));
    this.pending.clear();
  }

  close() {
    this.closed = true;
    this.socket.close().catch(() => {});
  }
}
