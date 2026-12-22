import { div } from "gpui-kit";

export const MONO = "JetBrains Mono, Menlo, monospace";

export const notch = (c, [l, r, t, b]) => [
  div().absolute().left(l).right(r).top(t).bottom(b).rounded(6).bg(c),
];
export // BEV (Twicklr style): a flat rounded panel with a 1px line; the old pixel frame's 2px shadow slot stays empty.
const box = (frame, fill, _shadow) => [
  div().absolute().left(0).right(2).top(0).bottom(2).rounded(7).border_1().border_color(frame).bg(fill),
];

export function formatTime(seconds) {
  if (!seconds || isNaN(seconds) || seconds < 0) return "00:00";
  const s = Math.floor(seconds);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const remM = m % 60;
    return `${h}:${remM.toString().padStart(2, "0")}:${rem.toString().padStart(2, "0")}`;
  }
  return `${m.toString().padStart(2, "0")}:${rem.toString().padStart(2, "0")}`;
}
