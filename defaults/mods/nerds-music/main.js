import { View, div } from "gpui-kit";
import { shared, setShared, closeOverlay, props, checking } from "nerdlab";

// Ctrl+Shift+M and the office radio open this mod: it turns MusicBox on or off, or brings it
// back when its status-bar button was hidden. Closes itself right away.
export default class MusicBoxToggle extends View {
  init(_props, cx) {
    if (checking()) return;
    if (shared("nerds.musicbox.hidden")) {
      setShared("nerds.musicbox.hidden", false);
      setShared("nerds.spectrum", true);
    } else {
      setShared("nerds.spectrum", !shared("nerds.spectrum"));
    }
    const overlay = props()?.overlay;
    cx.timer.after(1, () => closeOverlay(overlay));
  }

  render() {
    return div();
  }
}
