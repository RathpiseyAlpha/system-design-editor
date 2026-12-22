import { fromTemplate, simulate, type Diagram } from '@archboard/engine';
import { Block, bySource, LineGroup, stillDots, ZonePlate, ZoneShape } from '../canvas/parts.tsx';
import { bounds, ISO, paintOrder } from '../canvas/geometry.ts';
import { castPath, lineShapes, platesFor } from '../canvas/lines.ts';
import { showNode, zoneLabel, type PackId } from '../catalog/packs.ts';
import type { Look } from '../state/store.ts';

const shop = fromTemplate('mixed-stack');
const run = simulate(shop, { format: 'archboard-scenario', version: 1, duration: 1, load: [{ from: 'n1', rps: [[0, 200]] }] });
const tick = run.ok ? run.result.ticks[0] : undefined;

/** The real editor's renderer, with no editor store, autosave or interactive controls. */
export function DiagramPreview({ look, pack = 'generic', diagram = shop, traffic = true }: { look: Look; pack?: PackId; diagram?: Diagram; traffic?: boolean }) {
  const b = bounds(diagram);
  const lines = lineShapes(diagram, ISO, { look, product: (n) => showNode(n, pack).short });
  const asks = diagram.zones.map((z) => { const { kind, icon } = zoneLabel(z.kind, z.access, pack, z.technology); return { z, kind, icon: !!icon }; });
  const plates = new Map(platesFor(asks, diagram.nodes, lines, ISO, look).map((p) => [p.id, p]));
  return <div className="demo-art" role="img" aria-label={`${diagram.title}, a stack of independently chosen technologies`}>
    <div inert><svg viewBox={`${b.x0 - 24} ${b.y0 - 30} ${b.w + 48} ${b.h + 80}`} aria-hidden="true" focusable="false">
      {diagram.zones.map((z) => <ZoneShape key={z.id} z={z} selected={false} />)}
      <path className="wire-cast" d={castPath(lines, ISO)} />
      {[...diagram.nodes].sort(paintOrder).map((n) => <Block key={n.id} node={n} pack={pack} selected={false} />)}
      {bySource(lines).map((group) => <LineGroup key={group[0]!.edge.from} lines={group} transit={look === 'transit-map'} still={stillDots()}
        stateOf={({ id }) => ({ traffic: traffic && diagram === shop ? { rate: tick?.edges[id] ?? 0, dead: false } : undefined })} />)}
      {diagram.zones.map((z) => <ZonePlate key={z.id} z={z} plate={plates.get(z.id)!} pack={pack} />)}
    </svg></div>
  </div>;
}
