// The 3D canvas: an SVG scene in painter's order inside one transformed group. d3-zoom pans and zooms that group directly
// (no React render per frame). Pressing a block, a zone's tab, a resize handle or a port never starts a pan.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { select } from 'd3-selection';
import { zoom, zoomIdentity, zoomTransform, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import type { DEdge, Diagram, DZone, Scenario, SimResult, ZoneKind } from '@archboard/engine';
import { useEditor, type Drag } from '../state/store.ts';
import { moveZone, resizeZone } from '../state/ops.ts';
import { Block, BlockSigns, bySource, LineGroup, Pill, PoolReplica, Ports, ZonePlate, stillDots, ZoneResize, ZoneShape } from './parts.tsx';
import { projectionOf, bounds, paintOrder, snap, f, rot, unrot, rotRect, unrotRect, rotateDiagram, placeLabels, blockBox, edgeLabelCandidates, pillWidth, replicaBox, replicaSlots, type Pt, type Turn } from './geometry.ts';
import { arrowBoxes, castPath, lineShapes, ownRuns, plateBoxes, platesFor } from './lines.ts';
import { Icon } from '../ui/Icon.tsx';
import { presentSteps } from '../present/steps.ts';
import { startPresenting } from '../present/PresentBar.tsx';
import { FullscreenButton } from '../ui/fullscreen.tsx';
import { isRunCurrent, useSim } from '../sim/store.ts';
import { stateAt } from '../sim/scenario.ts';
import { isPack, showNode, technologyChoices, zoneLabel } from '../catalog/packs.ts';

/** A rate for a connection label: 1,250/s, 3.4k/s above 10,000. */
const fmtRate = (r: number) => (r >= 10_000 ? `${(r / 1000).toFixed(1)}k/s` : `${Math.round(r).toLocaleString('en-US')}/s`);

/** Drag-and-drop type for palette items: a role id, or "zone:<kind>[:<access>]". */
export const ROLE_MIME = 'application/x-archboard-role';
const ZOOM_MIN = 0.25, ZOOM_MAX = 2.5;
const ARROWS: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
const NO_PAN = '[data-block], [data-zone-tab], [data-handle], [data-port]';
/** Present mode and the view-only embed: the canvas can be panned and zoomed, nothing else. */
const readOnly = () => { const s = useEditor.getState(); return s.presenting || s.viewOnly || s.mode === 'simulate'; };
/** Simulate mode freezes the layout while blocks and connections can be picked for settings. */
const simulating = () => { const s = useEditor.getState(); return s.mode === 'simulate' && !s.presenting && !s.viewOnly; };
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const PRESENT_ZOOM_MAX = 1.6;
const DENSE_VIEW_BLOCKS = 100;
/** Room kept free under the diagram for the present bar. */
const PRESENT_BAR = 72;

const Grid = memo(function Grid({ flat }: { flat: boolean }) {
  const { P } = projectionOf(flat);
  const point = (x: number, y: number) => P(x, y).map(f).join(' ');
  const rows: string[] = [], columns: string[] = [];
  for (let k = -30; k <= 60; k++) {
    rows.push(`M${point(-30, k)}L${point(60, k)}`);
    columns.push(`M${point(k, -30)}L${point(k, 60)}`);
  }
  return (
    <g className="grid" aria-hidden="true">
      <path className="gridline" d={rows.join('')} />
      <path className="gridline" d={columns.join('')} />
    </g>
  );
});

/** Zones ordered so that a parent is painted before what is inside it. */
function zoneDepthOrder(zones: DZone[]): DZone[] {
  const byId = new Map(zones.map((z) => [z.id, z]));
  const depth = (z: DZone): number => {
    let d = 0, p = z.parent;
    while (p !== undefined && byId.has(p) && d < 40) { d++; p = byId.get(p)!.parent; }
    return d;
  };
  return [...zones].sort((a, b) => depth(a) - depth(b));
}

/** What the canvas shows while something is dragged: the file with the drag applied. The file itself changes on drop. */
function withDrag(doc: Diagram, drag: Drag | null): Diagram {
  if (!drag) return doc;
  if (drag.kind === 'node') return { ...doc, nodes: doc.nodes.map((n) => (n.id === drag.id ? { ...n, x: drag.x, y: drag.y } : n)) };
  if (drag.kind === 'zone') return moveZone(doc, drag.id, drag.dx, drag.dy);
  return resizeZone(doc, drag.id, drag.w, drag.h, drag.x, drag.y);
}

interface Handlers {
  onBlockPointerDown: (e: PointerEvent<SVGGElement>, id: string) => void;
  onBlockKeyDown: (e: KeyboardEvent<SVGGElement>, id: string) => void;
  onZonePointerDown: (e: PointerEvent<SVGGElement>, id: string) => void;
  onZoneKeyDown: (e: KeyboardEvent<SVGGElement>, id: string) => void;
  onEdgeKeyDown: (e: KeyboardEvent<SVGGElement>, id: string) => void;
  onResizePointerDown: (e: PointerEvent<SVGGElement>, id: string) => void;
}

interface CanvasReplay {
  diagram: Diagram;
  scenario: Scenario;
  tick: SimResult['ticks'][number];
  path?: { edges: ReadonlySet<string>; nodes: ReadonlySet<string> };
}

const Scene = memo(function Scene({ d: doc, h, replay }: { d: Diagram; h: Handlers; replay?: CanvasReplay }) {
  const editorPack = useEditor((s) => s.pack);
  const pack = replay ? (isPack(doc.show) ? doc.show : 'generic') : editorPack;
  const look = useEditor((s) => s.look);
  const selected = useEditor((s) => s.selected);
  const drag = useEditor((s) => s.drag);
  const turn = useEditor((s) => s.turn);
  const flat = useEditor((s) => s.flat);
  const simMode = useEditor((s) => s.mode === 'simulate');
  const simOn = !!replay || simMode;
  const proj = projectionOf(flat);
  // The scene draws the file as the turned view sees it (Rotate view); handlers turn edits back into file coordinates.
  const d = useMemo(() => rotateDiagram(withDrag(doc, drag), turn), [doc, drag, turn]);
  const lines = useMemo(
    () => lineShapes({ nodes: d.nodes, edges: d.edges }, proj, { look, product: (n) => showNode(n, pack).short }),
    [d.nodes, d.edges, proj, look, pack],
  );
  const groups = useMemo(() => bySource(lines), [lines]);
  const cast = useMemo(() => castPath(lines, proj), [lines, proj]);
  const zones = useMemo(() => zoneDepthOrder(d.zones), [d.zones]);
  const nodes = useMemo(() => [...d.nodes].sort(paintOrder), [d.nodes]);
  const slots = useMemo(() => simOn ? replicaSlots(d, proj) : null, [simOn, d, proj]);
  const scaleLayout = simOn && nodes.some((n) => n.sim?.autoscale);
  const selZone = d.zones.find((z) => z.id === selected);
  const selNode = d.nodes.find((n) => n.id === selected);
  // Simulate mode: the run's numbers at the current second, and what is down or cut by then (SPEC section 13.1).
  const live = simMode && !replay;
  const liveTick = useSim((s) => (live && s.result && isRunCurrent(s, doc) ? s.result.ticks[s.at] ?? null : null));
  const traceStep = useSim((s) => (live && isRunCurrent(s, doc) ? s.trace?.steps[s.traceAt] ?? null : null));
  const liveScenario = useSim((s) => (live ? s.ran?.scenario ?? null : null));
  const flow = useSim((s) => live ? (s.custom ? s.custom.flow : s.config.flow) : undefined);
  const mix = useSim((s) => live ? (s.custom ? s.custom.workloads : s.config.mix) : undefined);
  const liveEdges = useMemo(() => mix ? new Set(mix.flatMap(({ flow }) => flow.edges)) : flow && new Set(flow.edges), [flow, mix]);
  const tick = replay?.tick ?? liveTick;
  const ranScenario = replay?.scenario ?? liveScenario;
  const included = replay ? replay.path?.edges : liveEdges;
  const down = useMemo(() => (tick && ranScenario ? stateAt(ranScenario, tick.t) : null), [tick, ranScenario]);
  const offZone = (z: DZone): boolean => {
    for (let p: DZone | undefined = z, i = 0; p && i < 40; p = d.zones.find((o) => o.id === p!.parent), i++) if (down?.zones.has(p.id)) return true;
    return false;
  };
  // Nameplates first, then connection labels: each takes a place where it covers no block, arrow or other label, or the one
  // where it covers least.
  const replicaBoxes = useMemo(() => [...(slots?.values() ?? [])].flatMap((points) => points.map((point) => replicaBox(point, proj))), [slots, proj]);
  const downZones = zones.filter(offZone).map((z) => z.id).join(' ');
  const plates = useMemo(() => {
    const off = new Set(downZones.split(' '));
    const asks = zones.map((z) => { const { kind, icon } = zoneLabel(z.kind, z.access, pack, z.technology); return { z, kind, icon: !!icon, down: off.has(z.id) }; });
    return new Map(platesFor(asks, d.nodes, lines, proj, look, replicaBoxes).map((p) => [p.id, p]));
  }, [zones, d.nodes, lines, proj, look, pack, replicaBoxes, downZones]);
  const labelAt = useMemo(
    () => {
      const runs = lines.flatMap((l) => l.runs.flatMap((run) => run.slice(1).map((b, i) => ({ id: l.id, a: run[i]!, b }))));
      return placeLabels(
        // In Simulate every connection shows its rate: places are made for the widest rate, so labels stay put while it plays.
        lines.filter(({ edge: e }) => e.label || (simOn && e.kind !== 'data')).map((l) => {
          const e = l.edge, width = pillWidth(simOn && e.kind !== 'data' ? `${e.label ? `${e.label} ` : ''}99,999/s` : e.label!);
          const candidates = edgeLabelCandidates(ownRuns(l, lines), width);
          const nearby: Pt[] = scaleLayout ? [
            [0, -28], [0, 28], [-42, 0], [42, 0], [0, -56], [0, 56],
            [-42, -28], [42, -28], [-42, 28], [42, 28], [0, -84], [0, 84],
            [-90, -56], [90, -56], [-90, 56], [90, 56],
          ] : [];
          return { id: e.id, width, lines: runs, at: [...candidates, ...nearby.flatMap(([x, y]) => candidates.map(([cx, cy]): Pt => [cx + x, cy + y]))] };
        }),
        [...d.nodes.flatMap((n) => {
          const box = blockBox(n, proj);
          if (!simOn) return [box];
          const [x] = proj.P(n.x, n.y);
          // Room above each block for what Simulate may say there: Over capacity, Busy, Off.
          if (!n.sim?.autoscale) return [box, { x0: x - 66, x1: x + 66, y0: box.y0 - 28, y1: box.y0 + 2, weight: 3 }];
          return [box, { x0: x - 101, x1: x + 101, y1: box.y0 + 2, y0: box.y0 - (n.sim.autoscale.mode === 'vertical' ? 100 : 57) }];
        }), ...replicaBoxes, ...arrowBoxes(lines), ...plateBoxes([...plates.values()])],
      );
    },
    [lines, plates, d.nodes, proj, simOn, scaleLayout, replicaBoxes],
  );
  const still = stillDots();
  const rateText = (e: DEdge) => `${e.label ? `${e.label} ` : ''}${fmtRate(tick?.edges[e.id] ?? 0)}`;

  return (
    <>
      {zones.map((z) => <ZoneShape key={z.id} z={z} selected={z.id === selected} flat={flat} off={offZone(z)} />)}
      {cast && <path className="wire-cast" d={cast} aria-hidden="true" />}
      {tick && nodes.flatMap((node) => {
        const scaling = tick.nodes[node.id]?.scaling;
        if (scaling?.mode !== 'horizontal') return [];
        const displayedByAnchor = node.sim?.instances === 0 && node.sim.autoscale?.min === 0 ? 0 : 1;
        const ready = Math.max(0, scaling.ready - displayedByAnchor);
        return (slots?.get(node.id) ?? []).map(([x, y], index) => <PoolReplica key={`${node.id}:${index}`} at={proj.P(x, y)}
          flat={flat} owner={node.id} zone={node.zone} state={tick.nodes[node.id]!.failed ? 'empty'
            : index < ready ? 'ready' : index < ready + scaling.warming ? 'warming' : 'empty'} />);
      })}
      {nodes.map((n) => (
        <Block key={n.id} node={n} pack={pack} selected={selected === n.id} traced={replay?.path?.nodes.has(n.id) || traceStep?.node === n.id} flat={flat} onPointerDown={h.onBlockPointerDown} onKeyDown={h.onBlockKeyDown} load={tick?.nodes[n.id]} look={look} />
      ))}
      {groups.map((group) => (
        <LineGroup key={group[0]!.edge.from} lines={group} transit={look === 'transit-map'} still={still} onKeyDown={h.onEdgeKeyDown}
          stateOf={({ edge: e }) => ({
            selected: e.id === selected, traced: !!replay?.path?.edges.has(e.id) || traceStep?.edge === e.id, excluded: !!included && !included.has(e.id),
            traffic: tick && (!included || included.has(e.id)) ? { rate: tick.edges[e.id] ?? 0, dead: !!down?.cut.has(e.id) || !!tick.nodes[e.to]?.failed } : undefined,
          })} />
      ))}
      {tick && nodes.map((n) => tick.nodes[n.id] && <BlockSigns key={n.id} node={n} flat={flat} load={tick.nodes[n.id]!} />)}
      {zones.map((z) => <ZonePlate key={z.id} z={z} plate={plates.get(z.id)!} pack={pack} onPointerDown={h.onZonePointerDown} onKeyDown={h.onZoneKeyDown} down={offZone(z)} />)}
      {lines.filter(({ edge: e }) => (!included || included.has(e.id)) && (e.label || (tick && e.kind !== 'data'))).map(({ edge: e }) => { const at = labelAt.get(e.id)!; return <g key={e.id} className="line-label"><Pill x={at[0]} y={at[1]} text={tick && e.kind !== 'data' ? rateText(e) : e.label!} /></g>; })}
      {selNode && <Ports node={selNode} flat={flat} onPointerDown={h.onBlockPointerDown} />}
      {selZone && <ZoneResize z={selZone} flat={flat} onPointerDown={h.onResizePointerDown} />}
    </>
  );
});

/**
 * Follow the pointer until it is released. `at` turns the ground offset of the pointer (not snapped) into the snapped
 * target, so a position lands on the half-cell grid wherever it started; `move` gets each new target, `done` the last.
 */
function trackPointer(
  e: PointerEvent,
  k: number,
  at: (dgx: number, dgy: number) => [number, number],
  move: (t: [number, number]) => void,
  done: (t: [number, number]) => void,
) {
  const x0 = e.clientX, y0 = e.clientY;
  const { toGround } = projectionOf(useEditor.getState().flat);
  let last = at(0, 0);
  const start = last;
  const onMove = (ev: globalThis.PointerEvent) => {
    const next = at(...toGround((ev.clientX - x0) / k, (ev.clientY - y0) / k));
    if (next[0] !== last[0] || next[1] !== last[1]) { last = next; move(next); }
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    if (last[0] !== start[0] || last[1] !== start[1]) done(last);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

export function Canvas({ replay }: { replay?: CanvasReplay } = {}) {
  const editorDiagram = useEditor((s) => s.diagram);
  const diagram = replay?.diagram ?? editorDiagram;
  const review = !!replay;
  const docKey = useEditor((s) => s.docKey);
  const connectFrom = useEditor((s) => s.connectFrom);
  const flat = useEditor((s) => s.flat);
  const presenting = useEditor((s) => s.presenting);
  const step = useEditor((s) => s.step);
  const viewOnly = useEditor((s) => s.viewOnly);
  const sim = useEditor((s) => s.mode === 'simulate');
  const anim = useRef(0);
  /** The view the last fit gave: while it is still on screen, a change to or from full screen fits again. */
  const fitted = useRef<ZoomTransform | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const layerRef = useRef<SVGGElement>(null);
  const zoomLabel = useRef<HTMLSpanElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const diagramRef = useRef(diagram);
  diagramRef.current = diagram;
  /** A connection being drawn from a port: from its block to the pointer, in layer coordinates. */
  const [rubber, setRubber] = useState<{ from: string; a: Pt; b: Pt } | null>(null);

  useEffect(() => {
    const svg = svgRef.current!;
    let pending: ZoomTransform;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const layer = layerRef.current;
      layer?.setAttribute('transform', pending.toString());
      // At this scale 12 px canvas names are less than 6 px tall. Keep each block's accessible name on its hit target.
      layer?.toggleAttribute('data-compact-labels', pending.k < 0.5);
      const label = zoomLabel.current, value = `${Math.round(pending.k * 100)}%`;
      if (label && label.textContent !== value) label.textContent = value;
    };
    const z = zoom<SVGSVGElement, unknown>()
      .scaleExtent([ZOOM_MIN, ZOOM_MAX])
      .filter((ev: Event) => {
        if (ev.type === 'wheel') return true;
        const target = ev.target as Element | null;
        return !(ev as globalThis.MouseEvent).button && (readOnly() || !target?.closest(NO_PAN));
      })
      .on('start', (ev) => {
        if (ev.sourceEvent && diagramRef.current.nodes.length >= DENSE_VIEW_BLOCKS) {
          layerRef.current?.setAttribute('data-dense-gesture', '');
        }
      })
      .on('zoom', (ev) => {
        pending = ev.transform;
        if (!ev.sourceEvent) {
          cancelAnimationFrame(frame);
          paint();
          return;
        }
        if (!frame) frame = requestAnimationFrame(paint);
      })
      .on('end', () => {
        layerRef.current?.removeAttribute('data-dense-gesture');
      });
    select(svg).call(z).on('dblclick.zoom', null);
    zoomRef.current = z;
    // Tell the store where the middle of the visible canvas is, for things added from the palette.
    useEditor.setState({
      viewCenter: () => {
        const [sx, sy] = zoomTransform(svg).invert([svg.clientWidth / 2, svg.clientHeight / 2]);
        const [gx, gy] = projectionOf(useEditor.getState().flat).toGround(sx, sy);
        return unrot(snap(gx), snap(gy), useEditor.getState().turn);
      },
    });
    return () => { cancelAnimationFrame(frame); cancelAnimationFrame(anim.current); select(svg).on('.zoom', null); };
  }, []);

  /** Layer coordinates (before zoom) of a point of the window. */
  const layerAt = (clientX: number, clientY: number): Pt => {
    const svg = svgRef.current!, rect = svg.getBoundingClientRect();
    return zoomTransform(svg).invert([clientX - rect.left, clientY - rect.top]) as Pt;
  };
  const groundAt = (clientX: number, clientY: number): [number, number] => {
    const [gx, gy] = projectionOf(useEditor.getState().flat).toGround(...layerAt(clientX, clientY));
    return unrot(snap(gx), snap(gy), useEditor.getState().turn);
  };
  const k = () => zoomTransform(svgRef.current!).k;

  /** Draw a connection from a block's port: a line follows the pointer; releasing over another block connects them. */
  const startConnect = (e: PointerEvent, from: string) => {
    const a = layerAt(e.clientX, e.clientY);
    setRubber({ from, a, b: a });
    const onMove = (ev: globalThis.PointerEvent) => setRubber({ from, a, b: layerAt(ev.clientX, ev.clientY) });
    const onUp = (ev: globalThis.PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setRubber(null);
      // A line, a nameplate or a label may lie over the block: take the topmost block under the pointer.
      const target = document.elementsFromPoint(ev.clientX, ev.clientY).map((el) => el.closest('[data-block]')?.getAttribute('data-block')).find(Boolean);
      if (target && target !== from) useEditor.getState().connect(from, target);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handlers = useMemo<Handlers>(
    () => ({
      // Press a block: in "Connect to" mode, connect; on a port, draw a connection; otherwise select and drag it
      // (snapped to half cells, drawn at the drag position, committed once on drop as one undo step).
      onBlockPointerDown: (e, id) => {
        if (e.button === 0 && simulating()) { useEditor.getState().select(id); return; }
        if (e.button !== 0 || readOnly()) return;
        e.preventDefault();
        const st = useEditor.getState();
        if (st.connectFrom && st.connectFrom !== id) { st.connect(st.connectFrom, id); return; }
        if ((e.target as Element).closest('[data-port]')) { startConnect(e, id); return; }
        st.select(id);
        const node = st.diagram.nodes.find((n) => n.id === id);
        if (!node) return;
        const t = st.turn, [vx, vy] = rot(node.x, node.y, t);
        trackPointer(
          e,
          k(),
          (dx, dy) => (dx === 0 && dy === 0 ? [node.x, node.y] : unrot(snap(vx + dx), snap(vy + dy), t)),
          ([x, y]) => useEditor.getState().setDrag({ kind: 'node', id, x, y }),
          ([x, y]) => {
            const s = useEditor.getState();
            s.setDrag(null);
            s.move(id, x, y);
          },
        );
      },
      // Keyboard on a focused block: Enter or Space selects (or connects, in "Connect to" mode), arrows move one cell
      // along the grid, Delete removes it.
      onBlockKeyDown: (e, id) => {
        if (simulating() && (e.key === 'Enter' || e.key === ' ')) { useEditor.getState().select(id); e.preventDefault(); e.stopPropagation(); return; }
        if (readOnly()) return;
        const s = useEditor.getState();
        const arrow = ARROWS[e.key];
        const step = arrow ? unrot(arrow[0], arrow[1], s.turn) : undefined;
        if (e.key === 'Enter' || e.key === ' ') {
          if (s.connectFrom && s.connectFrom !== id) s.connect(s.connectFrom, id);
          else s.select(id);
        } else if (step) {
          const n = s.diagram.nodes.find((x) => x.id === id);
          if (n) { s.select(id); s.move(id, n.x + step[0], n.y + step[1]); }
        } else if (e.key === 'Delete' || e.key === 'Backspace') s.remove([id]);
        else return;
        e.preventDefault();
        e.stopPropagation();
      },
      // Keyboard on a focused nameplate: Enter or Space selects, arrows move the zone (with everything inside) one cell,
      // Shift and arrows change its size by one cell, Delete removes it.
      onZoneKeyDown: (e, id) => {
        if (readOnly()) return;
        const s = useEditor.getState();
        const arrow = ARROWS[e.key];
        const step = arrow ? unrot(arrow[0], arrow[1], s.turn) : undefined;
        const z = s.diagram.zones.find((x) => x.id === id);
        if (!z) return;
        if (e.key === 'Enter' || e.key === ' ') s.select(id);
        else if (step && e.shiftKey) { s.select(id); s.resizeZone(id, z.w + step[0], z.h + step[1]); }
        else if (step) { s.select(id); s.moveZone(id, step[0], step[1]); }
        else if (e.key === 'Delete' || e.key === 'Backspace') s.remove([id]);
        else return;
        e.preventDefault();
        e.stopPropagation();
      },
      // Keyboard on a focused connection: Enter or Space selects it (the inspector edits its kind and label), Delete removes it.
      onEdgeKeyDown: (e, id) => {
        if (readOnly() && !simulating()) return;
        const s = useEditor.getState();
        if (e.key === 'Enter' || e.key === ' ') s.select(id);
        else if (!readOnly() && (e.key === 'Delete' || e.key === 'Backspace')) s.remove([id]);
        else return;
        e.preventDefault();
        e.stopPropagation();
      },
      // Drag a zone's tab: the zone moves with everything inside it.
      onZonePointerDown: (e, id) => {
        if (e.button !== 0 || readOnly()) return;
        e.preventDefault();
        useEditor.getState().select(id);
        const z = useEditor.getState().diagram.zones.find((x) => x.id === id);
        if (!z) return;
        const t = useEditor.getState().turn, v = rotRect(z, t);
        // The zone's corner lands on the grid (as seen); what is inside moves by the same amount and keeps its arrangement.
        trackPointer(
          e,
          k(),
          (dx, dy) => (dx === 0 && dy === 0 ? [0, 0] : unrot(snap(v.x + dx) - v.x, snap(v.y + dy) - v.y, t)),
          ([dx, dy]) => useEditor.getState().setDrag({ kind: 'zone', id, dx, dy }),
          ([dx, dy]) => {
            const s = useEditor.getState();
            s.setDrag(null);
            s.moveZone(id, dx, dy);
          },
        );
      },
      // Drag a selected zone's corner handle to resize it.
      onResizePointerDown: (e, id) => {
        if (e.button !== 0 || readOnly()) return;
        e.preventDefault();
        const z = useEditor.getState().diagram.zones.find((x) => x.id === id);
        if (!z) return;
        const t = useEditor.getState().turn, v = rotRect(z, t);
        // The far corner (as seen) lands on the grid; the new rectangle is turned back into the file.
        const fileRect = (w: number, h: number) => unrotRect({ x: v.x, y: v.y, w, h }, t);
        trackPointer(
          e,
          k(),
          (dx, dy) => (dx === 0 && dy === 0 ? [v.w, v.h] : [Math.max(2, snap(v.x + v.w + dx) - v.x), Math.max(2, snap(v.y + v.h + dy) - v.y)]),
          ([w, h]) => useEditor.getState().setDrag({ kind: 'resize', id, ...fileRect(w, h) }),
          ([w, h]) => {
            const s = useEditor.getState();
            s.setDrag(null);
            const r = fileRect(w, h);
            s.resizeZone(id, r.w, r.h, r.x, r.y);
          },
        );
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  /** Fit a part of the diagram (all of it by default) into the canvas; glide there when asked, unless motion is reduced. */
  const fit = useCallback((part?: Diagram, glide = false, most = 1, below = 0) => {
    const svg = svgRef.current, z = zoomRef.current;
    if (!svg || !z) return;
    const st = useEditor.getState();
    const b = bounds(rotateDiagram(part ?? diagramRef.current, st.turn as Turn), projectionOf(st.flat)), W = svg.clientWidth, H = svg.clientHeight, pad = 48;
    const s = Math.max(ZOOM_MIN, Math.min(most, (W - 2 * pad) / b.w, (H - below - 2 * pad) / b.h));
    const to = zoomIdentity.translate((W - b.w * s) / 2 - b.x0 * s, (H - below - b.h * s) / 2 - b.y0 * s).scale(s);
    fitted.current = to;
    cancelAnimationFrame(anim.current);
    if (!glide || reducedMotion()) { select(svg).call(z.transform, to); return; }
    const from = zoomTransform(svg), t0 = performance.now(), D = 420;
    const tick = (now: number) => {
      const u = Math.min(1, (now - t0) / D), e = 1 - (1 - u) ** 3;
      const k = from.k + (to.k - from.k) * e;
      select(svg).call(z.transform, zoomIdentity.translate(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e).scale(k));
      if (u < 1) anim.current = requestAnimationFrame(tick);
    };
    anim.current = requestAnimationFrame(tick);
  }, []);
  // Fit each newly loaded diagram once; after that the view is the user's.
  useEffect(() => { fit(); }, [docKey, fit]);
  // Present mode: show the step's part, closer than 100% when a zone is small.
  useEffect(() => {
    if (!presenting) return;
    const steps = presentSteps(diagramRef.current);
    const part = steps[Math.min(step, steps.length - 1)]!.part;
    const below = review ? 0 : PRESENT_BAR;
    if (reducedMotion()) {
      fit(part, false, PRESENT_ZOOM_MAX, below);
      return;
    }
    const r = requestAnimationFrame(() => fit(part, true, PRESENT_ZOOM_MAX, below));
    return () => cancelAnimationFrame(r);
  }, [presenting, step, fit, review]);
  // Fit the current review view again when its viewport changes size, including rotation on a phone.
  useEffect(() => {
    const svg = svgRef.current;
    if ((!review && !sim) || !svg) return;
    let width = svg.clientWidth, height = svg.clientHeight;
    const observer = new ResizeObserver(() => {
      const nextWidth = svg.clientWidth, nextHeight = svg.clientHeight;
      if (width === nextWidth && height === nextHeight) return;
      width = nextWidth;
      height = nextHeight;
      if (!width || !height) return;
      if (!review) { fit(); return; }
      const views = presentSteps(diagramRef.current);
      fit(views[Math.min(step, views.length - 1)]!.part, false, PRESENT_ZOOM_MAX);
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, [review, sim, step, fit]);

  // Full screen gives the canvas more room: use it, unless the person has moved or zoomed the view themselves.
  // The window can reach its new size before the event or in steps after it, so sizes are followed for a second.
  useEffect(() => {
    const svg = svgRef.current;
    if (presenting || !svg) return;
    let until = 0;
    const refit = () => {
      if (performance.now() < until && zoomTransform(svg).toString() === fitted.current?.toString()) fit();
    };
    const onChange = () => { until = performance.now() + 1000; refit(); };
    const observer = new ResizeObserver(refit);
    observer.observe(svg);
    document.addEventListener('fullscreenchange', onChange);
    return () => { observer.disconnect(); document.removeEventListener('fullscreenchange', onChange); };
  }, [presenting, fit]);

  const zoomBy = useCallback((factor: number) => {
    const svg = svgRef.current, z = zoomRef.current;
    if (svg && z) select(svg).call(z.scaleBy, factor);
  }, []);

  useEffect(() => {
    const onZoom = (e: Event) => {
      const detail = (e as CustomEvent<'in' | 'out' | 'fit'>).detail;
      if (detail === 'in') zoomBy(1.25);
      else if (detail === 'out') zoomBy(1 / 1.25);
      else if (detail === 'fit') fit();
    };
    window.addEventListener('archboard:zoom', onZoom);
    return () => window.removeEventListener('archboard:zoom', onZoom);
  }, [fit, zoomBy]);

  // A click (not a pan) picks what is under it: a connection, a zone, or nothing.
  const onClick = (ev: MouseEvent) => {
    const t = ev.target as Element;
    if (simulating()) {
      if (!t.closest('[data-block]')) useEditor.getState().select(t.closest('[data-edge]')?.getAttribute('data-edge') ?? null);
      return;
    }
    if (readOnly()) return;
    if (t.closest(NO_PAN)) return;
    const s = useEditor.getState();
    if (s.connectFrom) { s.setConnectFrom(null); return; }
    const edge = t.closest('[data-edge]')?.getAttribute('data-edge');
    const zone = t.closest('[data-zone]')?.getAttribute('data-zone');
    s.select(edge ?? zone ?? null);
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (readOnly()) return;
    if (e.dataTransfer.types.includes(ROLE_MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    const item = e.dataTransfer.getData(ROLE_MIME);
    if (!item || readOnly()) return;
    e.preventDefault();
    const at = groundAt(e.clientX, e.clientY);
    const s = useEditor.getState();
    if (item.startsWith('zone:')) {
      const [, kind, access, pack] = item.split(':');
      s.addZone(kind as ZoneKind, (access || undefined) as 'public' | 'private' | undefined, at, pack ? { pack } : undefined);
    } else if (item.startsWith('technology:')) {
      const [, role, ...key] = item.split(':');
      const choice = role ? technologyChoices(role).find((c) => c.key === key.join(':')) : undefined;
      if (choice && role) s.add(role, at, choice.technology);
    } else s.add(item, at);
  };

  const fromLabel = connectFrom ? diagram.nodes.find((n) => n.id === connectFrom)?.label : null;

  return (
    <div className={`canvas${connectFrom ? ' connecting' : ''}`} onDragOver={onDragOver} onDrop={onDrop}>
      <svg
        ref={svgRef}
        className="iso"
        role="application"
        aria-label={`${diagram.title}: ${diagram.nodes.length} blocks${flat ? ', seen from above' : ' in 3D'}. Tab moves between blocks.`}
        onClick={onClick}
      >
        <g ref={layerRef}>
          <Grid flat={flat} />
          <g className="scene"><Scene d={diagram} h={handlers} replay={replay} /></g>
          {rubber && <line className="rubber" x1={f(rubber.a[0])} y1={f(rubber.a[1])} x2={f(rubber.b[0])} y2={f(rubber.b[1])} markerEnd="url(#head)" />}
        </g>
      </svg>
      {fromLabel && (
        <div className="hintbar" role="status">
          <Icon name="arrow" />
          <span>Pick the block to connect <b>{fromLabel}</b> to. Esc cancels.</span>
        </div>
      )}
      {!presenting && viewOnly && (
        <div className="canvas-tools">
          <div className="seg proj-seg" role="group" aria-label="Projection">
            <button type="button" aria-pressed={!flat} aria-label="3D view" title="Blocks in 3D" onClick={() => useEditor.getState().setFlat(false)}><Icon name="cube" /><span className="lbl">3D</span></button>
            <button type="button" aria-pressed={flat} aria-label="Flat view" title="Seen from above, like a plan" onClick={() => useEditor.getState().setFlat(true)}><Icon name="flat" /><span className="lbl">Flat</span></button>
          </div>
          <button className="btn btn--sm btn--icon" type="button" title="Rotate view (R)" aria-label="Rotate view" onClick={() => useEditor.getState().rotate()}><Icon name="rotate" /></button>
          <button className="btn btn--sm" type="button" title="Present: the whole diagram, then each zone (P)" aria-label="Present" onClick={() => startPresenting()}><Icon name="play" /><span className="lbl">Present</span></button>
        </div>
      )}
      {!presenting && <div className={`zoombar${sim ? ' top' : ''}`}>
        <button type="button" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.25)}><Icon name="minus" /></button>
        <span ref={zoomLabel} className="zoom-val">100%</span>
        <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1.25)}><Icon name="plus" /></button>
        <button className="fit" type="button" aria-label="Fit diagram" title="Fit the whole diagram in the window (0)" onClick={() => fit()}><Icon name="fit" /><span className="lbl">Fit</span></button>
        <FullscreenButton />
      </div>}
    </div>
  );
}
