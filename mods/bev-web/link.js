// Ctrl/Cmd-click on a localhost link in a terminal on another machine (a dev
// server Flutter, Vite or Next printed there): open it in this computer's own
// browser through a tunnel, and load it in the Web panel too.
// Local terminals pass, so Herdr opens their links as usual.
import { notify, setShared } from "herdr";
import { reachable, openInBrowser } from "./browser.js";

export async function handleLink({ link, source }) {
  if (link.kind !== "url" || !source.machine) return "pass";
  const here = await reachable(source.machine, link.url);
  setShared("bev-web.open", { machine: source.machine, url: link.url, at: Date.now() });
  await openInBrowser(here);
  notify({ title: "Opened in your browser", body: `${link.url} on ${source.machine} → ${here}`, level: "info" });
  return "handled";
}
