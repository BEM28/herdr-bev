// "All sessions" as a popup, opened from the Bem Workspaces title (mods/bev-brand).
import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { theme, props, closeOverlay, checking, window } from "herdr";
import { SessionHistory } from "./linked-sessions.js";

export default class Sessions extends View {
  init(_props, cx) {
    this.history = new SessionHistory(null, () => {
      const id = props()?.overlay;
      if (id) closeOverlay(id);
    });
    if (!checking()) {
      try { this.history.search.focus(); } catch {}
      cx.timer.every(5000, (cx) => this.history.refresh(cx, true));
    }
  }

  render(cx) {
    const t = theme();
    const body = this.history.render(cx, t);
    const note = window()?.platform !== "macos" ? "All sessions needs macOS."
      : this.history.pending || !this.history.result ? "Loading sessions…"
      : "No saved sessions in this project.";
    return v_flex().id("bev-sessions").size_full().min_h(0).p(6).text_size(13)
      .child(body ?? div().p(10).text_size(12).text_color(t.muted).child(note));
  }
}
