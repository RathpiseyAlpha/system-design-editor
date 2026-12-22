import { describe, expect, it } from 'vitest';
import { fromTemplate, type DEdge, type DNode, type DZone } from '@archboard/engine';
import type { Look } from '../state/store.ts';
import { behind, FLAT, hullOf, insideHull, ISO, projectionOf, rotateDiagram, standsAbove, type Projection, type Pt, type Turn } from './geometry.ts';
import { arrowBoxes, castPath, dotRoom, lineShapes, ownRuns, platesFor, plateWidth, together, trafficRuns, PLATE_H, type LineOptions } from './lines.ts';

const node = (id: string, x: number, y: number, role = 'vm', label = id): DNode => ({ id, role, label, x, y });
const edge = (from: string, to: string, kind: DEdge['kind'] = 'request'): DEdge => ({ id: `${from}-${to}`, from, to, kind });
const LOOKS: Look[] = ['drafting', 'stress-lab', 'transit-map'];
const options = (look: Look = 'stress-lab'): LineOptions => ({ look, product: () => 'Service' });
const shapes = (nodes: DNode[], edges: DEdge[], proj: Projection = ISO, look?: Look) => lineShapes({ nodes, edges }, proj, options(look));
const TEMPLATES = ['static-website', 'three-tier', 'microservices', 'serverless-api', 'event-pipeline'];
const tip = (l: { head: Pt[] | null }) => l.head![0]!;

describe('the arrow can always be seen (decision 65)', () => {
  it.each([['behind, along x', -6, 0], ['behind, along y', 0, -6], ['in front, along x', 6, 0], ['in front, along y', 0, 6]])('an arrow that arrives from %s has a whole head, clear of the name', (_, x, y) => {
    for (const look of LOOKS) for (const flat of [false, true]) {
      const proj = projectionOf(flat), target = node('t', 0, 0, 'service', 'orders-api');
      const [l] = shapes([node('a', x, y), target], [edge('a', 't')], proj, look);
      expect(l!.head).toHaveLength(4);
      expect(l!.chip).toBeNull();
      const [cx, cy] = proj.P(0, 0), [tx, ty] = tip(l!);
      // The name is about 34 px to each side of the block's middle, on the front faces (3D) or under the card (flat).
      const name = flat ? { y0: cy + 40, y1: cy + 74 } : { y0: cy - 32, y1: cy - 6 };
      expect(Math.abs(tx - cx) < 30 && ty > name.y0 && ty < name.y1).toBe(false);
    }
  });

  it('in 3D it points at the middle of the block, at half its height', () => {
    const [l] = shapes([node('a', -6, 0), node('t', 0, 0)], [edge('a', 't')]);
    const [x, y] = ISO.P(0, 0), [tx, ty] = tip(l!), [bx, by] = l!.head![2]!;
    const k = (x - tx) / (tx - bx); // follow the arrow on to the block's middle
    expect(ty + (ty - by) * k).toBeCloseTo(y - ISO.lift, 0);
  });

  it('a round arrow stands in when there is no room, whichever way the line goes', () => {
    for (const flat of [false, true]) for (const [x, y] of [[2, 0], [0, 2], [-2, 0], [0, -2]] as Pt[]) {
      const [l] = shapes([node('a', 0, 0), node('b', x, y)], [edge('a', 'b')], projectionOf(flat));
      expect(l!.chip, `${flat ? 'flat' : '3D'} ${x},${y}`).not.toBeNull();
      expect(l!.runs).toEqual([]);
      const [ax, ay] = projectionOf(flat).P(0, 0), [bx, by] = projectionOf(flat).P(x, y), a = (l!.chip!.angle * Math.PI) / 180;
      expect(Math.cos(a) * (bx - ax) + Math.sin(a) * (by - ay)).toBeGreaterThan(0);
    }
  });

  it('a round arrow shows the way when a nearer block hides the arrowhead', () => {
    // A wall of blocks right in front of the target, whichever way the line comes in.
    const wall = [node('w1', 2, 2), node('w2', 0, 2.1), node('w3', 2.1, 0)];
    const [l] = shapes([node('a', -8, 0.5), node('t', 0, 0), ...wall], [edge('a', 't')]);
    expect(l!.head !== null || l!.chip !== null).toBe(true);
  });

  it('two blocks on one spot still get an arrow', () => {
    const [l] = shapes([node('a', 1, 1), node('b', 1, 1)], [edge('a', 'b')]);
    expect(l!.chip).not.toBeNull();
    expect(l!.chip!.at.every(Number.isFinite)).toBe(true);
  });

  it.each(TEMPLATES)('every connection of the %s template shows its direction, in every view', (tpl) => {
    for (const look of LOOKS) for (const flat of [false, true]) for (const turn of [0, 1, 2, 3] as Turn[]) {
      const d = rotateDiagram(fromTemplate(tpl), turn), proj = projectionOf(flat);
      for (const l of lineShapes(d, proj, options(look))) {
        const where = `${look} ${flat ? 'flat' : '3D'} turn ${turn} ${l.id}`;
        expect(!!l.head || !!l.chip, where).toBe(true);
        if (!l.head) continue;
        const ground = l.line.path[l.line.path.length - 1]!;
        for (const n of d.nodes) {
          if (n === l.line.to || n === l.line.from || !standsAbove(n, proj) || !behind(ground, n, proj)) continue;
          expect(insideHull(tip(l), hullOf(n, proj, -1)), `${where} behind ${n.label}`).toBe(false);
        }
      }
    }
  });
});

describe('what a line leaves free', () => {
  it('the parts to press lie outside every block, so a block under a line can be pressed', () => {
    const d = fromTemplate('microservices');
    for (const flat of [false, true]) {
      const proj = projectionOf(flat);
      for (const l of lineShapes(d, proj, options())) for (const run of l.hit) for (const n of [l.line.from, l.line.to]) {
        for (const q of run.slice(1, -1)) if (standsAbove(n, proj)) expect(insideHull(q, hullOf(n, proj, 2))).toBe(false);
      }
    }
  });
  it('a line that starts on a low block starts on its top face', () => {
    const [l] = shapes([node('u', 0, 0, 'client'), node('b', 6, 0)], [edge('u', 'b')]);
    const [x, y] = ISO.P(0, 0);
    expect(l!.foot![0]).toBeGreaterThan(x);
    expect(l!.foot![1]).toBeLessThan(y + 24);
    expect(l!.runs[0]![0]).toEqual(l!.foot);
  });
  it('lines from one block share a trunk; a label sits after they part', () => {
    const lines = shapes([node('a', 0, 0), node('b', 9, -1.5), node('c', 9, 1.5)], [edge('a', 'b'), edge('a', 'c')]);
    const cells = together(lines[0]!.line.path, lines[1]!.line.path);
    expect(cells).toBeGreaterThan(0);
    const [x] = ISO.P(...lines[0]!.line.path[0]!);
    for (const l of lines) expect(ownRuns(l, lines)[0]![0]![0]).toBeCloseTo(x + cells * 34.64, 0);
  });
  it('traffic dots stop before the arrowhead, and a short line gets few of them', () => {
    for (const flat of [false, true]) for (const x of [3, 4, 9]) {
      const [l] = shapes([node('a', 0, 0), node('b', x, 0)], [edge('a', 'b')], projectionOf(flat));
      if (!l!.head) continue;
      const runs = trafficRuns(l!), end = runs[runs.length - 1]!.at(-1)!, back = Math.min(...l!.head.map((q) => Math.hypot(q[0] - end[0], q[1] - end[1])));
      expect(back, `${flat} ${x}`).toBeGreaterThanOrEqual(4);
      if (x < 5) expect(dotRoom(runs)).toBeLessThanOrEqual(2);
    }
  });
  it('shadows are drawn on the floor in 3D only', () => {
    const lines = shapes([node('a', 0, 0), node('b', 6, 0)], [edge('a', 'b')]);
    expect(castPath(lines, ISO)).toMatch(/^M/);
    expect(castPath(lines, FLAT)).toBe('');
  });
});

describe('nameplates (decision 65)', () => {
  const zone = (id: string, label: string, x: number, y: number, w: number, h: number): DZone => ({ id, kind: 'subnet', access: 'private', label, x, y, w, h });
  const ask = (z: DZone, down = false) => ({ z, kind: 'Private subnet', icon: true, down });
  /** How far a point is from the front edges of a zone in 3D, in pixels straight down. */
  const below = (z: DZone, [x, y]: Pt) => {
    const [fx, fy] = ISO.P(z.x + z.w, z.y + z.h);
    return y - (fy - Math.abs(x - fx) * 0.57735);
  };

  it('hangs from one of the zone\'s own two front edges', () => {
    for (const tpl of TEMPLATES) for (const look of LOOKS) for (const turn of [0, 1, 2, 3] as Turn[]) {
      const d = rotateDiagram(fromTemplate(tpl), turn), lines = lineShapes(d, ISO, options(look));
      const plates = platesFor(d.zones.map((z) => ask(z)), d.nodes, lines, ISO, look);
      plates.forEach((p, i) => {
        expect(p.id).toBe(d.zones[i]!.id);
        expect(below(d.zones[i]!, p.quad[0]!)).toBeCloseTo(0, 0);
        expect(below(d.zones[i]!, p.quad[1]!)).toBeCloseTo(0, 0);
      });
    }
  });

  it('a tiny zone still has its plate, with its name cut so that the ending stays', () => {
    const z = zone('z', 'private-subnet-accounts-1a', 0, 0, 2, 2);
    for (const proj of [ISO, FLAT]) for (const look of LOOKS) {
      const [p] = platesFor([ask(z)], [node('n', 1, 1)], [], proj, look);
      expect(p!.name).toMatch(/^priv.*…-1a$/);
      expect(p!.sub).toBe('');
      expect(p!.quad.flat().every(Number.isFinite)).toBe(true);
    }
  });

  it('always says down when the zone is switched off', () => {
    for (const w of [2, 4, 8, 16]) expect(platesFor([ask(zone('z', 'private-a', 0, 0, w, w), true)], [], [], ISO, 'stress-lab')[0]!.sub).toMatch(/down$/);
  });

  it('two plates never lie on each other in a VPC with four subnets', () => {
    const zones = [{ id: 'v', kind: 'network' as const, label: 'vpc-main', x: 0, y: 0, w: 14, h: 14 }, ...[[1, 1], [7.5, 1], [1, 7.5], [7.5, 7.5]].map(([x, y], i) => zone(`s${i}`, `subnet-${i}`, x!, y!, 5.5, 5.5))];
    for (const proj of [ISO, FLAT]) {
      const plates = platesFor(zones.map((z) => ask(z)), [], [], proj, 'stress-lab');
      for (const p of plates) for (const q of plates) if (p !== q) expect(insideHull([(p.quad[0]![0] + p.quad[2]![0]) / 2, (p.quad[0]![1] + p.quad[2]![1]) / 2], q.quad)).toBe(false);
    }
  });

  it('from above, leaves an arrow in view that comes in through the middle of a small zone\'s edge', () => {
    const z: DZone = { id: 'g', kind: 'group', label: 'Sessions team', x: 2.5, y: 4.5, w: 3, h: 3 }, nodes = [node('a', 4, 0), node('c', 4, 6, 'cache', 'sessions')];
    for (const look of LOOKS) {
      const lines = shapes(nodes, [edge('a', 'c')], FLAT, look), [p] = platesFor([{ z, kind: 'group', icon: false }], nodes, lines, FLAT, look);
      for (const q of lines[0]!.head!) expect(insideHull(q, p!.quad), look).toBe(false);
    }
  });

  it('covers no arrow when there is another place, and is wide enough for its words in each look', () => {
    const d = fromTemplate('three-tier'), lines = lineShapes(d, ISO, options());
    const plates = platesFor(d.zones.map((z) => ask(z)), d.nodes, lines, ISO, 'stress-lab');
    for (const l of lines) for (const q of l.head ?? []) for (const p of plates) expect(insideHull(q, p.quad)).toBe(false);
    expect(arrowBoxes(lines)).toHaveLength(lines.length);
    expect(plateWidth('orders', '', true, 'drafting')).toBeGreaterThan(plateWidth('orders', '', true, 'stress-lab'));
    expect(plateWidth('orders', 'VPC', true, 'stress-lab')).toBeGreaterThan(plateWidth('orders', '', true, 'stress-lab'));
    expect(PLATE_H).toBeGreaterThan(12);
  });
});
