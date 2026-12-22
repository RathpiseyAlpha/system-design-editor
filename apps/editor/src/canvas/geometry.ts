// Isometric geometry, ported from the design page's renderer (design/design-system.html). Pure functions, no DOM.
// Ground grid cells (the file's units) project to the screen: one cell is IX px across and IY px down at 100% zoom.
import { roleInfo, type DEdge, type Diagram, type DNode, type Shape } from '@archboard/engine';

export const IX = 34.64;
export const IY = 20;
export const LIFT = 28; // connections run in midair, at half the height of a box (decision 65)
export const RB = 5; // rounded outer corners of box, low box and plate blocks (tokens.css --r-block)
export const STK = 30; // icon sticker size (tokens.css --sticker-size)
export const ISO_REPLICA_SCALE = 0.72;

export type Pt = [number, number];

/** Ground cell -> screen point (at zoom 1, before pan). */
export const P = (gx: number, gy: number): Pt => [(gx - gy) * IX, (gx + gy) * IY];

/** Screen point -> ground cell (the inverse of P). */
export const toGround = (x: number, y: number): Pt => [(x / IX + y / IY) / 2, (y / IY - x / IX) / 2];

/**
 * How ground cells reach the screen. The 3D view uses the isometric P above; the flat view looks straight down, so a cell is
 * a FLAT_CELL square and connections have no lift. Everything else (the file, routing, snapping) is shared.
 */
export interface Projection { flat: boolean; P: (gx: number, gy: number) => Pt; toGround: (x: number, y: number) => Pt; lift: number }
export const ISO: Projection = { flat: false, P, toGround, lift: LIFT };
export const FLAT_CELL = 44;
export const FLAT: Projection = { flat: true, P: (gx, gy) => [gx * FLAT_CELL, gy * FLAT_CELL], toGround: (x, y) => [x / FLAT_CELL, y / FLAT_CELL], lift: 0 };
export const projectionOf = (flat: boolean): Projection => (flat ? FLAT : ISO);

/** Snap a ground coordinate to the half cell. */
export const snap = (v: number, step = 0.5): number => Math.round(v / step) * step;

export interface BoxShape { s: number; h: number }
export interface CylShape { r: number; h: number }
export const SHAPES: Record<Shape, BoxShape | CylShape> = {
  box: { s: 0.9, h: 56 },
  server: { s: 0.9, h: 60 }, // a rack server: three units with grooves, a status light, a drive bay and vents
  low: { s: 0.95, h: 42 },
  plate: { s: 1.2, h: 14 },
  cyl: { r: 1.05, h: 46 },
};
export const isCyl = (sh: BoxShape | CylShape): sh is CylShape => 'r' in sh;

/** Half the footprint of a block, in cells: how far a connection stops short of its centre. */
export function radiusOf(role: string): number {
  const sh = SHAPES[roleInfo(role).shape];
  return isCyl(sh) ? sh.r : sh.s;
}

export function replicaBox([x, y]: Pt, proj: Projection): Box {
  const [sx, sy] = proj.P(x, y);
  return proj.flat
    ? { x0: sx - 18, x1: sx + 18, y0: sy - 18, y1: sy + 18 }
    : { x0: sx - 26 * ISO_REPLICA_SCALE, x1: sx + 26 * ISO_REPLICA_SCALE, y0: sy - 36 * ISO_REPLICA_SCALE, y1: sy + 14 * ISO_REPLICA_SCALE };
}

/** Reserve small simulation-only slots near each pool. A slot belongs to the same zone as its owner. */
export function replicaSlots(diagram: Diagram, proj: Projection): Map<string, Pt[]> {
  const radius = 0.42;
  const slots = new Map<string, Pt[]>(), occupied: Pt[] = [];
  const zones = new Map(diagram.zones.map((zone) => [zone.id, zone]));
  const bodies = diagram.nodes.map((node) => ({ node, radius: radiusOf(node.role), box: blockBox(node, proj) }));
  for (const node of diagram.nodes) {
    if (!node.sim?.autoscale || node.sim.autoscale.mode === 'vertical' || node.role === 'function') continue;
    const zone = node.zone ? zones.get(node.zone) : undefined;
    const candidates: Pt[] = [];
    for (let x = -7; x <= 7; x++) for (let y = -7; y <= 7; y++) {
      const cx = node.x + x * 0.75, cy = node.y + y * 0.75;
      if (zone && (cx - radius < zone.x || cy - radius < zone.y || cx + radius > zone.x + zone.w || cy + radius > zone.y + zone.h)) continue;
      // Avoid crossing into a nested subnet, or occupying a zone for a pool drawn outside one.
      if (diagram.zones.some((other) => other.id !== zone?.id && (!zone || other.parent === zone.id)
        && cx + radius > other.x && cy + radius > other.y && cx - radius < other.x + other.w && cy - radius < other.y + other.h)) continue;
      if (bodies.some(({ node: other, radius: extent }) => {
        const distance = radius + extent + 0.18;
        return Math.abs(other.x - cx) < distance && Math.abs(other.y - cy) < distance;
      })) continue;
      const box = replicaBox([cx, cy], proj);
      if (bodies.some((body) => overlaps(box, body.box))) continue;
      candidates.push([cx, cy]);
    }
    const rank = ([x, y]: Pt) => Math.hypot(x - node.x, y - node.y) + ((x + y < node.x + node.y) ? 0.2 : 0);
    candidates.sort((a, b) => rank(a) - rank(b));
    const picked: Pt[] = [];
    for (const [x, y] of candidates) {
      const box = replicaBox([x, y], proj);
      if (occupied.some((point) => overlaps(box, replicaBox(point, proj)))) continue;
      const point: Pt = [x, y];
      picked.push(point);
      occupied.push(point);
      if (picked.length === 6) break;
    }
    slots.set(node.id, picked);
  }
  return slots;
}

export const f = (n: number): number => Math.round(n * 10) / 10;
export const pts = (a: Pt[]): string => a.map(([x, y]) => `${f(x)},${f(y)}`).join(' ');

/** A closed polygon with every corner rounded by r (quadratic corners). */
export function rounded(points: Pt[], r: number): string {
  const n = points.length;
  let d = '';
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n]!, p1 = points[i]!, p2 = points[(i + 1) % n]!;
    const v1: Pt = [p0[0] - p1[0], p0[1] - p1[1]], v2: Pt = [p2[0] - p1[0], p2[1] - p1[1]];
    const l1 = Math.hypot(...v1), l2 = Math.hypot(...v2), rr = Math.min(r, l1 / 2, l2 / 2);
    const a: Pt = [p1[0] + (v1[0] / l1) * rr, p1[1] + (v1[1] / l1) * rr];
    const b: Pt = [p1[0] + (v2[0] / l2) * rr, p1[1] + (v2[1] / l2) * rr];
    d += `${i ? 'L' : 'M'}${f(a[0])} ${f(a[1])} Q${f(p1[0])} ${f(p1[1])} ${f(b[0])} ${f(b[1])} `;
  }
  return d + 'Z';
}

/** Width of a pill label (JetBrains Mono 12px semibold: about 7.25 px per character). */
export const pillWidth = (text: string, sub = '', icon = false): number => (text.length + (sub ? sub.length + 2 : 0)) * 7.25 + 18 + (icon ? 20 : 0);

/** How far a card's name and kind reach below the card in the flat view. */
export const FLAT_LABEL = 37;

// ---------------------------------------------------------------- connection routing (SPEC section 6: no bends in the file)

const cut = (q: Pt, to: Pt, d: number): Pt => {
  const dx = to[0] - q[0], dy = to[1] - q[1], l = Math.hypot(dx, dy) || 1;
  return [q[0] + (dx / l) * d, q[1] + (dy / l) * d];
};
const segLen = (a: Pt, b: Pt): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Does an axis-aligned segment pass through the square around a block? */
function hits(a: Pt, b: Pt, c: Pt, half: number): boolean {
  const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
  const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  return x1 >= c[0] - half && x0 <= c[0] + half && y1 >= c[1] - half && y0 <= c[1] + half;
}

/** The paths along the grid axes from A to B: straight, or two L shapes and two Z shapes. */
function gridPaths(A: Pt, B: Pt): Pt[][] {
  if (A[0] === B[0] || A[1] === B[1]) return [[A, B]];
  const mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2;
  return [[A, [B[0], A[1]], B], [A, [A[0], B[1]], B], [A, [mx, A[1]], [mx, B[1]], B], [A, [A[0], my], [B[0], my], B]];
}

/**
 * Route one connection for the plan in a downloaded review file (sim/reviewExport.ts); the canvas uses routeLines. Tries a straight line, two L shapes and two Z shapes, drops any
 * whose first or last part is too short to leave room for the arrow, and keeps the one that crosses the fewest other blocks,
 * then the fewest turns. The ends are pulled back to the edges of the two blocks. Falls back to a straight diagonal.
 */
export function route(from: DNode, to: DNode, nodes: DNode[]): Pt[] {
  const A: Pt = [from.x, from.y], B: Pt = [to.x, to.y];
  const rA = radiusOf(from.role), rB = radiusOf(to.role);
  const cands = gridPaths(A, B);
  const others = nodes.filter((n) => n.id !== from.id && n.id !== to.id);
  let best: Pt[] | null = null, bestScore = Infinity;
  for (const c of cands) {
    if (segLen(c[0]!, c[1]!) <= rA + 0.15 || segLen(c[c.length - 2]!, c[c.length - 1]!) <= rB + 0.45) continue;
    let crossings = 0;
    for (let i = 1; i < c.length; i++) for (const o of others) if (hits(c[i - 1]!, c[i]!, [o.x, o.y], radiusOf(o.role) + 0.1)) crossings++;
    const score = crossings * 100 + (c.length - 2);
    if (score < bestScore) { bestScore = score; best = c; }
  }
  const p = (best ?? [A, B]).map((q) => [...q] as Pt);
  p[0] = cut(p[0]!, p[1]!, rA + 0.05);
  p[p.length - 1] = cut(p[p.length - 1]!, p[p.length - 2]!, rB + 0.28);
  return p;
}

// ---------------------------------------------------------------- lines on the canvas (decision 65)

/** A connection's path on the ground, from the centre of one block to the centre of the other. */
export interface Line { edge: DEdge; from: DNode; to: DNode; path: Pt[] }

/** Cells between two lines that would otherwise lie on top of each other, and how far such a bundle may spread. */
const LANE = 0.38, SPREAD = 1.4;

/** How much of two parts of a path lie along the same line, in cells. */
function shared(a: Pt, b: Pt, c: Pt, d: Pt): number {
  for (const along of [0, 1] as const) {
    const across = along ? 0 : 1;
    if (Math.abs(a[across] - b[across]) > 1e-6 || Math.abs(c[across] - d[across]) > 1e-6 || Math.abs(a[across] - c[across]) > 0.3) continue;
    return Math.max(0, Math.min(Math.max(a[along], b[along]), Math.max(c[along], d[along])) - Math.max(Math.min(a[along], b[along]), Math.min(c[along], d[along])));
  }
  return 0;
}

/**
 * Route every connection along the grid axes, shortest first, from centre to centre. Of the candidate paths a line takes the
 * one that crosses the fewest blocks, shows its arrowhead (no nearer block in front of it, and a last part long enough to
 * point at the block), shares the least with lines from other blocks, and turns least. Lines from one block may share a path; lines from
 * different blocks that still do are moved apart into lanes.
 */
export function routeLines(nodes: DNode[], edges: DEdge[], proj: Projection = ISO): Line[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const lines = edges.flatMap((edge): Line[] => {
    const from = byId.get(edge.from), to = byId.get(edge.to);
    return from && to ? [{ edge, from, to, path: [] }] : [];
  });
  const size = (l: Line) => Math.abs(l.from.x - l.to.x) + Math.abs(l.from.y - l.to.y);
  const bodies = nodes.map((n) => ({ n, half: radiusOf(n.role) + 0.1, hull: standsAbove(n, proj) ? hullOf(n, proj, 1) : null }));
  const done: { from: DNode; path: Pt[]; x0: number; y0: number; x1: number; y1: number }[] = [];
  for (const line of [...lines].sort((a, b) => size(a) - size(b) || (a.edge.id < b.edge.id ? -1 : 1))) {
    const { from, to } = line, rA = radiusOf(from.role), rB = radiusOf(to.role);
    let best = Infinity;
    for (const path of gridPaths([from.x, from.y], [to.x, to.y])) {
      const n = path.length, [y, z] = [path[n - 2]!, path[n - 1]!], last = segLen(y, z);
      let score = n - 2;
      if (n > 2 && segLen(path[0]!, path[1]!) < rA + 1) score += 6;
      if (n > 2 && last < rB + 1.3) score += 14;
      // Where the arrowhead would be: a block standing in front of it would hide it.
      const k = (rB + 0.7) / (last || 1), spot: Pt = [z[0] + (y[0] - z[0]) * k, z[1] + (y[1] - z[1]) * k], at = proj.P(...spot);
      if (bodies.some((b) => b.n !== from && b.n !== to && b.hull && Math.abs(b.n.x - spot[0]) < 5 && Math.abs(b.n.y - spot[1]) < 5 && behind(spot, b.n, proj) && insideHull([at[0], at[1] - proj.lift], b.hull))) score += 20;
      let most = 0;
      for (let i = 1; i < n && score < best; i++) {
        const [p, q] = [path[i - 1]!, path[i]!], x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), y0 = Math.min(p[1], q[1]), y1 = Math.max(p[1], q[1]);
        for (const b of bodies) if (b.n.x > x0 - 2 && b.n.x < x1 + 2 && b.n.y > y0 - 2 && b.n.y < y1 + 2 && b.n !== from && b.n !== to && hits(p, q, [b.n.x, b.n.y], b.half)) score += 100;
        for (const o of done) if (o.from !== from && o.x1 > x0 - 1 && o.x0 < x1 + 1 && o.y1 > y0 - 1 && o.y0 < y1 + 1) for (let j = 1; j < o.path.length; j++) most = Math.max(most, shared(path[i - 1]!, path[i]!, o.path[j - 1]!, o.path[j]!));
      }
      score += 2 * most; // they get lanes, so this is a matter of tidiness
      if (score < best - 1e-9) { best = score; line.path = path.map((q) => [...q] as Pt); }
    }
    const xs = line.path.map((q) => q[0]), ys = line.path.map((q) => q[1]);
    done.push({ from, path: line.path, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
  }
  separate(lines);
  return lines;
}

/** Move lines from different blocks that run along the same grid line into lanes side by side. */
function separate(lines: Line[]): void {
  interface Part { line: Line; i: number; at: number; lo: number; hi: number; side: number; order: number; group: number }
  for (const along of [0, 1] as const) {
    const across = along ? 0 : 1, parts: Part[] = [];
    for (const line of lines) for (let i = 1; i < line.path.length; i++) {
      const [a, b] = [line.path[i - 1]!, line.path[i]!];
      if (Math.abs(a[across] - b[across]) > 1e-6 || Math.abs(a[along] - b[along]) < 1e-6) continue;
      const before = line.path[i - 2], after = line.path[i + 1], at = a[across];
      parts.push({ line, i, at, lo: Math.min(a[along], b[along]), hi: Math.max(a[along], b[along]), group: parts.length,
        // Which side the line comes from and leaves to decides its lane. When it crosses over, the one that joins last takes
        // the lane next to where it comes from, so lines that end together do not cross.
        side: (before ? before[across] - at : 0) + (after ? after[across] - at : 0),
        order: before && after ? a[along] * (before[across] < at ? 1 : -1) * (a[along] < b[along] ? -1 : 1) : 0 });
    }
    parts.sort((a, b) => a.at - b.at || a.lo - b.lo);
    const root = (i: number): number => { while (parts[i]!.group !== i) i = parts[i]!.group; return i; };
    parts.forEach((p, i) => { p.group = i; });
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length && parts[j]!.at - parts[i]!.at < 0.2; j++) {
      if (Math.min(parts[i]!.hi, parts[j]!.hi) - Math.max(parts[i]!.lo, parts[j]!.lo) > 0.3) parts[root(j)]!.group = root(i);
    }
    const groups = new Map<number, Part[]>();
    parts.forEach((p, i) => { const r = root(i); groups.set(r, [...(groups.get(r) ?? []), p]); });
    for (const group of groups.values()) {
      // One lane for each block the lines come from; two connections between the same two blocks get a lane each.
      const lanes = new Map<string, Part[]>();
      for (const p of group) {
        const twin = group.some((o) => o.line !== p.line && o.line.from === p.line.from && o.line.to === p.line.to);
        const key = twin ? `${p.line.edge.from} ${p.line.edge.id}` : p.line.edge.from;
        lanes.set(key, [...(lanes.get(key) ?? []), p]);
      }
      if (lanes.size < 2) continue;
      const mean = (l: Part[], of: (p: Part) => number) => l.reduce((t, p) => t + of(p), 0) / l.length;
      const centre = mean(group, (p) => p.at), step = Math.min(LANE, SPREAD / (lanes.size - 1));
      const rank = [...lanes].map(([key, lane]) => ({ key, lane, side: Math.round(mean(lane, (p) => p.side) * 1e6), order: mean(lane, (p) => p.order) }));
      rank.sort((a, b) => a.side - b.side || a.order - b.order || (a.key < b.key ? -1 : 1)).forEach(({ lane }, k) => {
        const at = centre + (k - (lanes.size - 1) / 2) * step;
        for (const p of lane) { p.line.path[p.i - 1]![across] = at; p.line.path[p.i]![across] = at; }
      });
    }
  }
}

/** Is a block tall enough to hide a line? Users and other plates lie below it; from above, every card hides it. */
export const standsAbove = (n: DNode, proj: Projection): boolean => proj.flat || SHAPES[roleInfo(n.role).shape].h >= proj.lift;

/** Is a point at the height of the lines behind this block (further from the viewer than its front faces)? */
export const behind = (g: Pt, n: DNode, proj: Projection): boolean => {
  const r = radiusOf(n.role);
  return proj.flat || (g[0] < n.x + r && g[1] < n.y + r);
};

/** The outline a block shows on screen, a convex polygon, grown by `grow` pixels. Kept per block: only a moved block is new. */
export function hullOf(n: DNode, proj: Projection, grow = 0): Pt[] {
  let kept = HULLS.get(n);
  if (!kept) HULLS.set(n, (kept = new Map()));
  const key = `${proj.flat} ${grow}`, hull = kept.get(key) ?? outline(n, proj, grow);
  kept.set(key, hull);
  return hull;
}
const HULLS = new WeakMap<DNode, Map<string, Pt[]>>();
function outline(n: DNode, proj: Projection, grow: number): Pt[] {
  const sh = SHAPES[roleInfo(n.role).shape], [cx, cy] = proj.P(n.x, n.y);
  const arc = (rx: number, ry: number, y: number, from: number): Pt[] => Array.from({ length: 13 }, (_, i) => {
    const a = (from + i / 12) * Math.PI;
    return [cx + rx * Math.cos(a), y + ry * Math.sin(a)];
  });
  if (proj.flat) {
    const s = (isCyl(sh) ? sh.r : sh.s) * FLAT_CELL + grow;
    return isCyl(sh) ? [...arc(s, s, cy, 0), ...arc(s, s, cy, 1)] : [[cx - s, cy - s], [cx + s, cy - s], [cx + s, cy + s], [cx - s, cy + s]];
  }
  if (isCyl(sh)) {
    const rx = Math.SQRT2 * sh.r * IX + grow, ry = Math.SQRT2 * sh.r * IY + grow;
    return [...arc(rx, ry, cy, 0), ...arc(rx, ry, cy - sh.h, 1)];
  }
  const a = 2 * sh.s * IX + grow, b = 2 * sh.s * IY + grow * 1.15;
  return [[cx, cy - sh.h - b], [cx + a, cy - sh.h], [cx + a, cy], [cx, cy + b], [cx - a, cy], [cx - a, cy - sh.h]];
}

/** The part of a straight line from a to b that lies inside a convex polygon, as fractions of its length (or null). */
export function insideOf(a: Pt, b: Pt, poly: Pt[]): Pt | null {
  let t0 = 0, t1 = 1, turn = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!, q = poly[(i + 1) % poly.length]!;
    turn += p[0] * q[1] - q[0] * p[1];
  }
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!, q = poly[(i + 1) % poly.length]!, s = turn > 0 ? 1 : -1;
    const side = (z: Pt) => s * ((q[0] - p[0]) * (z[1] - p[1]) - (q[1] - p[1]) * (z[0] - p[0]));
    const da = side(a), db = side(b);
    if (da < 0 && db < 0) return null;
    if (da < 0) t0 = Math.max(t0, da / (da - db));
    else if (db < 0) t1 = Math.min(t1, da / (da - db));
    if (t0 > t1) return null;
  }
  return [t0, t1];
}
export const insideHull = (p: Pt, poly: Pt[]): boolean => insideOf(p, p, poly) !== null;

/** Screen-space box around everything in a diagram (blocks with their height and labels, zone plates, lines). */
export function bounds(d: Diagram, proj: Projection = ISO): { x0: number; y0: number; w: number; h: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const z of d.zones) for (const [gx, gy] of [[z.x, z.y], [z.x + z.w, z.y], [z.x + z.w, z.y + z.h], [z.x, z.y + z.h]] as Pt[]) {
    const [x, y] = proj.P(gx, gy);
    add(x, y - (proj.flat ? 16 : 30));
    add(x, y + (proj.flat ? 16 : 12));
  }
  for (const n of d.nodes) {
    const [x, y] = proj.P(n.x, n.y);
    if (proj.flat) {
      const hs = radiusOf(n.role) * FLAT_CELL;
      add(x - Math.max(hs, 50), y - hs - 6);
      add(x + Math.max(hs, 50), y + hs + 40);
    } else {
      add(x - 66, y - 120);
      add(x + 66, y + 66);
    }
  }
  for (const { path } of routeLines(d.nodes, d.edges, proj)) for (const q of path.slice(1, -1)) {
    const [x, y] = proj.P(...q);
    add(x - 8, y - proj.lift - 8);
    add(x + 8, y + 8);
  }
  if (!isFinite(x0)) return { x0: -200, y0: -150, w: 400, h: 300 };
  return { x0, y0, w: x1 - x0, h: y1 - y0 };
}

/** Back-to-front order for painting: blocks further back (smaller x + y) first. Ties broken by id for a stable order. */
export const paintOrder = (a: DNode, b: DNode): number => a.x + a.y - (b.x + b.y) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// ---------------------------------------------------------------- rotate view (M1 slice 5): the camera turns, the file does not

export type Turn = 0 | 1 | 2 | 3;

/** A ground point as seen after turning the view `r` quarter turns. */
export function rot(x: number, y: number, r: Turn): Pt {
  switch (r) {
    case 1: return [-y, x];
    case 2: return [-x, -y];
    case 3: return [y, -x];
    default: return [x, y];
  }
}
/** The ground point in the file for a point seen in a view turned `r` quarter turns (the inverse of rot). */
export const unrot = (x: number, y: number, r: Turn): Pt => rot(x, y, ((4 - r) % 4) as Turn);

/** A rectangle on the ground (x, y, w, h) after turning by r: both corners turn, then x, y is the smaller corner again. */
export function rotRect(z: { x: number; y: number; w: number; h: number }, r: Turn): { x: number; y: number; w: number; h: number } {
  const [ax, ay] = rot(z.x, z.y, r), [bx, by] = rot(z.x + z.w, z.y + z.h, r);
  return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
}
export const unrotRect = (z: { x: number; y: number; w: number; h: number }, r: Turn) => rotRect(z, ((4 - r) % 4) as Turn);

/** The diagram as the turned view sees it: positions and zone rectangles turned, everything else the same. */
export function rotateDiagram(d: Diagram, r: Turn): Diagram {
  if (r === 0) return d;
  return {
    ...d,
    nodes: d.nodes.map((n) => { const [x, y] = rot(n.x, n.y, r); return { ...n, x, y }; }),
    zones: d.zones.map((z) => ({ ...z, ...rotRect(z, r) })),
  };
}

// ---------------------------------------------------------------- label placement (M1 slice 5)

export interface Box { x0: number; y0: number; x1: number; y1: number }
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const pillBox = (x: number, y: number, w: number): Box => ({ x0: x - w / 2 - 3, y0: y - 13, x1: x + w / 2 + 3, y1: y + 13 });

/** The screen box a block covers (body, sticker on top, name pill under a plate). */
export function blockBox(n: DNode, proj: Projection = ISO): Box {
  if (proj.flat) {
    // The card, and its name and kind under it.
    const [cx, cy] = proj.P(n.x, n.y), hs = radiusOf(n.role) * FLAT_CELL;
    return { x0: cx - Math.max(hs, 46), y0: cy - hs - 4, x1: cx + Math.max(hs, 46), y1: cy + hs + 36 };
  }
  const shape = roleInfo(n.role).shape, sh = SHAPES[shape];
  const [cx, cy] = P(n.x, n.y);
  const a = isCyl(sh) ? Math.SQRT2 * sh.r * IX : 2 * sh.s * IX, b = isCyl(sh) ? Math.SQRT2 * sh.r * IY : 2 * sh.s * IY;
  return { x0: cx - a, y0: cy - sh.h - b - 4, x1: cx + a, y1: cy + b + (shape === 'plate' ? 34 : 4) };
}

/** About how far a box is from a line, in pixels. */
function gapTo(b: Box, p: Pt, q: Pt): number {
  let gap = Infinity;
  for (let i = 0; i <= 8; i++) {
    const x = p[0] + ((q[0] - p[0]) * i) / 8, y = p[1] + ((q[1] - p[1]) * i) / 8;
    gap = Math.min(gap, Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1)));
  }
  return gap;
}

/** A label to place: its width, where it may go (best first), and all lines: it stays by its own and off the others. */
export interface LabelAsk { id: string; width: number; at: Pt[]; lines?: { id: string; a: Pt; b: Pt }[] }
/** Something a label must keep clear of. When no place is free, covering an arrow counts for much more than a block. */
export interface Cover extends Box { weight?: number }

/**
 * Place pill labels: each takes the first of its candidate points where it covers nothing and no label placed before it, or
 * the one that covers least when none is free. Asks are placed in order.
 */
export function placeLabels(asks: LabelAsk[], covers: Cover[]): Map<string, Pt> {
  const placed: Cover[] = [...covers];
  const out = new Map<string, Pt>();
  for (const ask of asks) {
    const own = (ask.lines ?? []).filter((l) => l.id === ask.id);
    let at = ask.at[0]!, least = Infinity;
    for (const [x, y] of ask.at) {
      const b = pillBox(x, y, ask.width);
      let cost = 0;
      for (const o of placed) if (overlaps(b, o)) cost += (o.weight ?? 1) * (Math.min(b.x1, o.x1) - Math.max(b.x0, o.x0)) * (Math.min(b.y1, o.y1) - Math.max(b.y0, o.y0));
      // Far from its own line it would seem to belong to another: covering a corner of a block is better than that.
      if (own.length && cost < least) cost += 15 * Math.max(0, Math.min(...own.map((l) => gapTo(b, l.a, l.b))) - 14);
      for (const l of ask.lines ?? []) {
        if (l.id === ask.id || cost >= least || Math.max(l.a[0], l.b[0]) < b.x0 || Math.min(l.a[0], l.b[0]) > b.x1 || Math.max(l.a[1], l.b[1]) < b.y0 || Math.min(l.a[1], l.b[1]) > b.y1) continue;
        const t = insideOf(l.a, l.b, [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]]);
        if (t) cost += 30 * (t[1] - t[0]) * segLen(l.a, l.b);
      }
      if (cost < least) { least = cost; at = [x, y]; }
      if (cost === 0) break;
    }
    out.set(ask.id, at);
    placed.push(pillBox(at[0], at[1], ask.width));
  }
  return out;
}

/**
 * Where a connection's label may go, best first: on the middle of each straight part (longest first), on its thirds, then
 * beside it. On a part so short that the label would hide most of it, beside comes first.
 */
export function edgeLabelCandidates(runs: Pt[][], width: number): Pt[] {
  const segs = runs.flatMap((run) => run.slice(1).map((q, i) => ({ p: run[i]!, q, L: segLen(run[i]!, q) }))).sort((a, b) => b.L - a.L);
  const at = (s: { p: Pt; q: Pt }, t: number): Pt => [s.p[0] + (s.q[0] - s.p[0]) * t, s.p[1] + (s.q[1] - s.p[1]) * t];
  const slope = (s: { p: Pt; q: Pt }) => ({ dx: Math.abs(s.q[0] - s.p[0]), dy: Math.abs(s.q[1] - s.p[1]) });
  const short = segs.filter((s) => { const { dx, dy } = slope(s); return s.L < Math.min(dx ? (width * s.L) / dx : Infinity, dy ? (22 * s.L) / dy : Infinity) + 28; });
  const long = segs.filter((s) => !short.includes(s));
  const beside = (s: { p: Pt; q: Pt; L: number }): Pt[] => {
    const { dx, dy } = slope(s), side = width / 2 + 14, over = 18 + (dx ? Math.min(dy / dx, 1) * (width / 2) : 0);
    // A leaning line has room at its corners: the label's end stands next to the line there.
    const down = (s.q[0] - s.p[0]) * (s.q[1] - s.p[1]) >= 0 ? 10 : -10, leans = dy > dx * 0.2 && dy < dx * 2;
    if (s.L < 1) return [[s.p[0], s.p[1] - 27], [s.p[0], s.p[1] + 27], [s.p[0] + side + 4, s.p[1]], [s.p[0] - side - 4, s.p[1]]]; // a round arrow
    return [0.5, 0.25, 0.75].flatMap((t): Pt[] => {
      const [x, y] = at(s, t), ends: Pt[] = [[x + side, y - down], [x - side, y + down]];
      return dy > dx * 2 ? [[x + side, y], [x - side, y]] : [...(leans ? ends : []), [x, y - over], [x, y + over]];
    });
  };
  const on = (list: typeof segs) => [...list.map((s) => at(s, 0.5)), ...list.flatMap((s) => [at(s, 1 / 3), at(s, 2 / 3)])];
  return [...on(long), ...segs.flatMap(beside), ...on(short)];
}
