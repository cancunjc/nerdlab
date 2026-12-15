// NERDLAB: plans a walk for a nerd on a break from its desk to the water cooler, around the other
// nerds instead of a straight line through them. Points are the walker box's top-left in the
// office panel's coordinates (the same box the figure is drawn in), not the figure's feet.

const STEP = 4;
const DIAG = Math.SQRT2;

// Inflated rectangles in "walker box top-left" space: a walker may not put its centre/top inside one.
function obstacles(desks, skip, petW, PET) {
  const hw = PET * 0.95; // half width of a monito + half width of the walker
  const up = PET * 1.45; // monito top + walker's height above its box top
  const down = PET * 1.23; // monito bottom + walker's box top below it
  return desks.filter((d) => d.addr !== skip).map((d) => {
    const cx = d.left + petW / 2;
    return { x0: cx - hw, x1: cx + hw, y0: d.top - up, y1: d.top + down };
  });
}

const inside = (p, r) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;

// The cooler's usual spot, nudged along the wall until it is clear of a desk in front of it.
function goalAt(env, rects) {
  const { W, horizon, cooler, PET, petW } = env;
  const top = Math.round(horizon + 2 - PET * 1.12);
  const base = Math.round(cooler.x - petW * 0.78);
  const fits = (left) => {
    if (left < 0 || left > W - petW) return false;
    const p = { x: left + petW / 2, y: top };
    return !rects.some((r) => inside(p, r));
  };
  if (fits(base)) return { left: base, top };
  const span = Math.max(W, petW * 3);
  for (let d = STEP; d <= span; d += STEP) {
    if (fits(base - d)) return { left: base - d, top };
    if (fits(base + d)) return { left: base + d, top };
  }
  return { left: base, top };
}

// True if the segment a -> b stays out of every rectangle (sampled finely; paths are short).
function clear(a, b, rects) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  if (len < 0.01) return true;
  const n = Math.max(1, Math.ceil(len / 1.5));
  for (let k = 1; k < n; k++) {
    const t = k / n;
    const p = { x: a.x + dx * t, y: a.y + dy * t };
    for (const r of rects) if (inside(p, r)) return false;
  }
  return true;
}

// A* on a small 4 px grid. Returns path points (state space: x = box left + petW/2, y = box top).
function search(start, goal, rects, W, H, PET, petW, step) {
  const xMin = petW / 2, xMax = W - petW / 2;
  const yMin = -PET * 0.25, yMax = H - PET * 0.6;
  const nx = Math.max(1, Math.floor((xMax - xMin) / step) + 1);
  const ny = Math.max(1, Math.floor((yMax - yMin) / step) + 1);
  const n = nx * ny;
  const blocked = new Uint8Array(n);
  for (const r of rects) {
    const i0 = Math.max(0, Math.ceil((r.x0 - xMin) / step));
    const i1 = Math.min(nx - 1, Math.floor((r.x1 - xMin) / step));
    const j0 = Math.max(0, Math.ceil((r.y0 - yMin) / step));
    const j1 = Math.min(ny - 1, Math.floor((r.y1 - yMin) / step));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) blocked[j * nx + i] = 1;
  }
  const toGrid = (p) => {
    const ix = Math.max(0, Math.min(nx - 1, Math.round((p.x - xMin) / step)));
    const iy = Math.max(0, Math.min(ny - 1, Math.round((p.y - yMin) / step)));
    const idx = iy * nx + ix;
    if (!blocked[idx]) return idx;
    for (let rad = 1; rad <= 6; rad++) {
      let best = -1, bd = Infinity;
      for (let dj = -rad; dj <= rad; dj++) for (let di = -rad; di <= rad; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== rad) continue;
        const x = ix + di, y = iy + dj;
        if (x < 0 || y < 0 || x >= nx || y >= ny) continue;
        const ii = y * nx + x;
        if (!blocked[ii]) {
          const d = di * di + dj * dj;
          if (d < bd) { bd = d; best = ii; }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  };
  const startIdx = toGrid(start), goalIdx = toGrid(goal);
  if (startIdx < 0 || goalIdx < 0) return null;
  if (startIdx === goalIdx) return [{ x: start.x, y: start.y }, { x: goal.x, y: goal.y }];
  const g = new Float32Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const heapIdx = [], heapF = [];
  const push = (idx, f) => {
    let k = heapIdx.length;
    heapIdx.push(idx); heapF.push(f);
    while (k > 0) {
      const parent = (k - 1) >> 1;
      if (heapF[parent] <= f) break;
      heapIdx[k] = heapIdx[parent]; heapF[k] = heapF[parent];
      heapIdx[parent] = idx; heapF[parent] = f;
      k = parent;
    }
  };
  const pop = () => {
    const top = heapIdx[0];
    const li = heapIdx.pop(), lf = heapF.pop();
    if (heapIdx.length) {
      let k = 0;
      heapIdx[0] = li; heapF[0] = lf;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= heapIdx.length) break;
        if (c + 1 < heapIdx.length && heapF[c + 1] < heapF[c]) c++;
        if (heapF[c] >= heapF[k]) break;
        [heapIdx[k], heapIdx[c]] = [heapIdx[c], heapIdx[k]];
        [heapF[k], heapF[c]] = [heapF[c], heapF[k]];
        k = c;
      }
    }
    return top;
  };
  const gi = goalIdx % nx, gj = Math.floor(goalIdx / nx);
  const h = (idx) => {
    const dx = Math.abs((idx % nx) - gi), dy = Math.abs(Math.floor(idx / nx) - gj);
    return dx + dy + (DIAG - 2) * Math.min(dx, dy);
  };
  g[startIdx] = 0;
  push(startIdx, h(startIdx));
  let found = false;
  while (heapIdx.length) {
    const cur = pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goalIdx) { found = true; break; }
    const ci = cur % nx, cj = Math.floor(cur / nx);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = ci + di, nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
      const nidx = nj * nx + ni;
      if (blocked[nidx] || closed[nidx]) continue;
      if (di && dj && (blocked[nj * nx + ni] || blocked[cj * nx + ni])) continue;
      const ng = g[cur] + (di && dj ? DIAG : 1);
      if (ng >= g[nidx]) continue;
      g[nidx] = ng;
      came[nidx] = cur;
      push(nidx, ng + h(nidx));
    }
  }
  if (!found) return null;
  const grid = [];
  for (let cur = goalIdx; cur >= 0; cur = came[cur]) {
    grid.push({ x: xMin + (cur % nx) * step, y: yMin + Math.floor(cur / nx) * step });
    if (cur === startIdx) break;
  }
  grid.reverse();
  const raw = [{ x: start.x, y: start.y }, ...grid, { x: goal.x, y: goal.y }];
  // Drop points the raw path repeats and shortcut long clear stretches into a few straight legs.
  const pts = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    const last = pts[pts.length - 1];
    if (Math.hypot(raw[i].x - last.x, raw[i].y - last.y) > 0.05) pts.push(raw[i]);
  }
  const out = [pts[0]];
  let i = 0;
  while (i < pts.length - 1) {
    let j = pts.length - 1;
    while (j > i + 1 && !clear(pts[i], pts[j], rects)) j--;
    out.push(pts[j]);
    i = j;
  }
  return out;
}

// Returns the walker box positions from its desk to the cooler, as [{left, top}, ...].
export function planWalk(env, desks, addr) {
  const me = desks.find((d) => d.addr === addr);
  if (!me) return null;
  const { W, H, PET, petW } = env;
  const rects = obstacles(desks, addr, petW, PET);
  const goal = goalAt(env, rects);
  const start = { left: me.left, top: me.top };
  const toState = (p) => ({ x: p.left + petW / 2, y: p.top });
  const route = search(toState(start), toState(goal), rects, W, H, PET, petW, STEP);
  if (!route) return [{ left: start.left, top: start.top }, { left: goal.left, top: goal.top }];
  return route.map((p) => ({ left: Math.round(p.x - petW / 2), top: Math.round(p.y) }));
}
