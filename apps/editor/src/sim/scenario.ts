// Simulate mode's scenario presets (SPEC section 13.1, design page Screen E): each preset the user ticks becomes part of one
// scenario file (archboard-scenario v1) that the engine runs. Pure functions, so they are tested without a browser.
import { defaultsFor, parseScenario, roleInfo, type Diagram, type Scenario, type SimFlow } from '@archboard/engine';

export interface ScenarioConfig {
  duration: number;
  seed: number;
  steady: { on: boolean; rps: number };
  spike: { on: boolean; from: number; to: number; at: number; recoverAt?: number };
  blockFail: { on: boolean; node: string; at: number; recoverAt?: number };
  zoneDown: { on: boolean; zone: string; at: number; recoverAt?: number };
  regionDown: { on: boolean; zone: string; at: number; recoverAt?: number };
  slowDb: { on: boolean; node: string; latency: number; capacity: number; at: number; recoverAt?: number };
  cacheMiss: { on: boolean; node: string; value: number; at: number; recoverAt?: number };
  backlog: { on: boolean; node: string; consumers: number; at: number; recoverAt?: number };
  linkCut: { on: boolean; edge: string; at: number; recoverAt?: number };
  expect: { errorPct: number; p95: number; maxOutage?: number };
  sourceRates?: Record<string, number>;
  flow?: SimFlow;
  mix?: { id: string; flow: SimFlow; rates?: Record<string, number> }[];
  retry?: Scenario['retry'];
}

export const DEFAULT_CONFIG: ScenarioConfig = {
  duration: 300,
  seed: 1,
  steady: { on: true, rps: 200 },
  spike: { on: false, from: 200, to: 2000, at: 60 },
  blockFail: { on: false, node: '', at: 120 },
  zoneDown: { on: false, zone: '', at: 120 },
  regionDown: { on: false, zone: '', at: 120 },
  slowDb: { on: false, node: '', latency: 4, capacity: 0.5, at: 120 },
  cacheMiss: { on: false, node: '', value: 0.2, at: 60 },
  backlog: { on: false, node: '', consumers: 0.3, at: 60 },
  linkCut: { on: false, edge: '', at: 120 },
  expect: { errorPct: 1, p95: 1000 },
};

/** What each preset can point at in this diagram. */
export function targets(d: Diagram) {
  const nodes = [...d.nodes].sort((a, b) => a.label.localeCompare(b.label));
  const cat = (role: string) => roleInfo(role).category;
  return {
    sources: d.nodes.filter((n) => cat(n.role) === 'client'),
    blocks: nodes.filter((n) => cat(n.role) !== 'client'),
    zones: d.zones.filter((z) => z.kind !== 'region'),
    regions: d.zones.filter((z) => z.kind === 'region'),
    databases: nodes.filter((n) => cat(n.role) === 'database' && n.role !== 'cache'),
    caches: nodes.filter((n) => n.role === 'cache' || defaultsFor(n.role).hitRate !== undefined),
    queues: nodes.filter((n) => cat(n.role) === 'messaging'),
    edges: d.edges.filter((e) => e.kind !== 'data'),
  };
}

/** m:ss for a second count. */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** "1:30", "90" or "1:30.0" back to seconds; null when it is not a time. */
export function parseClock(v: string): number | null {
  const m = /^\s*(?:(\d{1,2}):)?(\d{1,4})\s*$/.exec(v);
  if (!m) return null;
  return (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
}

/** The ticked presets as one scenario, or what is missing (in words for the panel). */
export function buildScenario(c: ScenarioConfig, d: Diagram): { ok: true; scenario: Scenario } | { ok: false; errors: string[] } {
  const t = targets(d), errors: string[] = [];
  if (!t.sources.length) errors.push('Add a Users block (or another block that sends traffic): load enters there.');
  const rps: [number, number][] = c.spike.on ? [[0, c.spike.from], [c.spike.at, c.spike.to]] : [[0, c.steady.on ? c.steady.rps : 0]];
  if (c.spike.on && c.spike.recoverAt !== undefined) rps.push([c.spike.recoverAt, c.spike.from]);
  if (!c.spike.on && !c.steady.on) errors.push('Tick Steady load or Traffic spike: without load there is nothing to simulate.');
  const events: Scenario['events'] = [];
  const need = (on: boolean, id: string, what: string) => { if (on && !id) errors.push(`Pick ${what}.`); return on && !!id; };
  if (need(c.blockFail.on, c.blockFail.node, 'the block that fails')) events.push({ at: c.blockFail.at, type: 'fail', node: c.blockFail.node });
  if (need(c.zoneDown.on, c.zoneDown.zone, 'the zone that goes down')) events.push({ at: c.zoneDown.at, type: 'fail', zone: c.zoneDown.zone });
  if (need(c.regionDown.on, c.regionDown.zone, 'the region that goes down')) events.push({ at: c.regionDown.at, type: 'fail', zone: c.regionDown.zone });
  if (need(c.slowDb.on, c.slowDb.node, 'the slow database')) events.push({ at: c.slowDb.at, type: 'slow', node: c.slowDb.node, latency: c.slowDb.latency, capacity: c.slowDb.capacity });
  if (need(c.cacheMiss.on, c.cacheMiss.node, 'the cache')) events.push({ at: c.cacheMiss.at, type: 'hit-rate', node: c.cacheMiss.node, value: c.cacheMiss.value });
  if (need(c.backlog.on, c.backlog.node, 'the queue')) events.push({ at: c.backlog.at, type: 'backlog', node: c.backlog.node, consumers: c.backlog.consumers });
  if (need(c.linkCut.on, c.linkCut.edge, 'the connection that is cut')) events.push({ at: c.linkCut.at, type: 'cut', edge: c.linkCut.edge });
  const recovering = [
    ['Traffic spike', c.spike, null], ['Block fails', c.blockFail, { node: c.blockFail.node }],
    ['Zone goes down', c.zoneDown, { zone: c.zoneDown.zone }], ['Region goes down', c.regionDown, { zone: c.regionDown.zone }],
    ['Slow database', c.slowDb, { node: c.slowDb.node }], ['Cache misses', c.cacheMiss, { node: c.cacheMiss.node }],
    ['Queue backlog', c.backlog, { node: c.backlog.node }], ['Link cut', c.linkCut, { edge: c.linkCut.edge }],
  ] as const;
  for (const [name, preset, target] of recovering) {
    if (!preset.on) continue;
    if (preset.at >= c.duration) errors.push(`${name}: an event at ${clock(preset.at)} is after the end (${clock(c.duration)}).`);
    if (preset.recoverAt === undefined) continue;
    if (preset.recoverAt <= preset.at || preset.recoverAt >= c.duration) errors.push(`${name}: recovery must be after the problem starts and before the scenario ends.`);
    else if (target && Object.values(target)[0]) events.push({ at: preset.recoverAt, type: 'recover', ...target });
  }
  const sourcesFor = (flow?: SimFlow) => {
    const ids = flow && new Set(flow.edges);
    return ids ? t.sources.filter((s) => d.edges.some((e) => ids.has(e.id) && e.from === s.id)) : t.sources;
  };
  const loadFor = (flow?: SimFlow, rates?: Record<string, number>): Scenario['load'] => {
    const sources = sourcesFor(flow);
    if (sources.length > 20) errors.push('Select at most 20 traffic sources per flow.');
    if (flow && !sources.length) errors.push(`Include a connection from a traffic source in "${flow.name}".`);
    return sources.map((s) => {
      const rate = rates?.[s.id];
      return { from: s.id, rps: !c.spike.on && rate !== undefined ? [[0, rate]] : rps };
    });
  };
  const workloads = c.mix?.map(({ id, flow, rates }) => ({ id, flow, load: loadFor(flow, rates) }));
  const load = workloads ? [] : loadFor(c.flow, c.sourceRates);
  if (errors.length) return { ok: false, errors };
  return parseScenario({
      format: 'archboard-scenario', version: 1, title: workloads ? `${workloads.length} named flows · ${title(c)}`.slice(0, 120) : c.flow ? `${c.flow.name} · ${title(c)}`.slice(0, 120) : title(c), for: { title: d.title.slice(0, 80) },
      duration: c.duration, seed: c.seed,
      load, flow: workloads ? undefined : c.flow, workloads, retry: c.retry,
      events: events.sort((a, b) => a.at - b.at),
      expect: { errorRate: c.expect.errorPct / 100, p95: c.expect.p95, maxOutage: c.expect.maxOutage },
  }, d);
}

function title(c: ScenarioConfig): string {
  const parts = [
    c.spike.on ? `Spike to ${c.spike.to} req/s` : c.steady.on ? `${c.steady.rps} req/s` : '',
    c.blockFail.on ? 'a block fails' : '', c.zoneDown.on ? 'a zone goes down' : '', c.regionDown.on ? 'a region goes down' : '',
    c.slowDb.on ? 'slow database' : '', c.cacheMiss.on ? 'cache misses' : '', c.backlog.on ? 'queue backlog' : '', c.linkCut.on ? 'a link is cut' : '',
  ].filter(Boolean);
  const s = parts.join(', then ');
  return (s.charAt(0).toUpperCase() + s.slice(1)).slice(0, 120) || 'Scenario';
}

/** Zones down and connections cut at second t (for drawing): fail, cut and recover events up to t, in order. */
export function stateAt(s: Scenario, t: number): { zones: Set<string>; cut: Set<string> } {
  const zones = new Set<string>(), cut = new Set<string>();
  for (const e of [...s.events].sort((a, b) => a.at - b.at)) {
    if (e.at > t) break;
    if (e.type === 'fail' && e.zone) zones.add(e.zone);
    if (e.type === 'cut' && e.edge) cut.add(e.edge);
    if (e.type === 'recover') { if (e.zone) zones.delete(e.zone); if (e.edge) cut.delete(e.edge); }
  }
  return { zones, cut };
}

/** One line per event, for the timeline and "What happened". */
export function describeEvent(e: Scenario['events'][number], d: Diagram): string {
  const name = (idn?: string) => `"${d.nodes.find((n) => n.id === idn)?.label ?? d.zones.find((z) => z.id === idn)?.label ?? idn}"`;
  const edgeName = (idn?: string) => { const x = d.edges.find((e) => e.id === idn); return x ? `${name(x.from)} > ${name(x.to)}` : `"${idn}"`; };
  const who = e.node ? name(e.node) : e.zone ? name(e.zone) : e.edge ? edgeName(e.edge) : `every ${roleInfo(e.role ?? 'custom').name}`;
  switch (e.type) {
    case 'fail': return `${who} goes down.`;
    case 'recover': return `${who} is back.`;
    case 'slow': return `${who} slows down: ${e.latency ?? 1}× latency, ${Math.round((e.capacity ?? 1) * 100)}% capacity.`;
    case 'hit-rate': return `${who} hit rate drops to ${Math.round((e.value ?? 0) * 100)}%.`;
    case 'backlog': return `${who} consumers slow to ${Math.round((e.consumers ?? 1) * 100)}%.`;
    case 'cut': return `The connection ${who} is cut.`;
  }
}
