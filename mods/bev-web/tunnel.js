// Reach a port on another machine's localhost from this computer, through an
// SSH tunnel kept by this computer's herdr-core (a hidden `ssh -N -L` terminal).
// Same file in herdr-sim and bev-web; keep the copies identical.
//
//   const { host, port } = await tunnel(machine, 8080);  // null machine: no tunnel
//
// The machine is a space's `machine` (`hc machine ls`). Its ssh target must let
// this key forward to its localhost (herdr-friend.sh allows exactly that).
import { hc } from "herdr";
import net from "net";

// machine:port -> { port, terminal }, shared by every mod copy in this window.
const tunnels = (globalThis.__bevTunnels ??= new Map());
const LABEL = "bev.tunnel";

// --json goes right after the subcommand: anything after `run ... --` is the program's.
async function hcJson(args) {
  const at = args[0] === "machine" ? 2 : 1;
  const r = await hc([...args.slice(0, at), "--json", ...args.slice(at)]);
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || `hc ${args[0]} failed`);
  return JSON.parse(r.stdout);
}

export async function listening(port) {
  try {
    const socket = await net.connect("127.0.0.1", port);
    socket.close();
    return true;
  } catch {
    return false;
  }
}

async function sshTarget(machine) {
  const found = (await hcJson(["machine", "ls"])).machines?.find((m) => m.name === machine);
  if (!found) throw new Error(`Herdr has no machine called ${machine}`);
  if (found.via) throw new Error(`${machine} is reached through a command, which can't carry a tunnel`);
  return found.target;
}

// A tunnel an earlier copy (or an earlier start of Herdr) left running.
async function existing(key) {
  const listed = await hcJson(["ls", "--label", `${LABEL}=${key}`]).catch(() => null);
  for (const t of listed?.terminals ?? []) {
    if (t.state !== "live") continue;
    const info = await hcJson(["get", t.address]).catch(() => null);
    const port = Number(info?.labels?.[`${LABEL}.port`]);
    if (port && (await listening(port))) return { port, terminal: t.address };
  }
  return null;
}

// The same number as on the other machine when it's free here, so pages that
// name their own port keep working; else one nearby.
async function freePort(wanted) {
  if (wanted >= 1024 && !(await listening(wanted))) return wanted;
  for (let i = 0; i < 50; i++) {
    const port = 20000 + Math.floor(Math.random() * 40000);
    if (!(await listening(port))) return port;
  }
  throw new Error("no free local port for the tunnel");
}

export async function tunnel(machine, remotePort) {
  if (!machine) return { host: "127.0.0.1", port: remotePort, local: true };
  const key = `${machine}:${remotePort}`;
  const known = tunnels.get(key);
  if (known && (await listening(known.port))) return { host: "127.0.0.1", port: known.port };
  const found = await existing(key);
  if (found) {
    tunnels.set(key, found);
    return { host: "127.0.0.1", port: found.port };
  }

  const target = await sshTarget(machine);
  const port = await freePort(remotePort);
  const started = await hcJson([
    "run", "--bg", "--rm", "--no-parent", "--no-notify",
    "--label", `${LABEL}=${key}`, "--label", `${LABEL}.port=${port}`,
    "--", "ssh", "-N", "-T",
    "-o", "BatchMode=yes", "-o", "ExitOnForwardFailure=yes",
    "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3",
    // "localhost" there: sshd tries ::1 and 127.0.0.1, so servers on either answer.
    "-L", `127.0.0.1:${port}:localhost:${remotePort}`, target,
  ]);
  // No timers outside a view (link handlers have no cx): each round's `hc get`
  // is the pause, and the clock bounds the wait.
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (await listening(port)) {
      tunnels.set(key, { port, terminal: started.address });
      return { host: "127.0.0.1", port };
    }
    const info = await hcJson(["get", started.address]).catch(() => null);
    if (info && info.state !== "live") break;
  }
  const said = await hc(["read", started.address]).then((r) => r.stdout.trim().split("\n").pop()).catch(() => "");
  await hc(["kill", started.address]).catch(() => {});
  throw new Error(`The tunnel to ${machine} didn't open${said ? `: ${said}` : ""}`);
}

export async function closeTunnel(machine, remotePort) {
  if (!machine) return;
  const key = `${machine}:${remotePort}`;
  const known = tunnels.get(key) ?? (await existing(key));
  tunnels.delete(key);
  if (known) await hc(["kill", known.terminal]).catch(() => {});
}
