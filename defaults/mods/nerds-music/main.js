import { View, div } from "gpui-kit";
import { shared, setShared, closeOverlay, props, checking } from "herdr";

// Ctrl+Shift+M and the office radio open this mod: it turns the status bar's spectrum bars (nerds-status) on or off and closes.
export default class MusicBoxToggle extends View {
  init(_props, cx) {
    if (checking()) return;
    setShared("nerds.spectrum", !shared("nerds.spectrum"));
    const overlay = props()?.overlay;
    cx.timer.after(1, () => closeOverlay(overlay));
  }

  render() {
    return div();
  }
}
