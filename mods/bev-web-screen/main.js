import { View, div } from "gpui-kit";

// Holds the frames the Web panel writes; Herdr only refreshes images in
// folders that are mods, so this folder needs a main.js. It shows nothing.
export default class WebScreen extends View {
  render() {
    return div();
  }
}
