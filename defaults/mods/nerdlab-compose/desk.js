// NerdLab: an agent's nerd at its desk for NerdLab's popups, as the Nerds office draws it: the character the office gave
// its pane, the laptop logo in its program's color, the desk in its space's color. Without an agent, NerdLab's mascot
// (icons/nerdlab-mascot.png) waving with its coffee.
//
// nerdlab-watch, nerdlab-compose and nerds-toast keep identical copies of this file, with cutout.js beside it (mods do
// not import each other).

import { div, image } from "gpui-kit";
import { agents, panes, spaces, shared, theme } from "nerdlab";
import { castFigure, castFurniture, castSpecies } from "./cutout.js";
// NERDLAB: theme() once per turn (a call costs ~0.1 ms); a new turn reads it again, so a theme change shows at the next render.
let _themeNow = null;
const th = () => _themeNow ?? (Promise.resolve().then(() => { _themeNow = null; }), (_themeNow = theme()));

// The program's species (duck.js) for the laptop logo.
const SPECIES = [[(k) => k.includes("hermes"), "herald"], [(k) => k.includes("claude"), "crab"], [(k) => k.includes("codex"), "bot"],
  [(k) => k.includes("opencode"), "penguin"], [(k) => k.includes("antigravity") || k === "agy", "arch"], [(k) => k === "omp" || k.includes("oh my pi"), "pi"]];
const speciesOf = (a) => {
  const k = String(a.app || a.program?.name || "").toLowerCase();
  return SPECIES.find(([match]) => match(k))?.[1] ?? "sheep";
};

// The desk in its space's color (nerds-agents' spaceColor).
const SPACE_MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
// NERDLAB: the Kawaii pets office paints its spaces (and so its desks) in pastels, as they come, without the pull toward the text color.
const SPACE_MARK_KW = { ansi6: "#8EDCC4", ansi3: "#FFC8A2", ansi4: "#A8CCFF", ansi5: "#CDB8F5", ansi2: "#B5E8A8", ansi1: "#FFB3CF" };
const pastel = () => shared("nerds.style")?.scene === "kawaii";
function spaceColor(id, t) {
  const name = (shared("space.colors") ?? {})[id];
  const c = !name ? null : name.startsWith("#") ? name : ((pastel() ? SPACE_MARK_KW : SPACE_MARK)[name] ?? t[name]);
  if (!/^#[0-9a-f]{6}$/i.test(c ?? "")) return null;
  if (pastel()) return c;
  const [a, b] = [c, th().terminal_foreground].map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * 0.3).toString(16).padStart(2, "0")).join("");
}

// The agent at a terminal address. A terminal that isn't one now (a shell after a restart) gets its pane and space, so
// it keeps the character the office gave that pane; `app` stands for its program.
export function agentAt(address, app = null) {
  const a = agents().find((x) => x.address === address);
  if (a || !address) return a ?? null;
  const p = panes().find((x) => x.terminal === address);
  if (!p) return null;
  const s = spaces().find((x) => x.tabs?.some((tab) => tab.id === p.tab));
  return { address, pane: p.pane, space: s?.id ?? null, space_name: s?.name ?? null, app };
}

// `a`'s nerd at its desk (the mascot without one), the figure `size` px tall, in one of duck.js' moods: "happy" cheers,
// "angry" raises its hand under a "!" ("scowl": more urgently), "snooze" sleeps, "stab" types, anything else rests with
// its mug. The box is about 1.9 times as wide and 1.87 as tall: hair and bubble reach above the desk.
export function deskNerd(a, mood, size, t) {
  const w = Math.round(size * 1.9), seat = Math.round(size * 1.23), above = Math.round(size * 0.64);
  // The mascot has one pose: the notice's own badge says its level. 660×857 picture, as tall as the box.
  const mh = Math.round((seat + above) * 0.9);
  if (!a) return div().flex_none().w(w).h(seat + above).flex().items_center().justify_center()
    .child(image("icons/nerdlab-mascot.png").h(mh).w(Math.round(mh * 660 / 857)));
  const species = `${castSpecies(a, speciesOf(a))}:desk`;
  const furniture = castFurniture(size, w, { color: spaceColor(a.space, t), label: a.space_name });
  return div().relative().flex_none().w(w).h(seat + above)
    .child(div().absolute().left(0).top(above).w(w).h(seat)
      .child(furniture.chair)
      .child(div().absolute().left(0).top(0).child(castFigure(mood, size, { species, width: w, center: 0.5 })))
      .child(furniture.desk));
}
