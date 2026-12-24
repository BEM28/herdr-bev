// How full a machine is (CPU, memory, disks) and which projects weigh on it,
// read in one exec on that machine. Parsed into plain objects for the views.
import { exec } from "herdr";

// $1: a folder whose disk counts too (the space's), may be empty.
// Sections: "k <key> <value>", "d <mount> <total KB> <free KB>",
// "p <pid> <ppid> <rss KB>" for every process of this user,
// "x <pid> <cpu%> <elapsed> <args>" for the heavy or dev ones,
// "c <pid> <cwd>" for those, "s <udid> <name>" per booted iOS simulator.
const SCRIPT = String.raw`
uid=$(id -u)
if [ "$(uname -s)" = Darwin ]; then
  echo "k ncpu $(sysctl -n hw.ncpu)"
  echo "k mem $(sysctl -n hw.memsize)"
  echo "k free $(memory_pressure -Q 2>/dev/null | sed -n 's/.*percentage: *\([0-9]*\)%.*/\1/p')"
  echo "k pressure $(sysctl -n kern.memorystatus_vm_pressure_level 2>/dev/null)"
  echo "k swap $(sysctl -n vm.swapusage 2>/dev/null | sed -n 's/.*used = *\([0-9.]*\)M.*/\1/p')"
else
  echo "k ncpu $(nproc 2>/dev/null || echo 1)"
  awk '/^MemTotal:/ {t=$2} /^MemAvailable:/ {a=$2} END {print "k mem", t*1024; if (t) printf "k free %d\n", a*100/t}' /proc/meminfo
fi
echo "k cpu $(ps -A -o pcpu= | awk '{s+=$1} END {printf "%d", s}')"
if [ -n "$1" ] && [ -d "$1" ]; then df -kP / "$1"; else df -kP /; fi 2>/dev/null |
  awk 'NR > 1 && !seen[$6]++ {print "d", $6, $2, $4}'
ps -U "$uid" -o pid=,ppid=,rss= | awk '{print "p", $1, $2, $3}'
heavy=$(ps -U "$uid" -o pid=,rss=,pcpu=,etime=,args= | awk '
  /herdr-core hold / || /flutter_tools\.snapshot|xcodebuild|qemu-system|launchd_sim|GradleDaemon|KotlinCompileDaemon|bev-web\/|node |npm |vite|next-server|webpack|esbuild|python|ruby|php|java / || $2 > 400000 {
    pid=$1; cpu=$3; el=$4; $1=$2=$3=$4=""; sub(/^ +/, ""); print "x", pid, cpu, el, substr($0, 1, 300)
  }')
printf '%s\n' "$heavy"
pids=$(printf '%s\n' "$heavy" | awk '$1 == "x" && !/herdr-core hold / {print $2}' | paste -sd, -)
[ -n "$pids" ] && lsof -a -d cwd -p "$pids" -Fpn 2>/dev/null | awk '/^p/ {p=substr($0,2)} /^n/ {print "c", p, substr($0,2)}'
command -v xcrun >/dev/null 2>&1 && xcrun simctl list devices booted 2>/dev/null |
  sed -n 's/^ *\(.*\) (\([0-9A-F-]\{36\}\)) (Booted).*/s \2 \1/p'
exit 0`;

export async function readStats(machine, folder) {
  const r = await exec("sh", ["-c", SCRIPT, "sh", folder ?? ""], { on: machine, timeout: 20000 });
  return parse(r.stdout);
}

const ALWAYS = new Set(["flutter", "xcodebuild", "android", "ios", "web"]);
// Herdr itself, system helpers, and this script's own ps/awk/lsof.
const SKIP = /\/(Herdr|Herdr Core)\.app\/|herdr-core (serve|connect)|\/usr\/libexec\/|\/System\/Library\/|^(awk|sh|ps|lsof|sed|paste) /;

function parse(text) {
  const k = {}, disks = [], parent = new Map(), rss = new Map(), heavy = new Map(), cwd = new Map(), sims = new Map();
  for (const line of text.split("\n")) {
    const [tag, ...rest] = line.trim().split(" ");
    if (tag === "k") k[rest[0]] = Number(rest[1]);
    else if (tag === "d") disks.push({ mount: rest[0], total: Number(rest[1]) * 1024, free: Number(rest[2]) * 1024 });
    else if (tag === "p") { parent.set(rest[0], rest[1]); rss.set(rest[0], Number(rest[2]) * 1024); }
    else if (tag === "x") heavy.set(rest[0], { cpu: Number(rest[1]), elapsed: rest[2], args: rest.slice(3).join(" ") });
    else if (tag === "c") cwd.set(rest[0], rest.slice(1).join(" "));
    else if (tag === "s") sims.set(rest[0], rest.slice(1).join(" "));
  }

  // Which Herdr session a process was started from: its herdr-core holder's.
  const holders = new Map();
  for (const [pid, h] of heavy) {
    const m = /herdr-core hold .*\/state\/herdr-core\/([^/]+)\//.exec(h.args);
    if (m) holders.set(pid, m[1]);
  }
  const ownerOf = (pid) => {
    for (let p = pid, n = 0; p && p !== "1" && n < 64; p = parent.get(p), n++) {
      if (holders.has(p)) return holders.get(p) === "default" ? "owner" : holders.get(p);
    }
    return null;
  };
  const children = new Map();
  for (const [pid, pp] of parent) {
    if (!children.has(pp)) children.set(pp, []);
    children.get(pp).push(pid);
  }

  const projects = [];
  const taken = new Set();
  for (const [pid, h] of heavy) {
    if (holders.has(pid) || SKIP.test(h.args)) continue;
    const p = describe(h.args, sims);
    if (!p) continue;
    projects.push({ pid, ...p, cpu: h.cpu, elapsed: h.elapsed, owner: ownerOf(pid), folder: cwd.get(pid) ?? null });
  }
  // A project counts the memory of everything under it that isn't its own project.
  const roots = new Set(projects.map((p) => p.pid));
  for (const p of projects) {
    let total = 0;
    const walk = (pid) => {
      if (taken.has(pid)) return;
      taken.add(pid);
      total += rss.get(pid) ?? 0;
      for (const c of children.get(pid) ?? []) if (!roots.has(c)) walk(c);
    };
    walk(p.pid);
    p.rss = total;
  }
  // One row per simulator: its many processes add up.
  const merged = [];
  for (const p of projects) {
    const same = p.udid && merged.find((q) => q.udid === p.udid);
    if (same) { same.rss += p.rss; same.cpu += p.cpu; } else merged.push(p);
  }
  merged.sort((a, b) => b.rss - a.rss);

  const mem = k.mem || 0;
  return {
    at: Date.now(),
    ncpu: k.ncpu || 1,
    cpu: Math.min(100, Math.round((k.cpu || 0) / (k.ncpu || 1))),
    mem,
    memUsed: Number.isFinite(k.free) ? Math.round(100 - k.free) : null,
    pressure: k.pressure || 1,
    swapMB: k.swap || 0,
    disks,
    // Dev tools always; anything else once it is big enough to matter.
    projects: merged.filter((p) => ALWAYS.has(p.kind) || p.rss >= 150 * 1024 * 1024).slice(0, 10),
  };
}

// What a process is, for people, and how to close it.
function describe(args, sims) {
  const bin = args.split(" ")[0].split("/").pop().replace(/^-/, "");
  // A shell is only the wrapper; what runs inside it counts on its own.
  if (/^(zsh|bash|sh|dash|fish|login|tmux|screen)$/.test(bin)) return null;
  let m;
  if ((m = /flutter_tools\.snapshot (\w+)/.exec(args))) return { kind: "flutter", label: `flutter ${m[1]}`, close: "kill" };
  if (/\bxcodebuild\b/.test(args)) {
    const scheme = /-scheme (\S+)/.exec(args)?.[1];
    return { kind: "xcodebuild", label: `xcodebuild${scheme ? ` ${scheme}` : ""}`, close: "kill" };
  }
  if (/qemu-system/.test(args)) return { kind: "android", label: `Android emulator ${/-avd (\S+)/.exec(args)?.[1] ?? ""}`.trim(), close: "kill" };
  if ((m = /CoreSimulator\/Devices\/([0-9A-F-]{36})\//.exec(args))) {
    return { kind: "ios", udid: m[1], label: `iOS Simulator ${sims.get(m[1]) ?? ""}`.trim(), close: "simctl" };
  }
  if ((m = /bev-web\/([^ /]+)/.exec(args)) && /--user-data-dir/.test(args)) {
    return { kind: "web", label: "Web panel browser", profile: m[1], close: "web" };
  }
  if (/\.app\/Contents\//.test(args)) return null;
  if (/GradleDaemon/.test(args)) return { kind: "gradle", label: "Gradle daemon", close: "kill" };
  if (/KotlinCompileDaemon/.test(args)) return { kind: "gradle", label: "Kotlin daemon", close: "kill" };
  if (bin === "node" || bin === "npm" || bin === "npx" || bin === "bun" || bin === "deno") {
    const what = /(vite|next|nuxt|webpack|esbuild|astro|remix|expo|react-scripts|nodemon|ts-node|tsx)\b/.exec(args)?.[1];
    return { kind: "node", label: what ? `node ${what}` : "node", close: "kill" };
  }
  if (/^(python[0-9.]*|ruby|php|java)$/.test(bin)) return { kind: "server", label: bin, close: "kill" };
  return { kind: "heavy", label: bin, close: "kill" };
}

// Ends a project on its machine. Simulators shut down; the Web panel's browser
// is ended by its profile; anything else gets TERM, then KILL if it hangs on.
export async function closeProject(machine, p) {
  const script = p.close === "simctl" ? `xcrun simctl shutdown "$1"`
    : p.close === "web" ? `pkill -f -- "bev-web/$1"; exit 0`
    : `kill -TERM "$1" 2>/dev/null || exit 0; i=0; while kill -0 "$1" 2>/dev/null && [ $i -lt 25 ]; do sleep 0.2; i=$((i+1)); done; kill -KILL "$1" 2>/dev/null; exit 0`;
  const arg = p.close === "simctl" ? p.udid : p.close === "web" ? p.profile : p.pid;
  const r = await exec("sh", ["-c", script, "sh", arg], { on: machine, timeout: 20000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `couldn't close ${p.label}`);
}

// ok | warn | critical, and why.
export function levelOf(s) {
  if (!s) return { level: "ok", reasons: [] };
  const reasons = [];
  let level = "ok";
  const raise = (to, why) => {
    reasons.push(why);
    if (to === "critical" || level === "ok") level = to;
  };
  if (s.pressure >= 4 || (s.memUsed != null && s.memUsed >= 92)) raise("critical", `memory ${s.memUsed ?? "?"}% used`);
  else if (s.pressure >= 2 || (s.memUsed != null && s.memUsed >= 80)) raise("warn", `memory ${s.memUsed}% used`);
  for (const d of s.disks) {
    const gb = d.free / 1e9;
    if (gb < 5) raise("critical", `${d.mount} has ${gb.toFixed(1)} GB free`);
    else if (gb < 15) raise("warn", `${d.mount} has ${gb.toFixed(0)} GB free`);
  }
  if (s.cpu >= 90) raise("warn", `CPU ${s.cpu}%`);
  return { level, reasons };
}
