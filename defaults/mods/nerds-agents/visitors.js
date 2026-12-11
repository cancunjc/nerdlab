// Visitors of the Nerds office: birds far away crossing the windows now and then (by day), a plane every 5 minutes, a UFO
// every hour, every 2 hours a lady who walks in for a glass of water at the cooler and sometimes waters the plants, and every
// 10 minutes a kitten playing along the back of the office: chasing a butterfly, batting a ball of yarn, a stroll, a nap,
// watching the birds from a window sill, asleep on the radio or on a snoozing nerd's desk. And the weather now and then:
// a cloud over the sun, rain, or snow in December and January.
//
// Each visitor is a list of steps on the clock: where it should be (a named spot that scene.js resolves on the current
// layout, so a resize mid-walk stays right) and its pose. scene.js draws the current step's spot, and Herdr's native
// transition (left, `dur` ms, linear) moves it there; tick() only has to notice when a step starts or a visitor leaves.

import { sunTimes } from "./sun.js"; // NERDLAB: the day's real sunrise and sunset

const MIN = 60000;
export const LADY_W = 40, LADY_H = 84, LADY_SPEED = 0.03; // units per ms
export const CAT_W = 32, CAT_H = 24;

let serial = 0;
const flight = (kind, ms, y) => {
  const ltr = Math.random() < 0.5;
  return { id: `${kind}-${++serial}`, kind, dir: ltr ? 1 : -1, y, end: 500 + ms + 400,
    steps: [{ at: 0, x: ltr ? "L" : "R", dur: 16 }, { at: 500, x: ltr ? "R" : "L", dur: ms }] };
};

// The lady's walk on the layout `Lo` (sceneLayout): in from the left, the tree (watering), the cooler (a glass of water),
// the snake plant (watering), out on the right. Spots are her left edge.
export function ladySpot(name, Lo) {
  const { plant, cooler, plant2, W } = Lo;
  return { in: -LADY_W - 6, tree: plant.x + plant.w - 6, cooler: cooler.x - LADY_W + 8, snake: plant2.x - LADY_W + 12, out: W + 6 }[name];
}
function lady(Lo, water) {
  const path = water
    ? [["tree", "water", -1, 4500], ["cooler", "drink", 1, 6000], ["snake", "water", 1, 4500], ["out"]]
    : [["cooler", "drink", 1, 6000], ["out"]];
  const steps = [{ at: 0, x: "in", dur: 16, pose: "walk", dir: 1 }];
  let at = 500, from = ladySpot("in", Lo);
  for (const [spot, pose, dir, stay] of path) {
    const to = ladySpot(spot, Lo), dur = Math.round(Math.abs(to - from) / LADY_SPEED);
    steps.push({ at, x: spot, dur, pose: "walk", dir: 1 });
    at += dur + 150;
    if (pose) { steps.push({ at, x: spot, dur, pose, dir }); at += stay; }
    from = to;
  }
  return { id: `lady-${++serial}`, kind: "lady", end: at + 300, steps };
}

// The kitten: one crossing (left to right or back). Spots are fractions of the office's width; `y` says where it is
// ("floor" along the wall, up on a window "sill", curled on the "radio"); "desknap" is drawn by main.js on a snoozing desk.
export const catSpot = (f, Lo) => Math.round(f * Lo.W - CAT_W / 2);
function cat(Lo, sleepy) {
  const dir = Math.random() < 0.5 ? 1 : -1;
  const plays = ["butterfly", "yarn", "stroll", "nap", "window", "radio", ...(sleepy ? ["desk"] : [])];
  const play = plays[Math.floor(Math.random() * plays.length)];
  const along = (f) => (dir > 0 ? f : 1 - f), out = along(1.22);
  const win = Lo.wins[Math.floor(Math.random() * Lo.wins.length)];
  // Legs of the way: { f: where (0..1 of the width), move: pose on the way, speed (units/ms), pose there, stay (ms), y, spawn }
  const W = (f, pose, stay, more = {}) => ({ f, move: "walk", speed: 0.035, pose, stay, ...more });
  const R = (f, pose, stay, speed) => ({ f, move: "run", speed, pose, stay });
  const legs = {
    butterfly: [R(along(0.3), "leap", 1600, 0.07), R(along(0.62), "leap", 1600, 0.07), R(out, null, 0, 0.07)],
    yarn: [R(along(0.4), "bat", 2600, 0.06), R(along(0.7), "bat", 1800, 0.06), R(out, null, 0, 0.06)],
    stroll: [W(along(0.5), "sit", 4000), W(out)],
    nap: [W(along(0.45), "sleep", 7000), W(out)],
    // Up on a window sill to watch the birds (some fly by while it sits there, by day).
    window: [W((win.x + win.w / 2) / Lo.W, "sit", 9000, { y: "sill", spawn: "birds" }), W(out)],
    // Curled up asleep on top of the radio, on its shelf.
    radio: [W((Lo.radio.x + Lo.radio.w / 2) / Lo.W, "sleep", 10000, { y: "radio" }), W(out)],
    // Asleep on the desk of a nerd who is snoozing too.
    desk: sleepy ? [W(sleepy.x / Lo.W, "desknap", 10000, { desk: sleepy.addr }), W(out)] : [],
  }[play];
  const steps = [{ at: 0, x: along(-0.22), dur: 16, pose: legs[0].move, dir, y: "floor" }];
  let at = 500, from = along(-0.22);
  for (const { f, move, speed, pose, stay, y, spawn, desk } of legs) {
    const dur = Math.round((Math.abs(f - from) * Lo.W) / speed);
    steps.push({ at, x: f, dur, pose: move, dir, y: "floor" });
    at += dur + 120;
    if (pose) { steps.push({ at, x: f, dur, pose, dir, y: y ?? "floor", spawn, desk }); at += stay; }
    from = f;
  }
  return { id: `cat-${++serial}`, kind: "cat", play, end: at + 300, steps };
}

// The weather, now and then: clouds that cover the sun (its light leaves the floor), rain, or snow in December and January.
// One spell at most per 20 minutes; a gray cloud drifts over the sun when it starts and away when it ends.
function spell(now) {
  const m = new Date(now).getMonth(), winter = m === 11 || m === 0, r = Math.random();
  const kind = winter ? (r < 0.3 ? "snow" : r < 0.5 ? "cloudy" : null) : r < 0.15 ? "rain" : r < 0.4 ? "cloudy" : null;
  if (!kind) return null;
  const stay = (6 + Math.random() * 8) * MIN;
  return { id: `weather-${++serial}`, kind: "weather", weather: kind, end: 500 + stay + 6000,
    steps: [{ at: 0, x: "L", dur: 16 }, { at: 500, x: "sun", dur: 5000 }, { at: 500 + stay, x: "R", dur: 5000, clearing: true }] };
}
// A handful of snowflakes that fall once across the windows: x as fractions of the windows' span, drifting a little.
const flurry = () => ({ id: `snow-${++serial}`, kind: "snow", end: 8000,
  flakes: Array.from({ length: 5 }, () => ({ f: Math.random(), drift: (Math.random() - 0.5) * 16, size: 1.6 + Math.random() * 1.4 })),
  steps: [{ at: 0, y: "top", dur: 16 }, { at: 300, y: "bottom", dur: 7400 }] });

export class Visitors {
  constructor(now = Date.now()) {
    this.list = [];
    this.birdsAt = now + 15000 + Math.random() * 30000;
    // The last plane, UFO and lady slots already seen, so starting the app mid-slot doesn't fire one at once.
    this.plane = Math.floor(now / (5 * MIN));
    this.ufo = Math.floor(now / (60 * MIN));
    this.lady = Math.floor(now / (120 * MIN));
    this.cat = Math.floor(now / (10 * MIN));
    this.sky = Math.floor(now / (20 * MIN));
    this.snowAt = 0;
  }

  // Starts visitors that are due and ends the ones done. True when something to draw changed.
  // `sleepy()`: a snoozing desk ({ addr, x }) the kitten may nap on, or null.
  tick(now, layout, sleepy = () => null) {
    let changed = false;
    const start = (v) => { v.t0 = now; v.k = 0; this.list.push(v); changed = true; };
    const date = new Date(now), h = date.getHours() + date.getMinutes() / 60, { rise, set } = sunTimes(date), day = h >= rise && h < set; // NERDLAB: birds while the sun is up
    if (now >= this.birdsAt) {
      this.birdsAt = now + 40000 + Math.random() * 80000;
      if (day) start(flight("birds", 15000 + Math.random() * 6000, 0.08 + Math.random() * 0.3));
    }
    const slot = (ms) => Math.floor(now / ms);
    // A minute into each slot, so they don't all cross at the turn of the hour.
    if (slot(5 * MIN) !== this.plane && now % (5 * MIN) >= 20000) { this.plane = slot(5 * MIN); start(flight("plane", 16000, 0.06 + Math.random() * 0.12)); }
    if (slot(60 * MIN) !== this.ufo && now % (60 * MIN) >= 32.5 * MIN) { this.ufo = slot(60 * MIN); start(flight("ufo", 24000, 0.12 + Math.random() * 0.2)); }
    if (slot(120 * MIN) !== this.lady && now % (120 * MIN) >= 17 * MIN) {
      this.lady = slot(120 * MIN);
      const Lo = layout();
      if (Lo) start(lady(Lo, Math.random() < 0.4));
    }
    // The kitten 2.5 minutes into each 10, between the planes and away from the lady (:17).
    if (slot(10 * MIN) !== this.cat && now % (10 * MIN) >= 2.5 * MIN) {
      this.cat = slot(10 * MIN);
      const Lo = layout();
      if (Lo) start(cat(Lo, sleepy()));
    }
    // A weather spell a minute into a 20-minute slot, maybe; while it snows, a new flurry every 1.4 s.
    if (slot(20 * MIN) !== this.sky && now % (20 * MIN) >= MIN) { this.sky = slot(20 * MIN); const w = spell(now); if (w) start(w); }
    const snowing = this.list.some((v) => v.weather === "snow" && !v.steps[v.k].clearing);
    if (snowing && now >= this.snowAt) { this.snowAt = now + 1400; start(flurry()); }
    for (const v of [...this.list]) {
      const t = now - v.t0;
      let k = v.k;
      while (k + 1 < v.steps.length && t >= v.steps[k + 1].at) k++;
      if (k !== v.k) {
        v.k = k; changed = true;
        // The kitten on the sill: birds fly by (by day).
        if (v.steps[k].spawn === "birds" && day) start(flight("birds", 14000, 0.1 + Math.random() * 0.2));
      }
    }
    const before = this.list.length;
    this.list = this.list.filter((v) => now - v.t0 < v.end);
    return changed || this.list.length !== before;
  }

  // What scene.js draws: each visitor at its current step.
  view() {
    return this.list.map((v) => ({ id: v.id, kind: v.kind, y: v.y, dir: v.dir, play: v.play, weather: v.weather, flakes: v.flakes, ...v.steps[v.k] }));
  }
}
