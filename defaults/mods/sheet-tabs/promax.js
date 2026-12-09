// HerdrProMax (ideas from MahzzTerm): each tab shows its folder under its
// name, and can have a color (the tab's right-click menu → Color…, the
// promax-tab-color mod), drawn as a strip along its top; and a Git button
// beside Files and Changes. main.js calls these from lines marked `PROMAX:`.

import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { shared, home } from "herdr";

export const TAB_COLORS = "promax.tab.colors"; // { [tab id]: theme color name }

// The folder, short: ~ for home, and only its last two parts when deeper.
function shortFolder(cwd) {
  if (!cwd) return "";
  let path = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
  const h = (home() ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  if (h && (path.toLowerCase() === h.toLowerCase() || path.toLowerCase().startsWith(h.toLowerCase() + "/"))) path = "~" + path.slice(h.length);
  const parts = path.split("/").filter(Boolean);
  return parts.length > 3 ? `…/${parts.slice(-2).join("/")}` : path || "/";
}

export function promaxName(name, lead, t, squeeze) {
  const folder = squeeze ? "" : shortFolder(lead?.cwd);
  if (!folder) return name;
  return v_flex().min_w(0).max_w(170).gap(0)
    .child(name)
    .child(div().min_w(0).truncate().text_size(10).text_color(t.dim).child(folder));
}

// The side panels the tab row offers: Herdr's, plus Git (promax-git, from
// herdr-powertools) and Usage (promax-usage, from herdr-agent-usage) when the
// layout's panel-body stack has a `git` / `usage` child.
export function promaxPanels(enabled, root) {
  const has = (node, id) => node?.id === id || (node?.children ?? []).some((c) => has(c, id));
  return [...enabled, ...["git", "usage"].filter((id) => has(root, id) && !enabled.includes(id))];
}

export function promaxColorBar(id, t, inset) {
  const color = t[shared(TAB_COLORS)?.[id]];
  return color ? div().absolute().top(0).left(inset + 6).right(inset + 6).h(2).rounded(1).bg(color) : div().absolute().size(0);
}
