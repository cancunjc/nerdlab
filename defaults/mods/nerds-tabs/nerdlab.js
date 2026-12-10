// NerdLab (ideas from MahzzTerm): each tab shows its folder under its
// name, and can have a color (the tab's right-click menu → Color…, the
// nerdlab-tab-color mod), drawn as a strip along its top; and Git, SVN and Usage
// buttons beside Files and Changes. main.js calls these from lines marked `NERDLAB:`.

import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { checking, shared, home, layoutOptions, run } from "herdr";
import { vcsHere } from "./vcs.js";

export const TAB_COLORS = "nerdlab.tab.colors"; // { [tab id]: theme color name }

// The folder, short: ~ for home, and only its last two parts when deeper.
function shortFolder(cwd) {
  if (!cwd) return "";
  let path = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
  const h = (home() ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  if (h && (path.toLowerCase() === h.toLowerCase() || path.toLowerCase().startsWith(h.toLowerCase() + "/"))) path = "~" + path.slice(h.length);
  const parts = path.split("/").filter(Boolean);
  return parts.length > 3 ? `…/${parts.slice(-2).join("/")}` : path || "/";
}

export function nerdlabName(name, lead, t, squeeze) {
  const folder = squeeze ? "" : shortFolder(lead?.cwd);
  if (!folder) return name;
  return v_flex().min_w(0).max_w(170).gap(0)
    .child(name)
    .child(div().min_w(0).truncate().text_size(10).text_color(t.dim).child(folder));
}

// The side panels the tab row offers: Herdr's, plus Git (nerdlab-git, from
// herdr-powertools), SVN (nerdlab-svn) and Usage (nerdlab-usage, from
// herdr-agent-usage) when the layout's panel-body stack has a `git` / `svn` /
// `usage` child. Git and SVN only where the focused folder is (or holds) a
// repository or a working copy (vcs.js); one shown where it no longer is gives
// its place to Files.
export function nerdlabPanels(enabled, root) {
  const find = (node, id) => node?.id === id ? node : (node?.children ?? []).reduce((hit, c) => hit ?? find(c, id), null);
  const vcs = vcsHere();
  const allowed = (id) => (id === "git" ? vcs.git : id === "svn" ? vcs.svn : true);
  const list = [...enabled, ...["git", "svn", "usage"].filter((id) => find(root, id) && !enabled.includes(id))].filter(allowed);
  const panel = find(root, "panel"), active = find(root, "panel-body")?.active;
  if (vcs.settled && panel && !panel.hidden && (active === "git" || active === "svn") && !list.includes(active)) {
    run("layout.select", { stack: "panel-body", child: "files" });
  }
  return list;
}

// The side panel's width, remembered per space like the panel itself: switching
// shows that space's width, dragging the divider records it. A space with none
// saved keeps the width it finds. `state` is the tab row's own (space, pending).
const PANEL_SIZES = "nerdlab.panelSizes"; // { [space id]: px }
export function nerdlabPanelSize(state, space, panel) {
  const px = panel?.size?.px;
  if (!space || typeof px !== "number" || checking()) return;
  let sizes;
  try { sizes = JSON.parse(localStorage.getItem(PANEL_SIZES) ?? "{}"); } catch {}
  if (!sizes || typeof sizes !== "object" || Array.isArray(sizes)) sizes = {};
  if (space.id !== state.space) {
    state.space = space.id; state.pending = null;
    const want = sizes[space.id];
    // Maximized (Settings > Look > Files panel) owns the width: resizing would be refused.
    if (typeof want === "number" && Math.abs(want - px) >= 1 && layoutOptions().files_dock !== "max") {
      state.pending = { want, until: Date.now() + 1000 };
      run("layout.resize", { id: "panel", px: want });
      return;
    }
  }
  // Until the resize lands, the old width isn't this space's.
  if (state.pending) {
    if (Math.abs(state.pending.want - px) >= 1 && Date.now() < state.pending.until) return;
    state.pending = null;
  }
  if (sizes[space.id] === px) return;
  localStorage.setItem(PANEL_SIZES, JSON.stringify({ ...sizes, [space.id]: px }));
}

export function nerdlabColorBar(id, t, inset) {
  const color = t[shared(TAB_COLORS)?.[id]];
  return color ? div().absolute().top(0).left(inset + 6).right(inset + 6).h(2).rounded(1).bg(color) : div().absolute().size(0);
}
