// Opening a page in this computer's own browser, and the localhost URLs that
// need a tunnel when the server runs on another machine.
import { exec, window, appHome } from "herdr";
import { tunnel } from "./tunnel.js";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "[::1]", "::1"]);

export function isLocalUrl(url) {
  try {
    const u = new URL(url);
    return (u.protocol === "http:" || u.protocol === "https:") && LOCAL_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

export function portOf(u) {
  return Number(u.port || (u.protocol === "https:" ? 443 : 80));
}

// The URL to open here for a server on `machine`'s localhost: the same page
// through a tunnel (same port number when it is free here).
export async function reachable(machine, url) {
  const u = new URL(url);
  if (u.hostname === "0.0.0.0") u.hostname = "localhost";
  if (!machine) return u.toString();
  const { port } = await tunnel(machine, portOf(u));
  u.port = String(port);
  return u.toString();
}

function platform() {
  return window()?.platform ?? (/^[a-z]:[\\/]|^\\\\/i.test(appHome()) ? "windows" : "linux");
}

export async function openInBrowser(url) {
  const p = platform();
  const r = p === "macos" ? await exec("open", [url])
    : p === "windows" ? await exec("rundll32", ["url.dll,FileProtocolHandler", url])
    : await exec("xdg-open", [url]);
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || `couldn't open ${url}`);
}
