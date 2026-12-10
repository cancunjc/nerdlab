// Visitors of the Nerds office: birds far away crossing the windows now and then (by day), a plane every 5 minutes, a UFO
// every hour, and every 2 hours a lady who walks in for a glass of water at the cooler and sometimes waters the plants.
//
// Each visitor is a list of steps on the clock: where it should be (a named spot that scene.js resolves on the current
// layout, so a resize mid-walk stays right) and its pose. scene.js draws the current step's spot, and Herdr's native
// transition (left, `dur` ms, linear) moves it there; tick() only has to notice when a step starts or a visitor leaves.

const MIN = 60000;
export const LADY_W = 40, LADY_H = 84, LADY_SPEED = 0.03; // units per ms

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

export class Visitors {
  constructor(now = Date.now()) {
    this.list = [];
    this.birdsAt = now + 15000 + Math.random() * 30000;
    // The last plane, UFO and lady slots already seen, so starting the app mid-slot doesn't fire one at once.
    this.plane = Math.floor(now / (5 * MIN));
    this.ufo = Math.floor(now / (60 * MIN));
    this.lady = Math.floor(now / (120 * MIN));
  }

  // Starts visitors that are due and ends the ones done. True when something to draw changed.
  tick(now, layout) {
    let changed = false;
    const start = (v) => { v.t0 = now; v.k = 0; this.list.push(v); changed = true; };
    const date = new Date(now), h = date.getHours() + date.getMinutes() / 60, day = h >= 6 && h < 20;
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
    for (const v of this.list) {
      const t = now - v.t0;
      let k = v.k;
      while (k + 1 < v.steps.length && t >= v.steps[k + 1].at) k++;
      if (k !== v.k) { v.k = k; changed = true; }
    }
    const before = this.list.length;
    this.list = this.list.filter((v) => now - v.t0 < v.end);
    return changed || this.list.length !== before;
  }

  // What scene.js draws: each visitor at its current step.
  view() {
    return this.list.map((v) => ({ id: v.id, kind: v.kind, y: v.y, dir: v.dir, ...v.steps[v.k] }));
  }
}
