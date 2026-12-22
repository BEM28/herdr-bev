import { appHome, readTextFile, writeTextFile, shared, setShared, notify } from "herdr";

const REPO_API = "https://api.github.com/repos/bnhan2710/pixel-hq";
const REPO_RAW = "https://raw.githubusercontent.com/bnhan2710/pixel-hq";
const LEGACY_VERSION_FILE = "mods/bev-agents/version.json";
const MUSICBOX_ENTRY = "mods/bev-music/main.js";
const MUSICBOX_PLAYER = "mods/bev-music/player.py";
const LAST_LEGACY_VERSION = "1.8.6";
const UPDATE_TIMEOUT = 120000;
const FETCH_RETRIES = 4;
const FETCH_RETRY_BASE_DELAY = 250;
const PIXEL_HQ_FILES = [
  "layouts/pixel-hq.json",
  "layouts/pixel-hq.svg",
  "mods/bev-agents/agy-quota.py",
  "mods/bev-agents/animate.js",
  "mods/bev-agents/chevron-down.svg",
  "mods/bev-agents/chevron-right.svg",
  "mods/bev-agents/claude-activity.py",
  "mods/bev-agents/claude-statusline.sh",
  "mods/bev-agents/clock.svg",
  "mods/bev-agents/codex-vitals.py",
  "mods/bev-agents/crew.js",
  "mods/bev-agents/dialogs.js",
  "mods/bev-agents/duck-icon.svg",
  "mods/bev-agents/duck.js",
  "mods/bev-agents/editor.js",
  "mods/bev-agents/figures.js",
  "mods/bev-agents/helpers.js",
  "mods/bev-agents/hermes-announce.sh",
  "mods/bev-agents/hermes-setup.sh",
  "mods/bev-agents/hermes-status/__init__.py",
  "mods/bev-agents/hermes-status/plugin.yaml",
  "mods/bev-agents/hire.js",
  "mods/bev-agents/integrations.js",
  "mods/bev-agents/layers.svg",
  "mods/bev-agents/linked-sessions.js",
  "mods/bev-agents/main.js",
  "mods/bev-agents/mod.json",
  "mods/bev-agents/opencode-hp/server.ts",
  "mods/bev-agents/opencode-hp/tui.tsx",
  "mods/bev-agents/opencode-status.js",
  "mods/bev-agents/pin-off.svg",
  "mods/bev-agents/pin.svg",
  "mods/bev-agents/pixel-spinner.svg",
  "mods/bev-agents/scene.js",
  "mods/bev-agents/session-history.py",
  "mods/bev-agents/sparkles.svg",
  "mods/bev-agents/updater.js",
  "mods/bev-agents/x.svg",
  "mods/bev-brand/keyboard.svg",
  "mods/bev-brand/main.js",
  "mods/bev-brand/mod.json",
  "mods/bev-brand/plus.svg",
  "mods/bev-brand/search.svg",
  "mods/bev-brand/settings.svg",
  "mods/bev-brand/sidebar.svg",
  "mods/bev-changes/main.js",
  "mods/bev-changes/mod.json",
  "mods/bev-files/chevron-down.svg",
  "mods/bev-files/chevron-left.svg",
  "mods/bev-files/chevron-right.svg",
  "mods/bev-files/file.svg",
  "mods/bev-files/folder.svg",
  "mods/bev-files/main.js",
  "mods/bev-files/mod.json",
  "mods/bev-hotkeys/main.js",
  "mods/bev-hotkeys/mod.json",
  "mods/bev-machine-add/circle-check.svg",
  "mods/bev-machine-add/main.js",
  "mods/bev-machine-add/mod.json",
  "mods/bev-machine-add/server.svg",
  "mods/bev-machine-add/spinner.svg",
  "mods/bev-menu/git-branch.svg",
  "mods/bev-menu/main.js",
  "mods/bev-menu/mod.json",
  "mods/bev-menu/panel-bottom.svg",
  "mods/bev-menu/panel-right.svg",
  "mods/bev-menu/plus.svg",
  "mods/bev-menu/settings.svg",
  "mods/bev-menu/square-pen.svg",
  "mods/bev-menu/square.svg",
  "mods/bev-menu/terminal.svg",
  "mods/bev-menu/x.svg",
  "mods/bev-music/bolt.svg",
  "mods/bev-music/deps.js",
  "mods/bev-music/dot.svg",
  "mods/bev-music/find-python.ps1",
  "mods/bev-music/guide.js",
  "mods/bev-music/hourglass.svg",
  "mods/bev-music/main.js",
  "mods/bev-music/mod.json",
  "mods/bev-music/next.svg",
  "mods/bev-music/pause.svg",
  "mods/bev-music/play.svg",
  "mods/bev-music/player.py",
  "mods/bev-music/prev.svg",
  "mods/bev-music/search.js",
  "mods/bev-music/search.svg",
  "mods/bev-music/setup.js",
  "mods/bev-music/stop.svg",
  "mods/bev-music/telemetry.js",
  "mods/bev-music/ui.js",
  "mods/bev-music/warning.svg",
  "mods/bev-new-menu/branch.svg",
  "mods/bev-new-menu/main.js",
  "mods/bev-new-menu/mod.json",
  "mods/bev-new-menu/plus.svg",
  "mods/bev-new-menu/shell.svg",
  "mods/bev-pane/close.svg",
  "mods/bev-pane/duck.js",
  "mods/bev-pane/main.js",
  "mods/bev-pane/mod.json",
  "mods/bev-pane/split-down.svg",
  "mods/bev-pane/split-right.svg",
  "mods/bev-pane/unzoom.svg",
  "mods/bev-pane/zoom.svg",
  "mods/bev-spaces/chevron-down.svg",
  "mods/bev-spaces/chevron-right.svg",
  "mods/bev-spaces/main.js",
  "mods/bev-spaces/mod.json",
  "mods/bev-spaces/monitor.svg",
  "mods/bev-spaces/plus.svg",
  "mods/bev-spaces/server.svg",
  "mods/bev-status/bolt.svg",
  "mods/bev-status/boombox.svg",
  "mods/bev-status/branch.svg",
  "mods/bev-status/dot.svg",
  "mods/bev-status/hourglass.svg",
  "mods/bev-status/main.js",
  "mods/bev-status/mod.json",
  "mods/bev-status/monitor.svg",
  "mods/bev-status/next.svg",
  "mods/bev-status/pause.svg",
  "mods/bev-status/play.svg",
  "mods/bev-status/prev.svg",
  "mods/bev-status/search.svg",
  "mods/bev-status/server.svg",
  "mods/bev-status/stop.svg",
  "mods/bev-status/telemetry.js",
  "mods/bev-status/warning.svg",
  "mods/bev-switcher/main.js",
  "mods/bev-switcher/mod.json",
  "mods/bev-tabs/main.js",
  "mods/bev-tabs/mod.json",
  "mods/bev-tabs/win-close.svg",
  "mods/bev-tabs/win-max.svg",
  "mods/bev-tabs/win-min.svg",
  "mods/bev-tabs/win-restore.svg",
  "mods/bev-toast/main.js",
  "mods/bev-toast/mod.json",
  "mods/bev-worktree/main.js",
  "mods/bev-worktree/mod.json",
  "mods/bev-worktree/spinner.svg",
  "themes/pixel-hq.json",
]

function pathFromAppHome(path) {
  const home = appHome();
  if (/^[a-z]:[\\/]|^\\\\/i.test(home)) {
    return `${home.replace(/[\\/]+$/, "")}/${path}`.replace(/\//g, "\\");
  }
  return `${home.replace(/\/+$/, "")}/${path}`;
}

async function retryDelay(ms, cx) {
  if (typeof cx?.timer?.after === "function") {
    try {
      await new Promise((resolve) => cx.timer.after(ms, resolve));
      return;
    } catch {}
  }
  if (typeof setTimeout !== "function") return;
  try {
    await new Promise((resolve) => setTimeout(resolve, ms));
  } catch {}
}

async function fetchWithRetry(url, init, active, read, cx) {
  for (let attempt = 0; ; attempt++) {
    if (active && !active()) throw new Error("The update expired. Try again.");
    try {
      const res = await fetch(url, init);
      return read ? await read(res) : res;
    } catch (error) {
      if (attempt >= FETCH_RETRIES) throw error;
      await retryDelay(FETCH_RETRY_BASE_DELAY * 2 ** attempt, cx);
    }
  }
}

async function github(ref, active, cx) {
  return fetchWithRetry(`${REPO_API}/${ref}`, {
    headers: { "User-Agent": "Pixel-HQ-Updater" },
  }, active, (res) => res.ok ? res.json() : null, cx);
}

function fetchReleaseFile(commit, path, active, read, cx) {
  return fetchWithRetry(`${REPO_RAW}/${commit}/${path}`, undefined, active, read, cx);
}

function parseRelease(release) {
  const tag = release?.tag_name;
  if (release?.draft || release?.prerelease || !/^v\d+\.\d+\.\d+$/.test(tag)) return null;
  const body = String(release.body ?? "").trim();
  const marker = body.match(/^\[(\w+)\](?:\s|$)/);
  const urgent = isUrgentUpdate(marker?.[1]);
  return { tag, version: tag.slice(1), notes: urgent ? body.slice(marker[0].length).trim() : body, isUrgent: urgent };
}

async function publishedReleases(active, cx) {
  const releases = [];
  for (let page = 1; ; page++) {
    const batch = await github(`releases?per_page=100&page=${page}`, active, cx);
    if (!Array.isArray(batch)) throw new Error("Could not read Pixel HQ releases from GitHub.");
    releases.push(...batch.map(parseRelease).filter(Boolean));
    if (batch.length < 100) return releases.sort((a, b) => compareVersions(b.version, a.version));
  }
}

function notesForUpgrade(releases, from, to) {
  return releases.filter(({ version }) => compareVersions(version, to) <= 0 && compareVersions(version, from) > 0)
    .map(({ version, notes }) => ({ version, notes }));
}

function compareVersions(left, right) {
  const num = (v) => String(v).split(".").map((n) => parseInt(n, 10) || 0);
  const [a, b] = [num(left), num(right)];
  return [0, 1, 2].map((i) => (a[i] ?? 0) - (b[i] ?? 0)).find((diff) => diff !== 0) ?? 0;
}

function formatTransition(from, to) {
  return from && compareVersions(from, to) < 0 ? `v${from} → v${to}` : `v${to}`;
}

export function getPixelHqChangelog(installed, pending, updated) {
  const target = pending ?? installed;
  if (!target?.version) return null;
  const from = pending ? pending.currentVersion : updated?.version === installed?.version ? updated.previousVersion : null;
  const to = String(target.version);
  const entries = notesForUpgrade(target.releases ?? [{ version: to, notes: target.notes }], from || "0.0.0", to)
    .filter(({ version }) => from || version === to)
    .sort((a, b) => compareVersions(b.version, a.version));
  return { label: formatTransition(from, to), entries };
}

export async function readInstalledRelease() {
  const installed = shared("pixel-hq.updated");
  if (installed?.tag) return installed;
  try {
    const legacy = JSON.parse(await readTextFile(pathFromAppHome(LEGACY_VERSION_FILE)));
    if (legacy?.migrationTag) {
      const pending = shared("pixel-hq.new-version");
      const version = pending?.currentVersion && compareVersions(pending.currentVersion, legacy.version) < 0
        ? pending.currentVersion : legacy.previousVersion || LAST_LEGACY_VERSION;
      return { version, migrationTag: legacy.migrationTag };
    }
    if (legacy?.version) return legacy;
  } catch {}
  return { version: LAST_LEGACY_VERSION };
}

function hasLegacyInstallInProgress(installed) {
  return Boolean(installed.migrationTag && (shared("pixel-hq.updating") === true ||
    shared("pixel-hq.updated")?.version === installed.migrationTag.slice(1)));
}

export function isUrgentUpdate(type) {
  const t = String(type ?? "").toLowerCase().trim();
  return t === "critical" || t === "urgent" || t === "important" || t === "hotfix" || t === "1" || t === "major";
}

export async function checkPixelHqUpdate(notifyUser = true, forceNotify = false, cx) {
  if (!forceNotify) return runPixelHqUpdateCheck(notifyUser, false, cx);
  const checkingStamp = shared("pixel-hq.checking-update");
  if (checkingStamp && Date.now() - checkingStamp < 30000) return null;
  setShared("pixel-hq.checking-update", Date.now());
  try {
    return await runPixelHqUpdateCheck(notifyUser, true, cx);
  } finally {
    setShared("pixel-hq.checking-update", null);
  }
}

async function runPixelHqUpdateCheck(notifyUser, forceNotify, cx) {
  const announce = notifyUser || forceNotify;
  try {
    const releases = await publishedReleases(undefined, cx);
    if (shared("pixel-hq.updating")?.expiresAt > Date.now()) {
      if (forceNotify) notify({
        title: "Update already in progress",
        body: "Pixel HQ is already updating.",
        level: "info",
        timeout: 8000,
      });
      return null;
    }
    const mine = await readInstalledRelease();
    const latest = releases[0];
    if (!latest || compareVersions(latest.version, LAST_LEGACY_VERSION) <= 0 || compareVersions(latest.version, mine.version) <= 0) {
      setShared("pixel-hq.new-version", null);
      if (forceNotify) notify({
        title: "Pixel HQ is up to date",
        body: `You're on the latest version (v${mine.version}).`,
        level: "info",
        timeout: 8000,
      });
      return null;
    }

    const versionLabel = formatTransition(mine.version, latest.version);
    const upd = {
      ...latest,
      currentVersion: mine.version,
      versionLabel,
      releases: notesForUpgrade(releases, mine.version, latest.version),
    };
    setShared("pixel-hq.new-version", upd);

    if (announce && hasLegacyInstallInProgress(mine)) {
      await executePixelHqUpdate(cx);
      return upd;
    }
    const dismissed = shared("pixel-hq.dismissed-version");
    if (announce && (forceNotify || mine.migrationTag || dismissed !== upd.version)) {
      if (upd.isUrgent) {
        notify({
          title: `⚠️ Urgent Pixel HQ update: ${versionLabel}`,
          body: `Critical update ${versionLabel} is out · Click to update now`,
          level: "warning",
          timeout: 30000,
          action: { name: "bev-agents.update" },
        });
      } else {
        notify({
          title: "Pixel HQ update available",
          body: `Version ${versionLabel} is out · Click to update`,
          level: "info",
          timeout: 10000,
          action: { name: "bev-agents.update" },
        });
      }
    }
    return upd;
  } catch (err) {
    if (forceNotify) notify({
      title: "Update check failed",
      body: String(err?.message ?? err),
      level: "error",
      timeout: 8000,
    });
    return null;
  }
}

async function prepareUpdate(ref, active, cx) {
  const tree = await github(`git/trees/${ref}?recursive=1`, active, cx).catch(() => null);
  const files = !tree?.truncated && Array.isArray(tree?.tree) ? tree.tree
    .filter((file) => file.type === "blob" && /^(layouts|mods|themes)\//.test(file.path) &&
      file.path !== LEGACY_VERSION_FILE && !file.path.endsWith("README.md") && !file.path.endsWith(".png"))
    .map((file) => file.path) : [];
  const listed = files.includes("mods/bev-agents/main.js");
  const paths = listed ? files : PIXEL_HQ_FILES;
  const changed = [];
  const downloaded = new Set();
  const contents = new Map();

  for (let index = 0; index < paths.length; index += 8) {
    if (!active()) throw new Error("The update expired. Try again.");
    const batch = paths.slice(index, index + 8);
    const results = await Promise.all(batch.map(async (path) => {
      const file = await fetchReleaseFile(ref, path, active, async (res) => {
        if (res.status === 404 && !listed && path !== "mods/bev-agents/main.js") return null;
        if (!res.ok) return { status: res.status };
        return { content: await res.text() };
      }, cx);
      if (!file) return null;
      if (file.status) throw new Error(`HTTP ${file.status} while fetching ${path}`);
      const content = file.content;
      downloaded.add(path);
      if (/\.(?:js|ts|tsx|json)$/.test(path)) contents.set(path, content);
      const target = pathFromAppHome(path);
      const current = await readTextFile(target).catch(() => null);
      return current === content ? null : { path, target, content, current };
    }));
    changed.push(...results.filter(Boolean));
  }
  if (downloaded.has(MUSICBOX_ENTRY) && !downloaded.has(MUSICBOX_PLAYER)) {
    throw new Error("The Pixel HQ release is missing MusicBox’s player.py.");
  }
  const required = new Set();
  const resolveRelative = (from, ref) => {
    const parts = from.slice(0, from.lastIndexOf("/") + 1).split("/").filter(Boolean);
    for (const seg of ref.split("/")) {
      if (seg === "." || seg === "") continue;
      if (seg === "..") {
        if (!parts.length) return null;
        parts.pop();
      } else parts.push(seg);
    }
    return parts.join("/");
  };
  for (const [path, content] of contents) {
    if (path.endsWith(".json")) {
      for (const m of content.matchAll(/"mod"\s*:\s*"(bev-[^"]+)"/g)) required.add(`mods/${m[1]}/main.js`);
      continue;
    }
    for (const m of content.matchAll(/(?:from\s*|import\s*\(\s*|import\s+)["'](\.[^"']+)["']/g)) {
      const resolved = resolveRelative(path, m[1]);
      if (resolved) required.add(resolved);
    }
    for (const m of content.matchAll(/["']((?:mods\/bev-[^"'${}]+|layouts\/[^"'${}]+|themes\/[^"'${}]+))["']/g)) {
      if (/\.[a-z0-9]+$/.test(m[1])) required.add(m[1]);
    }
  }
  const missing = [...required]
    .filter((path) => !downloaded.has(path) && !path.endsWith(".png") && !path.endsWith("README.md") && path !== LEGACY_VERSION_FILE)
    .sort();
  if (missing.length) {
    throw new Error(`The Pixel HQ release is incomplete, so the update stopped before writing any file. Missing: ${missing.join(", ")}`);
  }

  const order = ({ path }) => {
    if (path === "mods/bev-agents/main.js") return 4;
    if (path.startsWith("mods/bev-agents/")) return 3;
    if (path === "layouts/pixel-hq.json") return 2;
    if (path === MUSICBOX_ENTRY || path === "mods/bev-status/main.js") return 1;
    return 0;
  };
  changed.sort((a, b) => order(a) - order(b));
  return changed;
}

function completeUpdate(release, previousVersion, changed) {
  const { version } = release;
  setShared("pixel-hq.updated", { ...release, previousVersion, at: Date.now() });
  setShared("pixel-hq.new-version", null);
  setShared("pixel-hq.dismissed-version", version);
  setShared("pixel-hq.updating", null);
  notify({
    title: "Pixel HQ updated!",
    body: changed ? `Successfully updated to v${version}!` : `Pixel HQ is now registered as v${version}.`,
    level: "success",
    timeout: 8000,
    action: { name: "bev-agents.changelog" },
  });
}

let runningUpdate;

export async function restorePixelHqUpdate(cx) {
  const update = shared("pixel-hq.updating");
  if (update === true && hasLegacyInstallInProgress(await readInstalledRelease())) {
    await executePixelHqUpdate(cx);
    return;
  }
  if (update === true || (update?.expiresAt && update.expiresAt <= Date.now())) {
    setShared("pixel-hq.updating", null);
    return;
  }
  if (!update?.installing || runningUpdate === update.id) return;
  await executePixelHqUpdate(cx, update);
}

export async function executePixelHqUpdate(cx, interrupted) {
  const pending = shared("pixel-hq.updating");
  if (pending?.expiresAt > Date.now() && pending.id !== interrupted?.id) return;
  const update = { id: `${Date.now()}-${Math.random()}`, expiresAt: interrupted?.expiresAt ?? Date.now() + UPDATE_TIMEOUT };
  runningUpdate = update.id;
  let timer;

  try {
    setShared("pixel-hq.updating", interrupted ? { ...interrupted, ...update } : update);
    if (!interrupted) notify({
      title: "Updating Pixel HQ...",
      body: "Downloading release files from GitHub...",
      level: "info",
      timeout: 5000,
    });

    const deadline = new Promise((_, reject) => {
      timer = cx?.timer.after(Math.max(0, update.expiresAt - Date.now()), () => reject(new Error("The update timed out. Try again.")));
    });
    const active = () => shared("pixel-hq.updating")?.id === update.id && Date.now() < update.expiresAt;
    const installed = await Promise.race([readInstalledRelease(), deadline]);
    const previousVersion = interrupted?.previousVersion ?? installed.version;
    const releases = interrupted?.release ? null : await Promise.race([publishedReleases(active, cx), deadline]);
    const advertised = shared("pixel-hq.new-version")?.tag;
    const target = interrupted?.release ?? (advertised ? releases.find(({ tag }) => tag === advertised) : releases[0]);
    if (!target || compareVersions(target.version, LAST_LEGACY_VERSION) <= 0) throw new Error("No published Pixel HQ release is available.");
    if (compareVersions(target.version, installed.version) <= 0) {
      setShared("pixel-hq.new-version", null);
      return;
    }
    const release = interrupted?.release ?? {
      ...target,
      releases: notesForUpgrade(releases, previousVersion, target.version),
    };
    const ref = interrupted?.ref ?? (await Promise.race([github(`commits/refs/tags/${release.tag}`, active, cx), deadline]))?.sha;
    if (!/^[0-9a-f]{40}$/.test(ref)) throw new Error(`Could not resolve release tag ${release.tag}.`);
    const changed = await Promise.race([prepareUpdate(ref, active, cx), deadline]);
    const installing = { ...update, ref, release, previousVersion, installing: true };
    if (changed.length && active()) setShared("pixel-hq.updating", installing);
    for (const file of changed) {
      if (!active()) return;
      await Promise.race([writeTextFile(file.target, file.content, file.current), deadline]);
    }
    if (active()) completeUpdate(release, previousVersion, changed.length > 0);
  } catch (err) {
    if (shared("pixel-hq.updating")?.id === update.id) {
      notify({
        title: "Update failed",
        body: String(err?.message ?? err),
        level: "error",
        timeout: 8000,
      });
    }
  } finally {
    timer?.cancel();
    if (runningUpdate === update.id) runningUpdate = undefined;
    if (shared("pixel-hq.updating")?.id === update.id) setShared("pixel-hq.updating", null);
  }
}
