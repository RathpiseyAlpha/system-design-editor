// How connections and zone names are drawn (decision 65): what can be seen of each line, its arrow, and a nameplate on each
// zone's own front edge. Pure functions over the geometry; the canvas and the home page's picture both use them.
import type { DEdge, Diagram, DNode, DZone } from '@archboard/engine';
import type { Look } from '../state/store.ts';
import {
  behind, blockBox, f, FLAT_CELL, FLAT_LABEL, hullOf, insideHull, insideOf, isCyl, IX, P as ISO_P, pillWidth, radiusOf, routeLines, SHAPES, standsAbove,
  type Box, type Cover, type Line, type Projection, type Pt,
} from './geometry.ts';
import { roleInfo } from '@archboard/engine';

/** Length of an arrowhead, half its width, and the gap between its point and the block, in pixels at 100 %. */
const HEAD = 14, HALF = 6.5, GAP = 3;
/** Radius of the round arrow that stands in for a line with no room. */
export const CHIP = 12;

// ---------------------------------------------------------------- text widths

/** Letters of the proportional faces, as fractions of the font size. The monospace face is 0.6 for every letter. */
const letter = (c: string): number => ("iljI.,:;|!'".includes(c) ? 0.28 : 'ftr()-/ "'.includes(c) ? 0.38 : 'mwMW@%'.includes(c) ? 0.88 : c >= 'A' && c <= 'Z' ? 0.65 : 0.57);
const FACE: Record<Look, { ui: number; name: number }> = {
  drafting: { ui: 0, name: 0 },             // JetBrains Mono
  'stress-lab': { ui: 0.95, name: 0.79 },   // Barlow, Barlow Condensed
  'transit-map': { ui: 1, name: 1.02 },     // Overpass
};
/** About how wide a text is on the canvas in this look. `role` is the interface face, or the face of block names. */
export function textWidth(text: string, size: number, look: Look, role: 'ui' | 'name' = 'ui'): number {
  const k = FACE[look][role];
  let w = 0;
  for (const c of text) w += c > '\u02ff' ? 1 : k ? letter(c) * k : 0.6;
  return w * size;
}
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
/** Cut a zone's name to n letters, keeping a short ending that tells it from its neighbours: "private-sub…-1a". */
function shortName(s: string, n: number): string {
  const tail = /[-_ ]\w{1,3}$/.exec(s)?.[0] ?? '';
  return s.length <= n ? s : n > tail.length + 4 ? s.slice(0, n - 1 - tail.length).trimEnd() + '…' + tail : clip(s, n);
}

// ---------------------------------------------------------------- lines

export interface LineShape {
  id: string;
  edge: DEdge;
  line: Line;
  /** The parts that can be seen, on screen; the last one ends inside the arrowhead. Empty when a round arrow stands alone. */
  runs: Pt[][];
  /** The arrowhead's outline, or null when it is out of sight. */
  head: Pt[] | null;
  /** A round arrow: there is no room for a line, or the arrowhead is behind another block. */
  chip: { at: Pt; angle: number } | null;
  /** Where the line starts on top of a low block. */
  foot: Pt | null;
  /** The parts to press: what can be seen, clear of every block, so a block under a line can still be pressed. */
  hit: Pt[][];
  /** What can be seen after `cells` along the path: used to draw a line only from where it leaves its neighbours. */
  from: (cells: number) => { runs: Pt[][]; head: Pt[] | null };
}

export interface LineOptions {
  look: Look;
  /** The product shown under a block's name, as wide as the text a line has to stop beside. */
  product: (n: DNode) => string;
}

const dist = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const boxOf = (points: Pt[]): Box => {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const [x, y] of points) { b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y); }
  return b;
};
const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const lengthOf = (run: Pt[]) => run.slice(1).reduce((t, q, i) => t + dist(run[i]!, q), 0);

/** Half the width of a block's name and product, with a little room. */
function nameHalf(n: DNode, proj: Projection, o: LineOptions): number {
  const most = proj.flat ? 16 : 13;
  const half = Math.max(textWidth(clip(n.label, most), 15, o.look, 'name'), textWidth(clip(o.product(n), proj.flat ? 16 : 14), 12, o.look)) / 2 + 6;
  return o.look === 'transit-map' ? Math.max(half, 52) : half; // the station sign
}

/** The names that lie outside their blocks (under a card, under a low block): lines pass behind them. */
function nameUnder(n: DNode, proj: Projection, o: LineOptions): Pt[] | null {
  const [cx, cy] = proj.P(n.x, n.y);
  if (proj.flat) {
    const top = cy + radiusOf(n.role) * FLAT_CELL, half = nameHalf(n, proj, o);
    return rect(cx - half, top, cx + half, top + FLAT_LABEL);
  }
  const { shape } = roleInfo(n.role), sh = SHAPES[shape];
  if (shape !== 'plate' || isCyl(sh)) return null;
  const half = pillWidth(clip(n.label, 16)) / 2 + 2, y = cy + 2 * sh.s * 20 + 20;
  return rect(cx - half, y - 13, cx + half, y + 13);
}

/** A path measured in cells from its start. */
class Track {
  readonly at: number[] = [0];
  constructor(readonly path: Pt[]) { for (let i = 1; i < path.length; i++) this.at.push(this.at[i - 1]! + dist(path[i - 1]!, path[i]!)); }
  get length() { return this.at[this.at.length - 1]!; }
  part(s: number): number { let i = 1; while (i < this.path.length - 1 && s >= this.at[i]!) i++; return i; }
  point(s: number): Pt { const i = this.part(s), a = this.at[i - 1]!, l = this.at[i]! - a; return mix(this.path[i - 1]!, this.path[i]!, l ? (s - a) / l : 0); }
  /** Points from s0 to s1, with the bends between them. */
  slice(s0: number, s1: number): Pt[] {
    const out = [this.point(s0)];
    for (let i = 1; i < this.path.length - 1; i++) if (this.at[i]! > s0 + 1e-6 && this.at[i]! < s1 - 1e-6) out.push(this.path[i]!);
    out.push(this.point(s1));
    return out;
  }
}

/** How far a path runs before it has left a region (given for each part of the path), from `start` on. */
function leave(track: Track, start: number, region: (i: number) => { poly: Pt[]; to: (g: Pt) => Pt } | null): number {
  let s = start;
  for (let i = track.part(s); i < track.path.length; i++) {
    const r = region(i), a = track.at[i - 1]!, b = track.at[i]!;
    if (!r) return s;
    const p = r.to(track.point(s)), t = insideOf(p, r.to(track.path[i]!), r.poly);
    if (!t || t[0] > 1e-6) return s;
    const out = s + (b - Math.max(a, s)) * t[1];
    if (t[1] < 1 - 1e-9) return out;
    s = b;
  }
  return s;
}

/** Take away stretches from a stretch. */
function minus(whole: Pt, cuts: Pt[]): Pt[] {
  const out: Pt[] = [];
  let s = whole[0];
  for (const [a, b] of [...cuts].sort((p, q) => p[0] - q[0])) {
    if (b <= s) continue;
    if (a >= whole[1]) break;
    if (a > s) out.push([s, a]);
    s = b;
  }
  if (s < whole[1]) out.push([s, whole[1]]);
  return out;
}

/** Shorten a run by `by` pixels at its end; also gives the point there. */
function shorten(run: Pt[], by: number): { run: Pt[]; end: Pt } {
  const out = [...run];
  while (out.length > 1) {
    const [a, b] = [out[out.length - 2]!, out[out.length - 1]!], l = dist(a, b);
    if (l > by) { out[out.length - 1] = mix(b, a, by / l); return { run: out, end: out[out.length - 1]! }; }
    by -= l;
    out.pop();
  }
  return { run: [], end: out[0]! };
}

/** How far two paths from the same block run together, in cells. */
export function together(a: Pt[], b: Pt[]): number {
  let s = 0;
  if (dist(a[0]!, b[0]!) > 1e-6) return 0;
  for (let i = 1; i < a.length && i < b.length; i++) {
    const p = a[i - 1]!, la = dist(p, a[i]!), lb = dist(p, b[i]!), l = Math.min(la, lb);
    if (l < 1e-6 || dist(mix(p, a[i]!, l / la), mix(p, b[i]!, l / lb)) > 1e-6) return s;
    s += l;
    if (Math.abs(la - lb) > 1e-6) return s;
  }
  return s;
}

/** Everything the canvas needs to draw the connections of a diagram. */
export function lineShapes(d: Pick<Diagram, 'nodes' | 'edges'>, proj: Projection, o: LineOptions): LineShape[] {
  const screen = (g: Pt): Pt => { const [x, y] = proj.P(...g); return [x, y - proj.lift]; };
  const same = (g: Pt): Pt => g;
  const covers = d.nodes.flatMap((n) => {
    const under = nameUnder(n, proj, o), out: { n: DNode; poly: Pt[]; wide: Pt[]; box: Box; always: boolean }[] = [];
    if (standsAbove(n, proj)) { const wide = hullOf(n, proj, 7); out.push({ n, poly: hullOf(n, proj, 1.5), wide, box: boxOf(wide), always: proj.flat }); }
    if (under) out.push({ n, poly: under, wide: under, box: boxOf(under), always: true });
    return out;
  });

  return routeLines(d.nodes, d.edges, proj).map((line): LineShape => {
    const { from: a, to: b, edge } = line;
    const low = (n: DNode) => !standsAbove(n, proj);

    /** Where a path from the centre of n comes into sight: at its outline, beside its name, or off a low block's edge. */
    const start = (path: Pt[], n: DNode, gap: number): number => {
      const track = new Track(path), square = (h: number) => rect(n.x - h, n.y - h, n.x + h, n.y + h);
      const r = radiusOf(n.role), hull = hullOf(n, proj, gap), under = proj.flat ? nameUnder(n, proj, o) : null;
      const beside = square(Math.max(r + 0.02, Math.min(1.7, nameHalf(n, proj, o) / IX + 0.02)));
      const s = leave(track, 0, (i) => {
        if (low(n)) return { poly: square(r + 0.75), to: same };
        const [x, y] = track.path[i]!, dx = x - n.x, dy = y - n.y;
        const front = !proj.flat && (Math.abs(dx) >= Math.abs(dy) ? dx > 0 : dy > 0);
        return front ? { poly: beside, to: same } : { poly: hull, to: screen };
      });
      return under ? leave(track, s, () => ({ poly: under, to: screen })) : s;
    };
    const track = new Track(line.path), total = track.length;
    const s0 = start(line.path, a, 1), s1 = total - start([...line.path].reverse(), b, proj.flat ? 5 : 1);

    // What other blocks and names hide of it, and what is too near a block to press.
    const reach = boxOf(line.path.map(screen)), hidden: Pt[] = [], near: Pt[] = [];
    for (const c of covers) {
      if (c.box.x0 > reach.x1 || c.box.x1 < reach.x0 || c.box.y0 > reach.y1 || c.box.y1 < reach.y0) continue;
      const own = c.n === a || c.n === b;
      for (let i = 1; i < line.path.length; i++) {
        const [p, q] = [line.path[i - 1]!, line.path[i]!], at = track.at[i - 1]!, l = track.at[i]! - at;
        if (!l) continue;
        const cut = (poly: Pt[], into: Pt[]) => {
          const t = insideOf(screen(p), screen(q), poly);
          if (!t) return;
          let [t0, t1] = t;
          if (!c.always && !own) { // only the part that lies behind this block
            const g0 = mix(p, q, t0), g1 = mix(p, q, t1), b0 = behind(g0, c.n, proj), b1 = behind(g1, c.n, proj);
            if (!b0 && !b1) return;
            if (b0 !== b1) {
              let [u, v] = [t0, t1];
              for (let k = 0; k < 20; k++) { const m = (u + v) / 2; if (behind(mix(p, q, m), c.n, proj) === b0) u = m; else v = m; }
              if (b0) t1 = u; else t0 = v;
            }
          }
          if (t1 > t0) into.push([at + l * t0, at + l * t1]);
        };
        if (!own) cut(c.poly, hidden); // start() has taken care of the line's own two blocks
        cut(c.wide, near);
      }
    }

    const seen = s1 > s0 ? minus([s0, s1], hidden) : [];
    /** The top of a low block, on the side the line meets it. */
    const top = (n: DNode, s: number): Pt | null => {
      if (!low(n)) return null;
      const g = track.point(s), l = Math.max(Math.abs(g[0] - n.x), Math.abs(g[1] - n.y)) || 1, k = (radiusOf(n.role) - 0.38) / l;
      const [x, y] = proj.P(n.x + (g[0] - n.x) * k, n.y + (g[1] - n.y) * k);
      return [x, y - SHAPES[roleInfo(n.role).shape].h - 1];
    };
    const foot = top(a, s0), land = top(b, s1);
    const build = (cells: number): { runs: Pt[][]; head: Pt[] | null; tail: boolean } => {
      const runs = seen.filter(([, e]) => e > cells).map(([p, q]): Pt[] => {
        const run = track.slice(Math.max(p, cells), q).map(screen);
        if (foot && p === s0 && cells <= p) run.unshift(foot);
        if (land && q === s1) run.push(land);
        return run;
      }).filter((run) => lengthOf(run) > 2);
      const last = seen.length && seen[seen.length - 1]![1] === s1 ? runs[runs.length - 1] : undefined;
      if (!last || lengthOf(last) < HEAD + GAP) return { runs, head: null, tail: false };
      const point = shorten(last, GAP).end, base = shorten(last, GAP + HEAD).end, l = dist(base, point) || 1;
      const u: Pt = [(point[0] - base[0]) / l, (point[1] - base[1]) / l], back: Pt = [point[0] - u[0] * HEAD, point[1] - u[1] * HEAD];
      runs[runs.length - 1] = shorten(last, GAP + HEAD - 4).run;
      return {
        runs: runs.filter((run) => run.length > 1), tail: true,
        head: [point, [back[0] - u[1] * HALF, back[1] + u[0] * HALF], [back[0] + u[0] * 3, back[1] + u[1] * 3], [back[0] + u[1] * HALF, back[1] - u[0] * HALF]],
      };
    };
    const whole = build(0), length = seen.reduce((t, [p, q]) => t + lengthOf(track.slice(p, q).map(screen)), 0);
    const arrow = (s: number): { at: Pt; angle: number } => {
      const i = track.part(s), p = screen(track.path[i - 1]!), q = screen(track.path[i]!), [x, y] = screen(track.point(s));
      return { at: [x, y], angle: f((Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI) };
    };
    const base = { id: edge.id, edge, line };
    if (length < HEAD + 8) {
      const chip = arrow(Math.max(0, Math.min(total, (s0 + s1) / 2)));
      // Seen from above, the name under the upper card needs its room: the arrow sits on the lower card's edge.
      if (proj.flat && Math.abs(Math.sin((chip.angle * Math.PI) / 180)) > 0.7) chip.at[1] += 9;
      return { ...base, runs: [], head: null, chip, foot: null, hit: [], from: () => ({ runs: [], head: null }) };
    }
    const longest = [...seen].sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0]!;
    const press = minus([s0, s1], [...hidden, ...near]).map(([p, q]) => track.slice(p, q).map(screen)).filter((run) => lengthOf(run) > 1);
    return {
      ...base, runs: whole.runs, head: whole.head, foot: foot && seen[0]![0] === s0 ? foot : null,
      chip: whole.head ? null : arrow((longest[0] + longest[1]) / 2),
      hit: press.reduce((t, run) => t + lengthOf(run), 0) > 12 ? press : whole.runs,
      from: build,
    };
  });
}

/** Where traffic dots move: what can be seen of the line, ending before the arrowhead, so a dot never hides the arrow. */
export function trafficRuns(l: LineShape): Pt[][] {
  if (!l.head || !l.runs.length) return l.runs;
  const last = l.runs[l.runs.length - 1]!, cut = shorten(last, 12).run; // the line reaches 4 px into the head; a dot is 8 px wide
  return [...l.runs.slice(0, -1), cut.length > 1 ? cut : [last[0]!, mix(last[0]!, last[1]!, 0.1)]];
}
/** How many dots a line has room for: about one for each 40 px, so short lines keep their colour and their arrow. */
export const dotRoom = (runs: Pt[][]): number => Math.max(1, Math.floor(runs.reduce((t, run) => t + lengthOf(run), 0) / 40));

/** Points on the outline of a line's arrows: a nameplate that covers one of them hides part of the arrow. */
const arrowPoints = (l: LineShape): Pt[] => [
  ...(l.head ?? []),
  ...(l.chip ? Array.from({ length: 8 }, (_, i): Pt => [l.chip!.at[0] + CHIP * Math.cos((i * Math.PI) / 4), l.chip!.at[1] + CHIP * Math.sin((i * Math.PI) / 4)]) : []),
];

/** The arrows of the lines, as places a label must not cover. */
export const arrowBoxes = (lines: LineShape[]): Cover[] => lines.flatMap((l) => {
  const out: Cover[] = [];
  if (l.head) out.push({ x0: Math.min(...l.head.map((q) => q[0])), x1: Math.max(...l.head.map((q) => q[0])), y0: Math.min(...l.head.map((q) => q[1])), y1: Math.max(...l.head.map((q) => q[1])), weight: 40 });
  if (l.chip) { const [x, y] = l.chip.at; out.push({ x0: x - CHIP, x1: x + CHIP, y0: y - CHIP, y1: y + CHIP, weight: 40 }); }
  return out;
});

/** The parts of each line that are its own: after it has left the lines that start with it. Labels sit there. */
export function ownRuns(l: LineShape, lines: LineShape[]): Pt[][] {
  const cells = Math.max(0, ...lines.filter((o) => o !== l && o.edge.from === l.edge.from).map((o) => together(l.line.path, o.line.path)));
  const own = cells ? l.from(cells).runs : l.runs;
  if (own.reduce((t, run) => t + lengthOf(run), 0) > 30) return own;
  return l.runs.length ? l.runs : [[l.chip!.at, l.chip!.at]];
}

/** SVG path data for a line, with rounded bends (or cut corners, for the Transit map). */
export function linePath(runs: Pt[][], bend: 'round' | 'cut' = 'round'): string {
  return runs.map((run) => {
    let d = `M${f(run[0]![0])} ${f(run[0]![1])}`;
    for (let i = 1; i < run.length; i++) {
      const p = run[i - 1]!, q = run[i]!, next = run[i + 1];
      if (!next) { d += `L${f(q[0])} ${f(q[1])}`; continue; }
      const a = dist(p, q), b = dist(q, next), r = Math.min(9, a / 2, b / 2), u = mix(q, p, a ? r / a : 0), v = mix(q, next, b ? r / b : 0);
      d += `L${f(u[0])} ${f(u[1])}${bend === 'round' ? `Q${f(q[0])} ${f(q[1])} ` : 'L'}${f(v[0])} ${f(v[1])}`;
    }
    return d;
  }).join('');
}

/** The shadows of the lines on the floor, as one path so that shadows on top of each other stay one tone. */
export const castPath = (lines: LineShape[], proj: Projection): string =>
  proj.flat ? '' : linePath(lines.filter((l) => l.runs.length).map((l) => l.line.path.map((g) => proj.P(...g))));

// ---------------------------------------------------------------- nameplates

export const PLATE_H = 17;
/** Room at the start of a plate for its icon, and around its text. */
export const PLATE_ICON = 21, PLATE_PAD = 8;

export interface PlateAsk { z: DZone; kind: string; icon: boolean; down?: boolean }
export interface Plate {
  id: string;
  name: string;
  /** The words after the name, when there is room: the kind, and "down" for a zone that is switched off. */
  sub: string;
  w: number;
  /** Top left corner on screen, and how the plate leans: along the zone's edge in 3D, level from above. */
  at: Pt;
  slope: number;
  /** Its outline on screen. */
  quad: Pt[];
}

/** The width of a plate that says this. */
export const plateWidth = (name: string, sub: string, icon: boolean, look: Look): number =>
  Math.ceil(textWidth(name, 12, look) + (sub ? textWidth(sub, 12, look) + 6 : 0) + (icon ? PLATE_ICON : PLATE_PAD) + PLATE_PAD);

/**
 * Put a nameplate on every zone, on one of the zone's own edges that face the viewer (its top or bottom edge from above).
 * Each takes the first of a few places that covers no block, line or other plate, or the one that covers least. The kind is
 * left out before the place gets worse, then the name is cut to fit the other edge. A zone always has its plate, which is
 * also its handle: on an edge too short for any name the plate is longer than the edge.
 */
export function platesFor(asks: PlateAsk[], nodes: DNode[], lines: LineShape[], proj: Projection, look: Look, extra: Box[] = []): Plate[] {
  const H = PLATE_H, blocks = nodes.map((n) => ({ hull: hullOf(n, proj, 2), box: blockBox(n, proj) }));
  const cards = proj.flat ? blocks.map((b) => b.box) : [];
  const runs = lines.flatMap((l) => l.runs.flatMap((run) => run.slice(1).map((q, i) => ({ a: run[i]!, b: q, box: boxOf([run[i]!, q]) }))));
  const arrows = lines.map(arrowPoints).filter((a) => a.length).map((at) => ({ at, box: boxOf(at) })), taken: Pt[][] = [], out = new Map<string, Plate>();
  const touches = (a: Box, b: Box) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;
  const samples = (q: Pt[]) => [0, 0.25, 0.5, 0.75, 1].flatMap((t) => [mix(q[0]!, q[1]!, t), mix(q[3]!, q[2]!, t)]);

  for (const { z, kind, icon, down } of [...asks].sort((p, q) => p.z.w * p.z.h - q.z.w * q.z.h || (p.z.id < q.z.id ? -1 : 1))) {
    // Each edge: where it starts on screen, its length in pixels across, how it leans, and which end has the resize handle.
    const [x0, y0] = proj.P(z.x, z.y), [x1, y1] = proj.P(z.x + z.w, z.y + z.h);
    const edges = proj.flat
      ? [[y0 - H / 2 - 0.5, 11], [y0 - H - 3, 11], [y1 - H / 2 - 0.5, 22], [y1 + 3, 22]].map(([y, b]) => ({ o: [x0, y!] as Pt, len: x1 - x0, slope: 0, a: 11, b: b! })) // on the border, or just outside it
      : [{ o: ISO_P(z.x, z.y + z.h), len: z.w * IX, slope: 1, a: 5, b: 18 }, { o: ISO_P(z.x + z.w, z.y + z.h), len: z.h * IX, slope: -1, a: 18, b: 5 }];
    // In 3D the plate is drawn along the edge, so it is as wide on screen as its length times the edge's direction.
    const lean = proj.flat ? 1 : 0.866, off = down ? 'down' : '';
    const full = [down ? `${kind}, down` : kind, off];
    const cut = (width: number): string => {
      let name = z.label;
      for (let n = z.label.length; n > 6 && plateWidth(name, off, icon, look) > Math.max(width, 96); n--) name = shortName(z.label, n - 1);
      return name;
    };
    // Only what is near the zone's own edges can be in the way.
    const reach: Box = { x0: Math.min(...edges.map((e) => e.o[0])) - 60, x1: Math.max(...edges.map((e) => e.o[0] + e.len)) + 60, y0: Math.min(...edges.map((e) => e.o[1] - (e.slope < 0 ? e.len * 0.58 : 0))) - 60, y1: Math.max(...edges.map((e) => e.o[1] + (e.slope > 0 ? e.len * 0.58 : 0))) + 60 };
    const near = <T extends { box: Box }>(list: T[]) => list.filter((t) => touches(t.box, reach));
    const nearBlocks = near(blocks), nearRuns = near(runs), nearArrows = near(arrows);
    const names = edges.map((e) => cut((e.len - e.a - e.b) / lean)), longest = Math.max(...names.map((n) => n.length));
    let best: Plate | null = null, least = Infinity;
    for (const [ei, e] of edges.entries()) for (const [si, sub] of full.entries()) {
      const name = names[ei]!, w = plateWidth(name, sub, icon, look), room = e.len - e.a - e.b - w * lean;
      if (room < 0 && si === 0) continue;
      for (const [k, t] of (room > 24 ? [0, 0.5, 1, 0.25, 0.75] : [0, 1]).entries()) {
        const x = e.o[0] + e.a + Math.max(0, room) * t, y = e.o[1] + e.slope * (x - e.o[0]) * (proj.flat ? 0 : 0.57735);
        const dx = w * lean, dy = proj.flat ? 0 : e.slope * w * 0.5, quad: Pt[] = [[x, y], [x + dx, y + dy], [x + dx, y + dy + H], [x, y + H]];
        let cost = ei * 12 + si * 8 + k + (name.length < longest ? 45 : 0) + (room < 0 ? 30 : 0);
        if (cost >= least) continue;
        const q = samples(quad), box = boxOf(quad);
        for (const b of nearBlocks) if (touches(b.box, box)) cost += 60 * q.filter((p) => insideHull(p, b.hull)).length;
        for (const b of cards) if (touches(b, box)) cost += 120 + 0.4 * (Math.min(b.x1, quad[1]![0]) - Math.max(b.x0, quad[0]![0])) * (Math.min(b.y1, quad[2]![1]) - Math.max(b.y0, quad[0]![1]));
        for (const b of extra) if (touches(b, box)) cost += 25 * q.filter((p) => p[0] > b.x0 && p[0] < b.x1 && p[1] > b.y0 && p[1] < b.y1).length;
        for (const o of taken) if (q.some((p) => insideHull(p, o)) || samples(o).some((p) => insideHull(p, quad))) cost += 200;
        if (cost >= least) continue;
        for (const { a, b, box: over } of nearRuns) { const c = touches(over, box) ? insideOf(a, b, quad) : null; if (c) cost += 20 + Math.min(120, dist(a, b) * (c[1] - c[0]) * 2); }
        for (const a of nearArrows) if (touches(a.box, box) ) cost += 150 * a.at.filter((p) => insideHull(p, quad)).length;
        if (cost < least) { least = cost; best = { id: z.id, name, sub, w, at: [x, y], slope: proj.flat ? 0 : e.slope, quad }; }
      }
    }
    out.set(z.id, best!);
    taken.push(best!.quad);
  }
  return asks.map(({ z }) => out.get(z.id)!);
}

/** A plate as places a label must keep clear of: a leaning plate is a row of small boxes. */
export const plateBoxes = (plates: Plate[]): Cover[] => plates.flatMap(({ quad: q }) => Array.from({ length: 5 }, (_, i): Cover => {
  const a = mix(q[0]!, q[1]!, i / 5), b = mix(q[0]!, q[1]!, (i + 1) / 5);
  return { x0: a[0], x1: b[0], y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) + PLATE_H, weight: 3 };
}));
