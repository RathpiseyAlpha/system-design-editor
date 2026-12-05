import { fromTemplate, simulate, type Diagram } from '@archboard/engine';
import { Block, Wire, ZoneShape, ZoneTab, zoneTabWidth } from '../canvas/parts.tsx';
import { bounds, blockBox, ISO, paintOrder, placeLabels, route, tabCandidates } from '../canvas/geometry.ts';
import type { PackId } from '../catalog/packs.ts';

const shop = fromTemplate('mixed-stack');
const run = simulate(shop, { format: 'archboard-scenario', version: 1, duration: 1, load: [{ from: 'n1', rps: [[0, 200]] }] });
const tick = run.ok ? run.result.ticks[0] : undefined;

/** The real editor's renderer, with no editor store, autosave or interactive controls. */
export function DiagramPreview({ pack = 'generic', diagram = shop, traffic = true }: { pack?: PackId; diagram?: Diagram; traffic?: boolean }) {
  const b = bounds(diagram);
  const labels = placeLabels(diagram.zones.map((z) => ({ id: z.id, width: zoneTabWidth(z, pack), at: tabCandidates(z, ISO, zoneTabWidth(z, pack)) })), diagram.nodes.map((n) => blockBox(n)));
  const byId = new Map(diagram.nodes.map((n) => [n.id, n]));
  return <div className="demo-art" role="img" aria-label={`${diagram.title}, a stack of independently chosen technologies`}>
    <div inert><svg viewBox={`${b.x0 - 24} ${b.y0 - 30} ${b.w + 48} ${b.h + 80}`} aria-hidden="true" focusable="false">
      {diagram.zones.map((z) => <ZoneShape key={z.id} z={z} selected={false} />)}
      {diagram.edges.map((e) => <Wire key={e.id} id={e.id} points={route(byId.get(e.from)!, byId.get(e.to)!, diagram.nodes).map(([x, y]) => { const p = ISO.P(x, y); return [p[0], p[1] - ISO.lift]; })} kind={e.kind} selected={false} name="" traffic={traffic && diagram === shop ? { rate: tick?.edges[e.id] ?? 0, dead: false } : undefined} />)}
      {[...diagram.nodes].sort(paintOrder).map((n) => <Block key={n.id} node={n} pack={pack} selected={false} />)}
      {diagram.zones.map((z) => <ZoneTab key={z.id} z={z} pack={pack} at={labels.get(z.id)!} />)}
    </svg></div>
  </div>;
}
