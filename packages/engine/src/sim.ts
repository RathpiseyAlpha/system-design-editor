// The simulation engine (SPEC section 13, M4): a teaching model with indicative numbers. Rate-based, one tick per simulated
// second, reading roles, zones and connections (never products), so every icon pack gives the same result. What each step
// means is defined in SPEC sections 12 and 13.4 (the numbers in the comments refer to decision 39).
// Deterministic: blocks and connections in a fixed order, no clock, no Math.random, values rounded each tick.
import { z } from 'zod';
import { isRole, roleInfo } from './roles.ts';
import type { DEdge, DNode, Diagram, DZone } from './format.ts';
import { flowErrors, flowSchema, reachable, type SimFlow } from './sim-flow.ts';
import { calibratedCapacity, summarizeResourceCost, type CpuCreditCostTick, type ResourceCost } from './resources.ts';
import { burstCapacity, cpuPlan, resizeCpu, settleCpu, type CpuLedger, type CpuPlan } from './sim-cpu.ts';
import { advanceMessages, createMessages, dispatchMessages, emptyQueueWork, type Delivery, type MessageState, type QueueWork } from './sim-messages.ts';
export type { QueueWork } from './sim-messages.ts';

export const SIM_ENGINE = 'sim-10';
export const SCENARIO_FORMAT = 'archboard-scenario';
export const SCENARIO_VERSION = 1;
export const SCENARIO_LIMITS = { duration: 3600, events: 50, load: 20, points: 50, workloads: 8 } as const;

// ---------------------------------------------------------------- role defaults (section 13.3)

export interface BlockDefaults { instances: number; capacity: number; latency: number; hitRate?: number; queueSize?: number; fn?: boolean }
const d = (instances: number, capacity: number, latency: number, extra: Partial<BlockDefaults> = {}): BlockDefaults => ({ instances, capacity, latency, ...extra });
const QUEUE = d(1, 10_000, 5, { queueSize: 100_000 });
const OTHER = d(1, 1000, 5);
const COMPUTE = d(2, 500, 25);
export const ROLE_DEFAULTS: Record<string, BlockDefaults> = {
  'load-balancer': d(1, 20_000, 1), dns: d(1, 50_000, 1), cdn: d(1, 50_000, 5, { hitRate: 0.6 }), 'api-gateway': d(1, 10_000, 5), waf: d(1, 20_000, 2), nat: d(1, 10_000, 1), 'network-gateway': d(1, 50_000, 1),
  service: COMPUTE, 'web-app': COMPUTE, containers: COMPUTE, kubernetes: COMPUTE, job: COMPUTE, autoscaling: COMPUTE, vm: d(1, 300, 25), custom: d(1, 500, 25),
  function: d(0, 10, 30, { fn: true }),
  'relational-db': d(1, 1000, 5), 'nosql-db': d(1, 5000, 3), search: d(1, 500, 20), warehouse: d(1, 50, 500), cache: d(1, 20_000, 1, { hitRate: 0.8 }),
  'object-storage': d(1, 5000, 20), 'block-storage': d(1, 2000, 2), 'file-storage': d(1, 2000, 2),
  queue: QUEUE, pubsub: QUEUE, stream: QUEUE,
  monitoring: OTHER, logs: OTHER, identity: OTHER, secrets: OTHER, registry: OTHER,
};
export const defaultsFor = (role: string): BlockDefaults => ROLE_DEFAULTS[role] ?? d(1, 500, 25);
const isSource = (role: string) => roleInfo(role).category === 'client';
const isQueue = (role: string) => roleInfo(role).category === 'messaging';
const isDatabase = (role: string) => roleInfo(role).category === 'database' && role !== 'cache';

// ---------------------------------------------------------------- scenario file (section 13.2)

const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const eventSchema = z.object({
  at: z.number().min(0).max(SCENARIO_LIMITS.duration),
  type: z.enum(['fail', 'recover', 'slow', 'hit-rate', 'backlog', 'cut']),
  node: id.optional(), zone: id.optional(), edge: id.optional(), role: z.string().refine(isRole, { message: 'is not a role in the catalog' }).optional(),
  latency: z.number().min(0.01).max(100).optional(),
  capacity: z.number().min(0).max(100).optional(),
  value: z.number().min(0).max(1).optional(),
  consumers: z.number().min(0).max(100).optional(),
}).strict().superRefine((e, ctx) => {
  const targets = [e.node, e.zone, e.edge, e.role].filter((x) => x !== undefined).length;
  if (targets !== 1) ctx.addIssue({ code: 'custom', message: 'name exactly one target: node, zone, edge or role' });
  const need = (ok: boolean, msg: string) => { if (!ok) ctx.addIssue({ code: 'custom', message: msg }); };
  if (e.type === 'cut') need(e.edge !== undefined, 'cut takes an edge');
  if (e.type === 'slow') need((e.latency !== undefined || e.capacity !== undefined) && (e.node !== undefined || e.role !== undefined), 'slow takes a node or role and a latency or capacity factor');
  if (e.type === 'hit-rate') need(e.value !== undefined && e.edge === undefined && e.zone === undefined, 'hit-rate takes a value and a node or role');
  if (e.type === 'backlog') need(e.consumers !== undefined && e.edge === undefined && e.zone === undefined, 'backlog takes a consumers factor and a node or role');
  if (e.type === 'fail') need(e.edge === undefined, 'fail takes a node, zone or role (use cut for a connection)');
  if (e.type !== 'slow') need(e.latency === undefined && e.capacity === undefined, 'only slow takes latency and capacity factors');
  if (e.type !== 'hit-rate') need(e.value === undefined, 'only hit-rate takes a value');
  if (e.type !== 'backlog') need(e.consumers === undefined, 'only backlog takes a consumers factor');
});
const loadSchema = z.array(z.object({ from: id, rps: z.array(z.tuple([z.number().min(0).max(SCENARIO_LIMITS.duration), z.number().min(0).max(1_000_000)])).min(1).max(SCENARIO_LIMITS.points) }).strict()).max(SCENARIO_LIMITS.load);
export const scenarioSchema = z.object({
  format: z.literal(SCENARIO_FORMAT),
  version: z.literal(SCENARIO_VERSION),
  title: z.string().max(120).default('Scenario'),
  for: z.object({ title: z.string().max(80).optional(), hash: z.string().max(80).optional() }).strict().optional(),
  duration: z.number().int().min(1).max(SCENARIO_LIMITS.duration).default(300),
  seed: z.number().int().min(0).max(2 ** 31 - 1).default(1),
  load: loadSchema.default([]),
  events: z.array(eventSchema).max(SCENARIO_LIMITS.events).default([]),
  flow: flowSchema.optional(),
  workloads: z.array(z.object({ id, flow: flowSchema, load: loadSchema.min(1) }).strict()).min(1).max(SCENARIO_LIMITS.workloads).optional(),
  retry: z.object({ attempts: z.number().int().min(1).max(5), backoffSeconds: z.number().int().min(1).max(120) }).strict().optional(),
  expect: z.object({ errorRate: z.number().min(0).max(1).optional(), p95: z.number().min(1).max(600_000).optional(), maxOutage: z.number().int().min(0).max(SCENARIO_LIMITS.duration).optional() }).strict().default({}),
}).strict();
export type Scenario = z.infer<typeof scenarioSchema>;
export type SimEvent = Scenario['events'][number];

/** Read a scenario and check every id it names against the diagram. */
export function parseScenario(data: unknown, dgm: Diagram): { ok: true; scenario: Scenario } | { ok: false; errors: string[] } {
  const r = scenarioSchema.safeParse(data);
  if (!r.success) return { ok: false, errors: r.error.issues.slice(0, 20).map((i) => `${i.path.length ? i.path.join('.') + ': ' : ''}${i.message}`) };
  const zones = new Set(dgm.zones.map((z) => z.id)), edges = new Map(dgm.edges.map((e) => [e.id, e]));
  const errors: string[] = [];
  const byNode = new Map(dgm.nodes.map((n) => [n.id, n]));
  const validateLoad = (l: Scenario['load'][number], path: string) => {
    const n = byNode.get(l.from);
    if (!n) errors.push(`${path}.from: no block has the id "${l.from}"`);
    // Load enters where people and outside systems are: a block of the client category (section 13.3).
    else if (!isSource(n.role)) errors.push(`${path}.from: "${n.label}" is a ${roleInfo(n.role).name} block; load enters at a Users, Mobile app, Device or External system block`);
  };
  if (r.data.workloads) {
    if (r.data.flow || r.data.load.length) errors.push('Use named workloads or the single-flow and load fields.');
    if (new Set(r.data.workloads.map((w) => w.id)).size !== r.data.workloads.length) errors.push('Workload IDs must be unique.');
    for (const [i, w] of r.data.workloads.entries()) {
      w.load.forEach((l, j) => validateLoad(l, `workloads.${i}.load.${j}`));
      errors.push(...flowErrors(dgm, w.flow, w.load.map((l) => l.from)).map((message) => `${w.flow.name}: ${message}`));
    }
  } else {
    if (!r.data.load.length) errors.push('Add a traffic source.');
    r.data.load.forEach((l, i) => validateLoad(l, `load.${i}`));
  }
  r.data.events.forEach((e, i) => {
    const path = `events.${i}`;
    if (Math.ceil(e.at) >= r.data.duration) errors.push(`${path}.at: the event must take effect before the scenario ends`);
    if (e.node !== undefined && !byNode.has(e.node)) errors.push(`${path}.node: no block has the id "${e.node}"`);
    if (e.zone !== undefined && !zones.has(e.zone)) errors.push(`events.${i}.zone: no zone has the id "${e.zone}"`);
    if (e.edge !== undefined) {
      const edge = edges.get(e.edge);
      if (!edge) errors.push(`${path}.edge: no connection has the id "${e.edge}"`);
      else if (edge.kind === 'data') errors.push(`${path}.edge: data connections carry no simulated traffic`);
    }
    if (e.role !== undefined && !dgm.nodes.some((n) => n.role === e.role)) errors.push(`${path}.role: no block uses the role "${e.role}"`);
    const role = e.role ?? (e.node === undefined ? undefined : byNode.get(e.node)?.role);
    if (!role) return;
    if (e.type === 'hit-rate' && defaultsFor(role).hitRate === undefined) errors.push(`${path}: hit-rate requires a Cache or CDN block`);
    if (e.type === 'backlog' && !isQueue(role)) errors.push(`${path}: backlog requires a messaging block`);
    if (e.type === 'slow' && isSource(role)) errors.push(`${path}: client blocks generate load and have no simulated capacity or latency`);
  });
  if (r.data.flow) errors.push(...flowErrors(dgm, r.data.flow, r.data.load.map((l) => l.from)));
  return errors.length ? { ok: false, errors } : { ok: true, scenario: r.data };
}

// ---------------------------------------------------------------- results

export interface ScalingTick {
  mode: 'horizontal' | 'vertical';
  ready: number;
  size: number;
  warming: number;
  readyAt: number | null;
  requested: number;
  cancelled: number;
}
export interface NodeTick { arrival: number; accepted: number; util: number; instances: number; scaling?: ScalingTick; latency: number; failed: boolean; queue?: number; retained?: number; queueWork?: QueueWork; cpu?: CpuCreditCostTick }
export interface FlowResult { id: string; name: string; offered: number; served: number; errorRate: number; p95: number }
export interface RetryResult { original: number; attempts: number; recovered: number; exhausted: number; pending: number }
export interface Tick { t: number; offered: number; served: number; errorRate: number; p95: number; usersServed: boolean; backgroundFailures: number; nodes: Record<string, NodeTick>; edges: Record<string, number>; flows?: FlowResult[]; retries?: RetryResult }
export type Verdict = 'handles' | 'breaks' | 'inconclusive';
export interface SimSummary {
  offered: number; served: number; errorRate: number; p95: number;
  maxQueue: { node: string; length: number } | null; growingQueues: string[]; stalledQueues: string[];
  queues: ({ node: string; remaining: number } & QueueWork)[];
  queueFailures: number;
  backgroundFailures: number;
  usersServed: boolean; verdict: Verdict;
  bottleneck: { node: string; peakUtil: number } | null;
  spofs: { kind: 'node' | 'zone'; id: string }[];
  spofAt: number | null;
  longestOutage: { start: number; duration: number } | null;
  cost?: ResourceCost;
  flows?: FlowResult[];
  retries?: RetryResult;
  hints: string[];
}
export interface SimResult { engine: string; ticks: Tick[]; summary: SimSummary }

// ---------------------------------------------------------------- the model

const r3 = (v: number) => Math.round(v * 1000) / 1000;
function weightedLatency(samples: { served: number; p95: number }[]) {
  const active = samples.filter((sample) => sample.served > 0).sort((a, b) => a.p95 - b.p95);
  const goal = active.reduce((sum, sample) => sum + sample.served, 0) * 0.95;
  let accumulated = 0;
  for (const sample of active) {
    accumulated += sample.served;
    if (accumulated >= goal) return sample.p95;
  }
  return 0;
}
// Preserve the strict comparison for existing positive limits, and allow exactly zero at a zero limit.
const withinErrorLimit = (errors: number, offered: number, limit: number) =>
  offered > 0 && (limit === 0 ? errors === 0 : errors < offered * limit);
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
export const ERROR_RATE = 0.01;
export const P95_MS = 1000;
const SCALE_UP_S = 30, SCALE_DOWN_S = 60, WARMUP_S = 60, COLD_START_MS = 300, FN_MAX = 1000;

interface Params { instances: number; capacity: number; latency: number; hitRate: number; queueSize: number; retries: number; fn: boolean; autoscale: { mode: ScalingTick['mode']; min: number; max: number; threshold: number; warmup: number } | null; cpu?: CpuPlan }
interface NodeState { failed: boolean; latF: number; capF: number; hitRate: number; consumers: number; instances: number; size: number; pending: { at: number; add: number }[]; above: number | null; below: number | null; pendingBelow: number | null; queue: number; messages?: MessageState; cpu?: CpuLedger }
type DeferredSend =
  | { kind: 'cache'; rate: number; caller: string; lookup: DEdge; origins: DEdge[] }
  | { kind: 'after'; rate: number; edge: DEdge; prerequisite: DEdge };
interface TraceProbabilities { acceptance: Map<string, number>; cacheHit: Map<string, number>; routes: Map<string, DEdge[]>; timeouts: Set<string>; backgroundSuccess: Map<string, number> }
type FlowLoads = Map<string, Map<string, number>>;
interface SourceResult { flow: string; source: string; offered: number; served: number; p95: number }
interface TickResult { tick: Tick; offered: number; errors: number; queueFailures: number; backgroundFailures: number; queueWork: Map<string, QueueWork>; sources: SourceResult[] }
interface FlowBarrier { arrival: number; deliveries?: Delivery[] }
interface FlowTick {
  edges: Record<string, number>;
  scaleDemand: Map<string, number>;
  backgroundFailures: number;
  sources: SourceResult[];
  trace: TraceProbabilities;
}
const roundQueueWork = (work: QueueWork): QueueWork => ({
  enqueued: r3(work.enqueued), rejected: r3(work.rejected), dispatched: r3(work.dispatched),
  delivered: r3(work.delivered), failedAfterDelivery: r3(work.failedAfterDelivery),
  completed: r3(work.completed), retried: r3(work.retried), expired: r3(work.expired), enqueuedCopies: r3(work.enqueuedCopies),
});

class Model {
  readonly nodes: DNode[];
  readonly edges: DEdge[];
  readonly order: DNode[];
  readonly params = new Map<string, Params>();
  readonly out = new Map<string, DEdge[]>();
  readonly around = new Map<string, string[]>();
  readonly node = new Map<string, DNode>();
  readonly background: Set<string>;
  readonly inlineCaches: Set<string>;
  readonly cachePairs = new Map<string, { cache: DEdge; dbs: DEdge[] }>();
  readonly routes: Map<string, NonNullable<Scenario['flow']>['routes'][number]>;
  readonly prerequisites = new Map<string, DEdge>();
  readonly gated = new Map<string, DEdge[]>();
  readonly lanes: { id: string; name: string; model: Model }[];
  readonly workers = new Map<string, string>();

  constructor(readonly d: Diagram, flow?: SimFlow, workloads?: Scenario['workloads']) {
    this.lanes = workloads?.map((entry) => ({ id: entry.id, name: entry.flow.name, model: new Model(d, entry.flow) }))
      ?? [{ id: '', name: flow?.name ?? 'All traffic', model: this }];
    if (workloads) flow = { name: 'Workload mix', edges: [...new Set(workloads.flatMap((w) => w.flow.edges))], background: [], caches: [], routes: [] };
    this.nodes = [...d.nodes].sort(byId);
    this.edges = [...d.edges].sort(byId).map((edge) => {
      const shares = flow?.shares;
      return shares && Object.hasOwn(shares, edge.id) ? { ...edge, sim: { ...edge.sim, share: shares[edge.id] } } : edge;
    });
    const included = flow && new Set(flow.edges);
    this.background = new Set(flow?.background);
    this.inlineCaches = new Set(flow?.inlineCaches);
    this.routes = new Map(flow?.routes.map((route) => [route.from, route]));
    const zones = new Map<string, DZone>(d.zones.map((z) => [z.id, z]));
    for (const n of this.nodes) {
      this.node.set(n.id, n);
      const def = defaultsFor(n.role), s = n.sim ?? {};
      const mode = s.autoscale?.mode ?? 'horizontal';
      const floor = mode === 'vertical' ? 1 : 0;
      const as = s.autoscale ? { mode, min: Math.max(floor, s.autoscale.min), max: Math.max(floor, s.autoscale.min, s.autoscale.max), threshold: s.autoscale.threshold, warmup: s.autoscale.warmup ?? WARMUP_S } : null;
      let inst = s.instances ?? def.instances;
      if (as?.mode === 'horizontal') inst = Math.min(as.max, Math.max(as.min, inst));
      if (as?.mode === 'vertical') inst = Math.max(1, inst);
      const calibrated = calibratedCapacity(n);
      this.params.set(n.id, { instances: inst, capacity: calibrated ?? s.capacity ?? def.capacity, latency: s.latency ?? def.latency, hitRate: s.hitRate ?? def.hitRate ?? 0, queueSize: s.queueSize ?? def.queueSize ?? 0, retries: s.retries ?? 0, fn: !!def.fn, autoscale: as,
        cpu: calibrated === undefined ? undefined : cpuPlan(s.resource) });
      const chain: string[] = [];
      for (let z = n.zone; z !== undefined && zones.has(z) && chain.length < 40 && !chain.includes(z); z = zones.get(z)!.parent) chain.push(z);
      this.around.set(n.id, chain);
    }
    for (const e of this.edges) if (e.kind !== 'data' && (!included || included.has(e.id)) && this.node.has(e.from) && this.node.has(e.to)) this.out.set(e.from, [...(this.out.get(e.from) ?? []), e]);
    if (flow) {
      const byEdge = new Map(this.edges.map((e) => [e.id, e]));
      for (const binding of flow.caches) {
        const cache = byEdge.get(binding.lookup)!;
        this.cachePairs.set(cache.from, { cache, dbs: binding.origins.map((id) => byEdge.get(id)!) });
      }
      for (const [id, prerequisite] of Object.entries(flow.after ?? {})) {
        const edge = byEdge.get(id)!, first = byEdge.get(prerequisite)!;
        this.prerequisites.set(id, first);
        this.gated.set(prerequisite, [...(this.gated.get(prerequisite) ?? []), edge]);
      }
    } else {
      for (const [caller, deps] of this.out) {
        if (this.node.get(caller)!.role === 'load-balancer' || isQueue(this.node.get(caller)!.role)) continue;
        const cache = deps.find((e) => this.node.get(e.to)!.role === 'cache');
        const dbs = cache ? deps.filter((e) => isDatabase(this.node.get(e.to)!.role)) : [];
        if (cache && dbs.length) this.cachePairs.set(caller, { cache, dbs });
      }
    }
    const original = this.flowOrder();
    const precedences: [string, string][] = [];
    for (const { model } of this.lanes) {
      for (const { cache, dbs } of model.cachePairs.values()) for (const db of dbs) precedences.push([cache.to, db.to]);
      for (const es of model.gated.values()) for (const e of es) precedences.push([model.prerequisites.get(e.id)!.to, e.to]);
    }
    this.order = precedences.length ? this.flowOrder(precedences) : original;
    for (const n of this.nodes.filter((node) => isQueue(node.role))) {
      const consumers = this.lanes.filter(({ model }) => model.out.get(n.id)?.length);
      const [first] = consumers;
      if (first) {
        const signature = first.model.workerSignature(n.id);
        if (consumers.some(({ model }) => model.workerSignature(n.id) !== signature)) {
          throw new CycleError(`Shared messaging block "${n.label}" needs one common consumer path. Include the consumer path in one flow or give it identical settings in every flow that includes it.`);
        }
        this.workers.set(n.id, first.id);
      }
    }
  }

  private workerSignature(queue: string): string {
    const downstream = reachable([...this.out.values()].flat(), [queue]);
    return JSON.stringify(this.nodes.filter((n) => downstream.has(n.id)).map(({ id }) => [
      id, this.out.get(id)?.map((e) => [e.id, e.sim?.share, this.background.has(e.id), this.prerequisites.get(e.id)?.id]),
      this.routes.get(id), this.inlineCaches.has(id), this.cachePairs.get(id)?.cache.id, this.cachePairs.get(id)?.dbs.map((e) => e.id),
    ]));
  }

  routing(node: DNode, live: (e: DEdge) => boolean): DEdge[] | null {
    const route = this.routes.get(node.id);
    if (!route && node.role !== 'load-balancer') return null;
    const deps = this.out.get(node.id) ?? [];
    const healthy = deps.filter(live);
    if (route?.policy === 'failover') {
      const target = route.targets.map((id) => healthy.find((e) => e.id === id)).find((e) => e !== undefined);
      return target ? [target] : [];
    }
    return healthy.filter((e) => (e.sim?.share ?? 1) > 0);
  }

  /** (3) Flow order: topological over request and async connections (and a queue's outgoing ones), id order breaking ties. */
  private flowOrder(precedences: [string, string][] = []): DNode[] {
    const indeg = new Map(this.nodes.map((n) => [n.id, 0]));
    const next = new Map<string, Set<string>>();
    const link = (from: string, to: string) => {
      const toSet = next.get(from) ?? new Set<string>();
      if (toSet.has(to)) return;
      toSet.add(to);
      next.set(from, toSet);
      indeg.set(to, indeg.get(to)! + 1);
    };
    for (const es of this.out.values()) for (const e of es) link(e.from, e.to);
    for (const [from, to] of precedences) link(from, to);
    const ready = this.nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
    const order: DNode[] = [];
    while (ready.length) {
      ready.sort();
      const idn = ready.shift()!;
      order.push(this.node.get(idn)!);
      for (const to of next.get(idn) ?? []) {
        const k = indeg.get(to)! - 1;
        indeg.set(to, k);
        if (k === 0) ready.push(to);
      }
    }
    if (order.length < this.nodes.length) {
      const stuck = this.nodes.filter((n) => !order.includes(n)).map((n) => `"${n.label}"`);
      if (precedences.length) throw new CycleError(`Cache or call ordering conflicts with another path through ${stuck.slice(0, 6).join(', ')}. Use independent calls or change the flow.`);
      throw new CycleError(`These blocks call each other in a circle, so requests never end: ${stuck.slice(0, 6).join(', ')}${stuck.length > 6 ? ' and more' : ''}. Remove one connection of the circle, or make it a data connection.`);
    }
    return order;
  }

  freshState(): Map<string, NodeState> {
    return new Map(this.nodes.map((n) => {
      const p = this.params.get(n.id)!;
      const messages = isQueue(n.role) ? createMessages(n.role, (this.out.get(n.id) ?? []).map((e) => e.id), p.retries) : undefined;
      return [n.id, { failed: false, latF: 1, capF: 1, hitRate: p.hitRate, consumers: 1, instances: p.instances, size: p.autoscale?.mode === 'vertical' ? p.autoscale.min : 1, pending: [], above: null, below: null, pendingBelow: null, queue: 0, messages,
        cpu: p.cpu ? { units: 0, credits: 0 } : undefined }];
    }));
  }

  /** A broker plans delivery before its consumers advance. Check the same ready units and CPU budget. */
  private deliveryCapacity(id: string, state: NodeState) {
    const p = this.params.get(id)!;
    const units = state.instances * state.size;
    let rated = p.fn ? FN_MAX * p.capacity : units * p.capacity;
    if (p.cpu && state.cpu) {
      const ledger = { ...state.cpu };
      resizeCpu(p.cpu, ledger, units);
      rated = burstCapacity(p.cpu, ledger);
    }
    return Math.min(rated * state.capF, this.node.get(id)?.sim?.rateLimit ?? Infinity);
  }

  private wakeCapacity(id: string, state: NodeState) {
    const p = this.params.get(id)!;
    if (state.instances || p.fn || p.autoscale?.mode !== 'horizontal') return 0;
    return Math.min(p.autoscale.max * p.capacity * state.capF, this.node.get(id)?.sim?.rateLimit ?? Infinity);
  }

  /** All flows admit at the same physical block before any flow sends work to its next hop. */
  tick(t: number, offered: FlowLoads, st: Map<string, NodeState>, failedZones: Set<string>, cut: Set<string>, autoscale: boolean, maxErr: number, trace?: Map<string, TraceProbabilities>): TickResult {
    const down = (idn: string) => st.get(idn)!.failed || this.around.get(idn)!.some((z) => failedZones.has(z));
    const lat = new Map<string, number>(), totals = new Map<string, { arrival: number; accepted: number; capacity: number; cpu?: CpuCreditCostTick }>();
    const queueWork = new Map<string, QueueWork>();
    const lanes = this.lanes.map((lane) => {
      const gen = lane.model.flowTick(this.order, offered.get(lane.id) ?? new Map(), st, down, cut, lat, lane.id, this.workers);
      return { ...lane, gen, current: gen.next() };
    });
    for (const n of this.order) {
      const s = st.get(n.id)!, p = this.params.get(n.id)!;
      const A = lanes.reduce((sum, lane) => sum + (lane.current.value as FlowBarrier).arrival, 0);
      const failed = down(n.id);
      let cold = false;
      if (p.fn && !failed) {
        const want = Math.min(FN_MAX, Math.ceil(A / (p.capacity * s.capF || 1)));
        cold = want > s.instances;
        s.instances = want;
      }
      const units = s.instances * s.size;
      const charged = p.cpu && s.cpu ? resizeCpu(p.cpu, s.cpu, units) : 0;
      const rated = p.cpu && s.cpu ? burstCapacity(p.cpu, s.cpu) : units * p.capacity;
      const C = isSource(n.role) ? Infinity : failed ? 0 : rated * s.capF;
      const limit = Math.min(C, isSource(n.role) ? Infinity : n.sim?.rateLimit ?? Infinity);
      const admitted = failed ? 0 : Math.min(A, limit);
      const share = A ? admitted / A : failed ? 0 : 1;
      const util = C === Infinity ? 0 : C > 0 ? A / C : A > 0 ? 1 : 0;
      lat.set(n.id, isSource(n.role) ? 0 : (p.latency * s.latF) / (1 - Math.min(util, 0.95)) + (cold ? COLD_START_MS : 0));
      const cpu = p.cpu && s.cpu ? settleCpu(p.cpu, s.cpu, s.capF ? admitted / s.capF : 0, !failed && s.capF > 0, charged) : undefined;
      totals.set(n.id, { arrival: A, accepted: admitted, capacity: C, cpu });
      for (const lane of lanes) lane.current = lane.gen.next(share);
    }
    let queueFailures = 0;
    for (let i = this.order.length - 1; i >= 0; i--) {
      const n = this.order[i]!;
      if (!isQueue(n.role)) continue;
      const s = st.get(n.id)!, p = this.params.get(n.id)!, node = totals.get(n.id)!;
      const deliveries = lanes.flatMap((lane) => (lane.current.value as FlowBarrier).deliveries ?? []);
      const { work, remaining } = advanceMessages(s.messages!, deliveries, node.arrival, Math.min(node.capacity, n.sim?.rateLimit ?? Infinity), p.queueSize, n.role === 'stream');
      s.queue = remaining;
      node.accepted = work.enqueued;
      const share = node.arrival ? work.enqueued / node.arrival : down(n.id) ? 0 : 1;
      for (const lane of lanes) lane.current = lane.gen.next(share);
      queueFailures += work.failedAfterDelivery + work.expired;
      queueWork.set(n.id, work);
    }
    const results = lanes.map((lane) => {
      const result = lane.current.value as FlowTick;
      trace?.set(lane.id, result.trace);
      return result;
    });
    const edges: Record<string, number> = Object.create(null);
    for (const result of results) for (const [id, rate] of Object.entries(result.edges)) edges[id] = (edges[id] ?? 0) + rate;
    for (const id of Object.keys(edges)) edges[id] = r3(edges[id]!);
    const sources = results.flatMap((result) => result.sources);
    const flowStats = (list: SourceResult[]) => {
      const offered = list.reduce((sum, source) => sum + source.offered, 0);
      const served = list.reduce((sum, source) => sum + source.served, 0);
      const p95 = this.lanes[0]?.id ? weightedLatency(list) : Math.max(0, ...list.map((source) => source.p95));
      return { offered: r3(offered), served: r3(served), errorRate: r3(offered ? (offered - served) / offered : 0), p95: r3(p95) };
    };
    const flows = this.lanes[0]?.id ? this.lanes.map(({ id, name }, i) => ({ id, name, ...flowStats(results[i]!.sources) })) : undefined;
    const off = sources.reduce((sum, source) => sum + source.offered, 0);
    const errors = sources.reduce((sum, source) => sum + (source.offered - source.served), 0);
    const backgroundFailures = results.reduce((sum, result) => sum + result.backgroundFailures, 0);
    const nodes: Record<string, NodeTick> = Object.create(null);
    for (const n of this.nodes) {
      const s = st.get(n.id)!, { arrival: A, accepted, capacity: C, cpu } = totals.get(n.id)!;
      const p = this.params.get(n.id)!, failed = down(n.id);
      const instances = s.instances, size = s.size;
      const before = s.pending.reduce((sum, item) => sum + item.add, 0);
      const demand = A + results.reduce((sum, result) => sum + (result.scaleDemand.get(n.id) ?? 0), 0);
      if (autoscale && !failed && s.capF > 0) this.scale(t, n, s, Math.min(demand, n.sim?.rateLimit ?? Infinity));
      else { s.above = null; s.below = null; s.pendingBelow = null; }
      const warming = s.pending.reduce((sum, item) => sum + item.add, 0);
      nodes[n.id] = {
        arrival: r3(A), accepted: r3(accepted), util: r3(C === Infinity ? 0 : C > 0 ? A / C : A > 0 ? 1 : 0),
        instances: isSource(n.role) ? 0 : instances, latency: r3(lat.get(n.id) ?? 0), failed,
        ...(cpu ? { cpu } : {}),
        ...(p.autoscale && !p.fn ? { scaling: {
          mode: p.autoscale.mode, ready: failed || !s.capF ? 0 : instances, size, warming,
          readyAt: warming ? Math.min(...s.pending.map((p) => p.at)) : null,
          requested: Math.max(0, warming - before), cancelled: Math.max(0, before - warming),
        } } : {}),
        ...(isQueue(n.role) ? { queue: r3(s.queue), queueWork: roundQueueWork(queueWork.get(n.id)!) } : {}),
        ...(n.role === 'stream' ? { retained: r3(s.messages!.retained) } : {}),
      };
    }
    return { offered: off, errors, queueFailures, backgroundFailures, queueWork, sources,
      tick: { t, ...flowStats(sources), usersServed: withinErrorLimit(errors, off, maxErr), backgroundFailures: r3(backgroundFailures), nodes, edges, ...(flows ? { flows } : {}) } };
  }

  /** Pause at each admission and at each queue acknowledgement so neighbouring flows see the same result. */
  private *flowTick(order: DNode[], offered: Map<string, number>, st: Map<string, NodeState>, down: (id: string) => boolean,
    cut: Set<string>, lat: Map<string, number>, flowId: string, workers: Map<string, string>): Generator<FlowBarrier, FlowTick, number> {
    const arrival = new Map(this.nodes.map((n) => [n.id, 0]));
    const ratio = new Map<string, number>();
    const edgeRate: Record<string, number> = Object.create(null);
    const live = (e: DEdge) => !cut.has(e.id) && !down(e.to);
    const send = (e: DEdge, rate: number) => { arrival.set(e.to, arrival.get(e.to)! + rate); edgeRate[e.id] = (edgeRate[e.id] ?? 0) + rate; };
    const hitOf = new Map<string, { cache: DEdge; dbs: DEdge[]; h: number }>();
    let backgroundFailures = 0;
    const backgroundLoad = new Map<string, number>();
    const routed = new Map<string, DEdge[]>();
    const scaleDemand = new Map<string, number>();
    const waiting = new Map<string, DeferredSend[]>();
    const defer = (id: string, send: DeferredSend) => {
      const batch = waiting.get(id);
      if (batch) batch.push(send);
      else waiting.set(id, [send]);
    };
    const ready = (e: DEdge) => {
      const state = st.get(e.to)!, p = this.params.get(e.to)!;
      return isSource(this.node.get(e.to)!.role) || (state.capF > 0 && p.capacity > 0 && (state.instances > 0 || p.fn));
    };
    const dispatch = (edge: DEdge, rate: number) => {
      if (this.background.has(edge.id)) backgroundLoad.set(edge.id, rate);
      if (live(edge)) send(edge, rate);
    };

    // Explicit routes monitor hard failures of required dependencies. Overload and optional calls keep a target eligible.
    const available = new Map<string, boolean>();
    if (this.routes.size) for (let i = order.length - 1; i >= 0; i--) {
      const n = order[i]!, deps = this.out.get(n.id) ?? [];
      const pair = this.cachePairs.get(n.id);
      const usable = (e: DEdge) => live(e) && available.get(e.to) === true;
      const choices = this.routing(n, this.routes.has(n.id) ? usable : live);
      const required = deps.filter((e) => e !== pair?.cache && !this.background.has(e.id) && (e.sim?.share ?? 1) === 1);
      const fullyCached = (n.role === 'cdn' || this.inlineCaches.has(n.id)) && st.get(n.id)!.hitRate === 1;
      available.set(n.id, !down(n.id) && (isQueue(n.role) || fullyCached || (choices ? choices.length > 0 : required.every(usable))));
    }

    // (2) The offered load enters at the sources.
    for (const [src, rps] of offered) arrival.set(src, arrival.get(src)! + rps);

    for (const n of order) {
      const s = st.get(n.id)!, A = arrival.get(n.id)!;
      const failed = down(n.id);
      const share = yield { arrival: A };
      if (isQueue(n.role)) {
        // One physical backlog dispatches once, using its consumer path's policies.
        if (!failed && s.queue > 0 && s.consumers > 0 && workers.get(n.id) === flowId) {
          const edges = (this.out.get(n.id) ?? []).filter(live);
          const consumers = edges.map((edge) => ({ id: edge.id, capacity: this.deliveryCapacity(edge.to, st.get(edge.to)!) }));
          const dispatch = new Map(dispatchMessages(s.messages!, consumers, s.consumers));
          // A shared queue lets ready workers drain first. Pub/sub and stream readers own separate pending copies.
          const cold = n.role === 'queue' && consumers.some(({ capacity }) => capacity > 0)
            ? [] : edges.map((edge) => ({ id: edge.id, capacity: this.wakeCapacity(edge.to, st.get(edge.to)!) }));
          const demand = new Map(dispatchMessages(s.messages!, cold, s.consumers));
          for (const edge of edges) {
            const rate = dispatch.get(edge.id) ?? 0;
            if (rate > 0) send(edge, rate);
            const planned = demand.get(edge.id) ?? 0;
            if (planned > 0) scaleDemand.set(edge.to, (scaleDemand.get(edge.to) ?? 0) + planned);
          }
        }
        continue;
      }
      ratio.set(n.id, share);
      // A shared cache or a terminal prerequisite now sees every caller's demand for this tick.
      // Extra topological constraints keep these released calls ahead of their destinations.
      for (const pending of waiting.get(n.id) ?? []) {
        if (pending.kind === 'cache') {
          const link = pending.lookup.sim;
          const timedOut = (link?.latency ?? 0) + lat.get(n.id)! > (link?.timeoutMs ?? Infinity);
          const h = live(pending.lookup) && !timedOut ? (link?.share ?? 1) * s.hitRate * ratio.get(n.id)! : 0;
          hitOf.set(pending.caller, { cache: pending.lookup, dbs: pending.origins, h });
          for (const origin of pending.origins) dispatch(origin, pending.rate * (origin.sim?.share ?? 1) * (1 - h));
        } else {
          const e = pending.prerequisite;
          const expired = (e.sim?.latency ?? 0) + lat.get(n.id)! > (e.sim?.timeoutMs ?? Infinity);
          const ok = live(e) && !expired ? ratio.get(n.id)! : 0;
          dispatch(pending.edge, pending.rate * ok);
        }
      }
      // (4) Only what a block accepts calls onward.
      const acc = A * share;
      const deps = this.out.get(n.id) ?? [];
      const eligible = (e: DEdge) => live(e) && (!this.routes.has(n.id) || available.get(e.to) === true);
      const targets = this.routing(n, (e) => eligible(e) && ready(e));
      if (targets) {
        routed.set(n.id, targets);
        const w = weights(targets);
        if (acc) targets.forEach((e, i) => send(e, acc * w[i]!));
        if (acc && targets.length === 0) {
          // A wholly cold pool still sees wake-up demand. It accepts no requests until capacity is ready.
          const cold = this.routing(n, (e) => eligible(e) && !ready(e) && st.get(e.to)!.capF > 0 && !!this.params.get(e.to)!.autoscale) ?? [];
          const shares = weights(cold);
          cold.forEach((e, i) => scaleDemand.set(e.to, (scaleDemand.get(e.to) ?? 0) + acc * shares[i]!));
        }
        continue;
      }
      if (!acc || !deps.length) continue;
      const passOn = n.role === 'cdn' || this.inlineCaches.has(n.id) ? acc * (1 - s.hitRate) : acc;
      // (6) Cache-aside: a cache and a database called by the same block; the database gets the misses.
      // The pair is found whether or not the cache is up: a cache that is down hits nothing, so every request is a miss.
      const pair = this.cachePairs.get(n.id);
      if (pair) defer(pair.cache.to, { kind: 'cache', rate: passOn, caller: n.id, lookup: pair.cache, origins: pair.dbs });
      for (const e of deps) {
        if (pair?.dbs.includes(e)) continue;
        const rate = passOn * (e.sim?.share ?? 1);
        const prerequisite = this.prerequisites.get(e.id);
        if (prerequisite) defer(prerequisite.to, { kind: 'after', rate, edge: e, prerequisite });
        else dispatch(e, rate);
      }
    }

    // (9, 10) Served share and chain latency, callees first.
    const served = new Map<string, number>(), chain = new Map<string, number>();
    const timeouts = new Set<string>();
    const backgroundSuccess = new Map<string, number>();
    for (let index = order.length - 1; index >= 0; index--) {
      const n = order[index]!;
      const s = st.get(n.id)!, L = lat.get(n.id)!;
      const deps = this.out.get(n.id) ?? [];
      const cacheLookup = this.cachePairs.get(n.id)?.cache;
      const uncapped = (e: DEdge) => (e.sim?.latency ?? 0) + (e === cacheLookup ? lat.get(e.to)! : chain.get(e.to)!);
      for (const e of deps) if (live(e) && e.sim?.timeoutMs !== undefined && uncapped(e) > e.sim.timeoutMs) timeouts.add(e.id);
      const call = (e: DEdge) => (live(e) && !timeouts.has(e.id) ? ratio.get(e.to)! * served.get(e.to)! : 0);
      const part = (e: DEdge, ok: number) => { const sh = e.sim?.share ?? 1; return 1 - sh + sh * ok; };
      const time = (e: DEdge) => Math.min(uncapped(e), e.sim?.timeoutMs ?? Infinity);
      if (isQueue(n.role)) {
        const deliveries = workers.get(n.id) === flowId ? deps.flatMap((e) => {
          const attempt = edgeRate[e.id] ?? 0;
          if (attempt === 0) return [];
          const received = attempt * ratio.get(e.to)!;
          return [{ id: e.id, dispatched: attempt, delivered: received, failed: timeouts.has(e.id) ? received : received * (1 - served.get(e.to)!) }];
        }) : [];
        ratio.set(n.id, yield { arrival: arrival.get(n.id)!, deliveries });
        served.set(n.id, 1);
        chain.set(n.id, L);
        continue;
      }
      const healthy = routed.get(n.id);
      if (healthy) {
        const w = weights(healthy);
        const failure = healthy.reduce((sum, e, i) => sum + w[i]! * (1 - call(e)), 0);
        served.set(n.id, healthy.length ? Math.max(0, 1 - failure) : 0);
        chain.set(n.id, L + healthy.reduce((sum, e, i) => sum + w[i]! * time(e), 0));
        continue;
      }
      const ca = hitOf.get(n.id);
      let sv = deps.some((e) => (e.sim?.share ?? 1) > 0 && !this.background.has(e.id))
        || (n.role !== 'cdn' && !this.inlineCaches.has(n.id)) ? 1 : 0;
      let wait = 0;
      const parallel = n.sim?.callMode === 'parallel';
      const addTime = (duration: number) => { wait = parallel ? Math.max(wait, duration) : wait + duration; };
      for (const e of deps) {
        if (this.background.has(e.id)) {
          const success = call(e);
          backgroundSuccess.set(e.id, success);
          backgroundFailures += (backgroundLoad.get(e.id) ?? 0) * (1 - success);
          continue;
        }
        if (this.prerequisites.has(e.id)) continue;
        if (ca && ca.dbs.includes(e)) continue;
        if (ca && e === ca.cache) {
          // A cache that rejects is a miss, not an error: hit + miss × the databases.
          const dbs = ca.dbs.reduce((x, db) => x * part(db, call(db)), 1);
          sv *= 1 - (1 - ca.h) * (1 - dbs);
          addTime((e.sim?.share ?? 1) * time(e) + (1 - ca.h) * ca.dbs.reduce((x, db) => x + (db.sim?.share ?? 1) * time(db), 0));
          continue;
        }
        // Only `share` of the requests make this call: the others do not depend on it (and do not wait for it).
        const ok = call(e);
        const follow = this.gated.get(e.id) ?? [];
        const dependent = follow.reduce((value, edge) => value * (this.background.has(edge.id) ? 1 : part(edge, call(edge))), 1);
        sv *= part(e, ok * dependent);
        let duration = (e.sim?.share ?? 1) * time(e);
        for (const edge of follow) if (!this.background.has(edge.id)) duration += ok * (edge.sim?.share ?? 1) * time(edge);
        addTime(duration);
      }
      if (n.role === 'cdn' || this.inlineCaches.has(n.id)) { sv = 1 - (1 - s.hitRate) * (1 - sv); wait *= 1 - s.hitRate; }
      if (isSource(n.role) && !deps.length) sv = 0;
      served.set(n.id, Math.max(0, Math.min(1, sv)));
      chain.set(n.id, L + wait);
    }

    return {
      edges: edgeRate, scaleDemand, backgroundFailures,
      sources: [...offered].map(([source, offered]) => {
        const successful = down(source) ? 0 : offered * served.get(source)!;
        return { flow: flowId, source, offered, served: successful, p95: successful ? 2 * chain.get(source)! : 0 };
      }),
      trace: { acceptance: ratio, cacheHit: new Map([...hitOf].map(([caller, info]) => [caller, info.h])), routes: routed, timeouts, backgroundSuccess },
    };
  }

  /** (11) Autoscaling after this tick's load: up after 30 s over the threshold (live after the warm-up), down after 60 s under half. */
  private scale(t: number, n: DNode, s: NodeState, A: number) {
    const p = this.params.get(n.id)!, as = p.autoscale;
    if (!as || p.fn || p.capacity === 0) return;
    const vertical = as.mode === 'vertical';
    const units = vertical ? s.size : s.instances;
    const unitCapacity = p.capacity * s.capF * (vertical ? s.instances : 1);
    const C = units * unitCapacity, util = C > 0 ? A / C : A > 0 ? Infinity : 0;
    const need = Math.ceil(A / (unitCapacity * as.threshold || 1));
    const desired = Math.max(as.min, Math.min(as.max, need));
    const coming = s.pending.reduce((sum, batch) => sum + batch.add, 0);
    const trimPending = () => {
      let keep = Math.max(0, desired - units);
      s.pending = s.pending.flatMap((batch) => {
        const add = Math.min(batch.add, keep);
        keep -= add;
        return add ? [{ ...batch, add }] : [];
      });
      s.pendingBelow = null;
    };
    if (coming > 0 && desired < units + coming) {
      s.pendingBelow ??= t;
      if (t - s.pendingBelow + 1 >= SCALE_DOWN_S) trimPending();
    } else s.pendingBelow = null;
    if (util > as.threshold) {
      s.below = null;
      s.above ??= t;
      if (t - s.above + 1 >= SCALE_UP_S) {
        const add = Math.min(as.max, need) - units - coming;
        if (add > 0) s.pending.push({ at: t + Math.max(1, Math.ceil(as.warmup)), add });
        s.above = null;
      }
    } else if (util < as.threshold / 2) {
      s.above = null;
      s.below ??= t;
      if (t - s.below + 1 >= SCALE_DOWN_S) {
        if (vertical) s.size = Math.min(s.size, desired);
        else s.instances = Math.min(s.instances, desired);
        trimPending();
        s.below = null;
      }
    } else { s.above = null; s.below = null; }
  }
}

class CycleError extends Error {}

export interface SimPreflight { errors: string[]; warnings: string[] }

/** Drawings are permissive. Explain assumptions on the graph that will actually run. */
export function inspectSimulation(d: Diagram, scenario: Scenario): SimPreflight {
  const errors: string[] = [], warnings: string[] = [];
  let model: Model;
  try { model = new Model(d, scenario.flow, scenario.workloads); }
  catch (error) {
    if (!(error instanceof CycleError)) throw error;
    return { errors: [error.message], warnings };
  }
  if (scenario.workloads) {
    for (const w of scenario.workloads) {
      const report = inspectSimulation(d, { ...scenario, load: w.load, flow: w.flow, workloads: undefined, events: [] });
      errors.push(...report.errors.map((message) => `${w.flow.name}: ${message}`));
      warnings.push(...report.warnings.map((message) => `${w.flow.name}: ${message}`));
    }
    return { errors, warnings: [...new Set(warnings)] };
  }
  const activeEdges = [...model.out.values()].flat();
  const sources = scenario.load.map((l) => l.from);
  const reached = reachable(activeEdges, sources);
  const zones = new Map(d.zones.map((z) => [z.id, z]));
  const name = (id: string) => model.node.get(id)?.label ?? id;
  for (const id of new Set(sources)) {
    if (!model.out.get(id)?.length) warnings.push(`${name(id)} has no request path. Its traffic will fail.`);
  }
  for (const edge of activeEdges) {
    if (!reached.has(edge.from)) continue;
    const target = model.node.get(edge.to)!;
    if (isSource(model.node.get(edge.from)!.role) && model.around.get(target.id)!.some((id) => zones.get(id)?.access === 'private')) {
      warnings.push(`${name(edge.from)} reaches ${target.label} directly inside a private zone. Access is assumed.`);
    }
    if (edge.kind === 'async' && !isQueue(target.role) && !isQueue(model.node.get(edge.from)!.role) && !model.background.has(edge.id)) {
      warnings.push(`${name(edge.from)} → ${target.label} counts as a required call. Use Background in a named flow to make it independent of the request.`);
    }
    if (model.out.get(target.id)?.some((e) => isDatabase(model.node.get(e.to)!.role)) && target.role === 'cache' && !model.inlineCaches.has(target.id)) {
      warnings.push(`${target.label} forwards calls to its database. Set it to an inline cache to forward only misses.`);
    }
  }
  for (const n of d.nodes) {
    if (!reached.has(n.id)) continue;
    if (calibratedCapacity(n) === 0) warnings.push(`${n.label} cannot fit one request in its calibrated memory. Adjust the resource or workload settings.`);
    const outgoing = model.out.get(n.id) ?? [];
    if (n.role === 'cdn' && !outgoing.some((e) => (e.sim?.share ?? 1) > 0 && !model.background.has(e.id))) warnings.push(`${n.label} has no origin in this run. Cache misses will fail.`);
    if (isQueue(n.role) && !outgoing.length) warnings.push(`${n.label} has no consumer. Accepted messages will remain there.`);
    if (!scenario.flow && model.cachePairs.has(n.id)) warnings.push(`${n.label} uses inferred cache-aside. Use a named flow to choose which database calls the cache covers.`);
    if (n.role === 'api-gateway' && outgoing.length > 1 && !model.routes.has(n.id)) warnings.push(`${n.label} calls every included dependency. Choose a named flow or routing policy for alternatives.`);
    if (!model.routes.has(n.id) && outgoing.filter((e) => isDatabase(model.node.get(e.to)!.role)).length > 1) warnings.push(`${n.label} calls multiple databases. Set Primary and standby if those calls are alternatives.`);
    if (model.routing(n, () => true)?.length === 0 && outgoing.length > 0) warnings.push(`${n.label} has no enabled route. Check its target weights.`);
  }
  if (scenario.flow) {
    const activeIds = new Set(activeEdges.map((edge) => edge.id));
    for (const event of scenario.events) {
      if (event.node && !reached.has(event.node)) warnings.push(`${name(event.node)} is outside this flow. Its scheduled events will have no effect on traffic.`);
      if (event.edge && !activeIds.has(event.edge)) warnings.push(`Connection "${event.edge}" is outside this flow. Its scheduled events will have no effect on traffic.`);
    }
  }
  if (d.edges.some((e) => e.kind === 'data')) warnings.push('Data connections are documentation only.');
  return { errors, warnings: [...new Set(warnings)] };
}

/** Weights for a load balancer's healthy targets: their shares, normalised, or even. */
function weights(es: DEdge[]): number[] {
  if (!es.length) return [];
  if (es.length === 1) return [1];
  const shares = es.map((e) => e.sim?.share ?? 1);
  const sum = shares.reduce((a, b) => a + b);
  return shares.map((x) => x / sum);
}

/** The value of a load series at time t: the last point at or before t (a step), 0 before the first. */
function loadAt(points: [number, number][], t: number): number {
  let v = 0;
  for (const [at, rps] of points) {
    if (at > t) break;
    v = rps;
  }
  return v;
}

function applyEvent(m: Model, e: SimEvent, st: Map<string, NodeState>, failedZones: Set<string>, cut: Set<string>) {
  const targets = e.node !== undefined ? [e.node] : e.role !== undefined ? m.nodes.filter((n) => n.role === e.role).map((n) => n.id) : [];
  const each = (f: (s: NodeState, idn: string) => void) => targets.forEach((idn) => { const s = st.get(idn); if (s) f(s, idn); });
  switch (e.type) {
    case 'fail': each((s) => { s.failed = true; }); if (e.zone !== undefined) failedZones.add(e.zone); break;
    case 'recover':
      each((s, idn) => { s.failed = false; s.latF = 1; s.capF = 1; s.hitRate = m.params.get(idn)!.hitRate; s.consumers = 1; });
      if (e.zone !== undefined) failedZones.delete(e.zone);
      if (e.edge !== undefined) cut.delete(e.edge);
      break;
    case 'slow': each((s) => { s.latF = e.latency ?? 1; s.capF = e.capacity ?? 1; }); break;
    case 'hit-rate': each((s) => { s.hitRate = e.value!; }); break;
    case 'backlog': each((s) => { s.consumers = e.consumers!; }); break;
    case 'cut': cut.add(e.edge!); break;
  }
}

export type TraceKind = 'start' | 'call' | 'balance' | 'down' | 'cut' | 'rejected' | 'hit' | 'miss' | 'skip' | 'queued' | 'dead-end' | 'complete' | 'background' | 'prerequisite' | 'timeout';
/** IDs and model facts only: the UI supplies labels and the active pack's product names. */
export interface TraceStep { kind: TraceKind; node: string; edge?: string; from?: string; skipped?: string[]; served?: boolean; prerequisite?: string }
export interface RequestTrace { engine: string; t: number; request: number; seed: number; source: string; steps: TraceStep[]; served: boolean; flow?: string }

interface ReplayFrame extends TickResult {
  offeredBySource: FlowLoads;
  st: Map<string, NodeState>;
  cut: Set<string>;
}

/** Runs and traces share event ordering, warm-up and offered load. */
function* replay(m: Model, sc: Scenario, end: number, trace?: Map<string, TraceProbabilities>): Generator<ReplayFrame> {
  const st = m.freshState(), failedZones = new Set<string>(), cut = new Set<string>();
  const events = [...sc.events].sort((a, b) => a.at - b.at);
  const load = (sc.workloads ?? [{ id: '', load: sc.load }]).map(({ id, load }) => ({
    id, sources: load.map((l) => ({ ...l, rps: [...l.rps].sort((a, b) => a[0] - b[0]) })),
  }));
  const policy = sc.retry;
  type Batches = Map<string, Map<string, number[]>>;
  const due = new Map<number, Batches>();
  const addBatch = (batches: Batches, flow: string, source: string, attempt: number, amount: number) => {
    let sources = batches.get(flow);
    if (!sources) { sources = new Map(); batches.set(flow, sources); }
    let quantities = sources.get(source);
    if (!quantities) { quantities = Array<number>((policy?.attempts ?? 0) + 1).fill(0); sources.set(source, quantities); }
    quantities[attempt] = quantities[attempt]! + amount;
  };
  let pending = 0;
  const maxErr = sc.expect.errorRate ?? ERROR_RATE;
  let next = 0;
  for (let t = 0; t <= end; t++) {
    while (next < events.length && events[next]!.at <= t) applyEvent(m, events[next++]!, st, failedZones, cut);
    for (const [id, ns] of st) {
      if (!ns.pending.length) continue;
      ns.pending = ns.pending.filter((q) => {
        if (q.at > t) return true;
        if (m.params.get(id)!.autoscale?.mode === 'vertical') ns.size += q.add;
        else ns.instances += q.add;
        return false;
      });
    }
    const offered: FlowLoads = new Map();
    const batches: Batches = due.get(t) ?? new Map();
    due.delete(t);
    const retries: RetryResult = { original: 0, attempts: 0, recovered: 0, exhausted: 0, pending };
    for (const { id, sources } of load) {
      const rates = new Map<string, number>();
      offered.set(id, rates);
      for (const l of sources) {
        const rate = loadAt(l.rps, t);
        retries.original += rate;
        rates.set(l.from, (rates.get(l.from) ?? 0) + rate);
        if (policy) addBatch(batches, id, l.from, 0, rate);
      }
      if (policy) for (const [source, quantities] of batches.get(id) ?? []) {
        const retrying = quantities.slice(1).reduce((sum, rate) => sum + rate, 0);
        retries.attempts += retrying;
        rates.set(source, (rates.get(source) ?? 0) + retrying);
      }
    }
    const result = m.tick(t, offered, st, failedZones, cut, true, maxErr, t === end ? trace : undefined);
    if (policy) {
      pending -= retries.attempts;
      for (const { flow, source, offered, served } of result.sources) {
        const success = offered ? served / offered : 0;
        for (const [attempt, volume] of (batches.get(flow)?.get(source) ?? []).entries()) {
          if (attempt) retries.recovered += volume * success;
          const failed = volume * (1 - success);
          if (!failed) continue;
          if (attempt >= policy.attempts) { retries.exhausted += failed; continue; }
          const when = t + policy.backoffSeconds * 2 ** attempt;
          let next = due.get(when);
          if (!next) { next = new Map(); due.set(when, next); }
          addBatch(next, flow, source, attempt + 1, failed);
          pending += failed;
        }
      }
      result.tick.retries = { ...retries, pending: Math.max(0, pending) };
    }
    yield { ...result, offeredBySource: offered, st, cut };
  }
}

/** Trace one request against exactly the paused tick, including autoscaling, queues and recovery.
 * Replaying the same seed/time/request is identical in Node and the browser; the rate model remains deterministic.
 * The first unweighted balancer rotates healthy targets. Later or weighted choices are sampled independently.
 */
export function traceRequest(dgm: Diagram, scenarioData: unknown, time: number, request = 0, flowId?: string):
  { ok: true; trace: RequestTrace } | { ok: false; errors: string[] } {
  const parsed = parseScenario(scenarioData, dgm);
  if (!parsed.ok) return parsed;
  const sc = parsed.scenario;
  if (!Number.isInteger(time) || time < 0 || time >= sc.duration || !Number.isSafeInteger(request) || request < 0) {
    return { ok: false, errors: ['Choose a second inside the scenario and a non-negative request number.'] };
  }
  let m: Model;
  try { m = new Model(dgm, sc.flow, sc.workloads); } catch (e) { if (e instanceof CycleError) return { ok: false, errors: [e.message] }; throw e; }
  const laneTraces = new Map<string, TraceProbabilities>();
  let frame: ReplayFrame | undefined;
  for (const current of replay(m, sc, time, laneTraces)) frame = current;
  const { tick: snapshot, offeredBySource, st, cut } = frame!;
  // Mulberry32, mixed with tick and request; no clock or global random state.
  let seed = (sc.seed ^ Math.imul(time + 1, 0x9E3779B1) ^ Math.imul(request + 1, 0x85EBCA6B)) >>> 0;
  const random = () => {
    let x = seed += 0x6D2B79F5;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const loads = m.lanes.filter((lane) => flowId === undefined || flowId === lane.id)
    .flatMap((lane) => m.nodes.map((n) => ({ lane, id: n.id, rate: offeredBySource.get(lane.id)?.get(n.id) ?? 0 })))
    .filter((l) => l.rate > 0);
  if (!loads.length) return { ok: false, errors: ['There is no offered traffic at this second. Move the timeline to a time with load.'] };
  let pick = random() * loads.reduce((sum, l) => sum + l.rate, 0);
  const { lane, id: source } = loads.find((l) => { pick -= l.rate; return pick < 0; })!;
  m = lane.model;
  const probabilities = laneTraces.get(lane.id)!;
  const steps: TraceStep[] = [{ kind: 'start', node: source }];
  const traceTooLong = new Error('trace too long');
  let rotated = false;
  const call = (e: DEdge): boolean => {
    if (steps.length >= 2000) throw traceTooLong;
    steps.push({ kind: cut.has(e.id) ? 'cut' : 'call', node: e.to, from: e.from, edge: e.id });
    if (probabilities.timeouts.has(e.id)) {
      steps.push({ kind: 'timeout', node: e.to, from: e.from, edge: e.id });
      return false;
    }
    return !cut.has(e.id) && visit(e.to);
  };
  const visit = (idn: string): boolean => {
    const n = m.node.get(idn)!, deps = m.out.get(idn) ?? [];
    if (snapshot.nodes[idn]!.failed) { steps.push({ kind: 'down', node: idn }); return false; }
    if (random() >= probabilities.acceptance!.get(idn)!) { steps.push({ kind: 'rejected', node: idn }); return false; }
    if (isQueue(n.role)) { steps.push({ kind: 'queued', node: idn }); return true; }
    if (n.role === 'cdn' || m.inlineCaches.has(n.id)) {
      const hit = random() < st.get(idn)!.hitRate;
      steps.push({ kind: hit ? 'hit' : 'miss', node: idn });
      if (hit) return true;
      if (!deps.some((e) => (e.sim?.share ?? 1) > 0 && !m.background.has(e.id))) {
        steps.push({ kind: 'dead-end', node: idn });
        return false;
      }
    }
    const healthy = probabilities.routes!.get(n.id);
    if (healthy) {
      const skipped = deps.filter((e) => !healthy.includes(e)).map((e) => e.to);
      if (!healthy.length) { steps.push({ kind: 'dead-end', node: idn, skipped }); return false; }
      const weighted = healthy.some((e) => e.sim?.share !== undefined);
      let chosen: DEdge;
      if (!weighted && !rotated) {
        chosen = healthy[request % healthy.length]!;
        rotated = true;
      } else {
        const distribution = weights(healthy);
        let weight = random();
        chosen = healthy.find((_, i) => { weight -= distribution[i]!; return weight < 0; }) ?? healthy[healthy.length - 1]!;
      }
      steps.push({ kind: 'balance', node: idn, edge: chosen.id, from: idn, skipped });
      return call(chosen);
    }
    if (isSource(n.role) && !deps.length) { steps.push({ kind: 'dead-end', node: idn }); return false; }
    const pair = m.cachePairs.get(idn), cache = pair?.cache, dbs = pair?.dbs ?? [];
    let hit = false;
    if (cache && dbs.length) {
      const share = cache.sim?.share ?? 1;
      if (random() >= share) {
        steps.push({ kind: 'skip', node: cache.to, from: idn, edge: cache.id });
      } else {
        steps.push({ kind: cut.has(cache.id) ? 'cut' : 'call', node: cache.to, from: idn, edge: cache.id });
        if (probabilities.timeouts.has(cache.id)) steps.push({ kind: 'timeout', node: cache.to, from: idn, edge: cache.id });
        hit = random() < (probabilities.cacheHit!.get(idn) ?? 0) / share;
        steps.push({ kind: hit ? 'hit' : 'miss', node: cache.to });
      }
    }
    const attempt = (e: DEdge): boolean => {
      if (random() >= (e.sim?.share ?? 1)) {
        steps.push({ kind: 'skip', node: e.to, edge: e.id, from: idn });
        return true;
      }
      if (m.background.has(e.id)) {
        const success = probabilities.backgroundSuccess.get(e.id) ?? 0;
        const served = success === 1 || (success > 0 && random() < success);
        steps.push({ kind: 'background', node: e.to, from: e.from, edge: e.id, served });
        return true;
      }
      return call(e);
    };
    let served = true;
    for (const e of deps) {
      if (m.prerequisites.has(e.id) || (cache && dbs.length && (e === cache || (hit && dbs.includes(e))))) continue;
      // Independent branches still run. Dependent calls run only after the required prerequisite succeeds.
      const ok = attempt(e);
      if (!ok) served = false;
      for (const dependent of m.gated.get(e.id) ?? []) {
        if (ok) {
          if (!attempt(dependent)) served = false;
        } else {
          steps.push({ kind: 'prerequisite', node: dependent.to, edge: dependent.id, from: idn, prerequisite: e.to });
        }
      }
    }
    return served;
  };
  let served: boolean;
  try { served = visit(source); }
  catch (error) {
    if (error !== traceTooLong) throw error;
    return { ok: false, errors: ['This request fans out into too many calls to narrate. Reduce the fan-out to step through it.'] };
  }
  steps.push({ kind: 'complete', node: source, served });
  return { ok: true, trace: { engine: SIM_ENGINE, t: time, request, seed: sc.seed, source, steps, served, ...(lane.id ? { flow: lane.name } : {}) } };
}

/** Run a scenario on a diagram. Untrusted input in, a result or the reasons it cannot run out. */
export function simulate(dgm: Diagram, scenarioData: unknown): { ok: true; result: SimResult } | { ok: false; errors: string[] } {
  const sc = parseScenario(scenarioData, dgm);
  if (!sc.ok) return sc;
  let m: Model;
  try { m = new Model(dgm, sc.scenario.flow, sc.scenario.workloads); } catch (e) { if (e instanceof CycleError) return { ok: false, errors: [e.message] }; throw e; }
  const s = sc.scenario;
  const ticks: Tick[] = [];
  const totals: RunTotals = { offered: 0, errors: 0, queueFailures: 0, backgroundFailures: 0, queueWork: new Map(), baseline: null, longestOutage: null };
  let outageStart: number | null = null;
  for (const frame of replay(m, s, s.duration - 1)) {
    ticks.push(frame.tick);
    totals.offered += frame.offered;
    totals.errors += frame.errors;
    totals.queueFailures += frame.queueFailures;
    totals.backgroundFailures += frame.backgroundFailures;
    if (frame.offered > 0 && frame.errors >= frame.offered) {
      outageStart ??= frame.tick.t;
      const duration = frame.tick.t - outageStart + 1;
      if (duration > (totals.longestOutage?.duration ?? 0)) totals.longestOutage = { start: outageStart, duration };
    } else outageStart = null;
    for (const [node, work] of frame.queueWork) {
      const total = totals.queueWork.get(node) ?? emptyQueueWork();
      total.enqueued += work.enqueued;
      total.rejected += work.rejected;
      total.dispatched += work.dispatched;
      total.delivered += work.delivered;
      total.failedAfterDelivery += work.failedAfterDelivery;
      total.completed += work.completed;
      total.retried += work.retried;
      total.expired += work.expired;
      total.enqueuedCopies += work.enqueuedCopies;
      totals.queueWork.set(node, total);
    }
    if (!totals.baseline && frame.offered > 0) totals.baseline = { t: frame.tick.t, load: frame.offeredBySource };
  }
  return { ok: true, result: { engine: SIM_ENGINE, ticks, summary: summarise(m, s, ticks, totals) } };
}

interface RunTotals {
  offered: number;
  errors: number;
  queueFailures: number;
  backgroundFailures: number;
  queueWork: Map<string, QueueWork>;
  baseline: { t: number; load: FlowLoads } | null;
  longestOutage: SimSummary['longestOutage'];
}

function summarise(m: Model, s: Scenario, ticks: Tick[], totals: RunTotals): SimSummary {
  const maxErr = s.expect.errorRate ?? ERROR_RATE, maxP95 = s.expect.p95 ?? P95_MS;
  const { offered, errors, queueFailures, baseline, longestOutage } = totals;
  const errorRate = r3(offered > 0 ? errors / offered : 0);
  const usersServed = withinErrorLimit(errors, offered, maxErr);
  const p95s = ticks.filter((t) => t.served > 0).map((t) => t.p95).sort((a, b) => a - b);
  const p95 = s.workloads ? weightedLatency(ticks.flatMap((tick) => tick.flows ?? []))
    : p95s.length ? p95s[Math.min(p95s.length - 1, Math.ceil(p95s.length * 0.95) - 1)]! : 0;
  // Compare queue depth across the last 30 seconds, or the observed active window if shorter.
  let maxQueue: SimSummary['maxQueue'] = null;
  const growing: string[] = [], stalled: string[] = [];
  const queues: SimSummary['queues'] = [];
  const last = ticks[ticks.length - 1]!;
  const before = ticks[Math.max(baseline?.t ?? 0, ticks.length - 31)]!;
  for (const n of m.nodes) {
    if (!isQueue(n.role)) continue;
    const remaining = last.nodes[n.id]!.queue!;
    let deliveredInWindow = false;
    for (const t of ticks) {
      const cur = t.nodes[n.id]!, counts = cur.queueWork!;
      if (cur.queue! > (maxQueue?.length ?? 0)) maxQueue = { node: n.id, length: cur.queue! };
      if (t.t > before.t && counts.delivered > 0) deliveredInWindow = true;
    }
    queues.push({ node: n.id, remaining, ...roundQueueWork(totals.queueWork.get(n.id)!) });
    if (remaining > before.nodes[n.id]!.queue!) growing.push(n.id);
    else if (remaining > 0 && last !== before && !deliveredInWindow) stalled.push(n.id);
  }
  let bottleneck: SimSummary['bottleneck'] = null;
  for (const n of m.nodes) {
    if (isSource(n.role)) continue;
    const peak = Math.max(...ticks.map((t) => (t.nodes[n.id]!.failed ? 0 : t.nodes[n.id]!.util)));
    if (peak >= 1 && peak > (bottleneck?.peakUtil ?? 0)) bottleneck = { node: n.id, peakUtil: r3(peak) };
  }
  const spofs = baseline ? singlePointsOfFailure(m, baseline.load, maxErr) : [];
  const insufficientQueueTime = last === before && queues.some((q) => q.remaining > 0);
  const outageOverLimit = s.expect.maxOutage !== undefined && (longestOutage?.duration ?? 0) > s.expect.maxOutage;
  const verdict: Verdict = offered === 0 ? 'inconclusive'
    : !usersServed || p95 >= maxP95 || growing.length || stalled.length || queueFailures > 0 || outageOverLimit ? 'breaks'
    : insufficientQueueTime ? 'inconclusive' : 'handles';
  const label = (idn: string) => `"${m.node.get(idn)?.label ?? m.d.zones.find((z) => z.id === idn)?.label ?? idn}"`;
  const hints: string[] = [];
  if (bottleneck) {
    const load = bottleneck.peakUtil > 1 ? 'is overloaded at' : 'reaches';
    hints.push(`${label(bottleneck.node)} ${load} ${Math.round(bottleneck.peakUtil * 100)}% of capacity. Check its settings and incoming load.`);
  }
  for (const f of spofs.slice(0, 3)) hints.push(`If ${label(f.id)} fails, request errors exceed the limit at the first active load.`);
  for (const q of growing) hints.push(`The queue ${label(q)} keeps growing. Check its incoming load and consumer capacity.`);
  if (s.events.some((e) => e.type === 'cut') && offered > 0 && !usersServed) hints.push('Check whether a cut connection needs a second path.');
  const cost = summarizeResourceCost(m.nodes, ticks);
  const flows = s.workloads && m.lanes.map(({ id, name }, i) => {
    const samples = ticks.map((tick) => tick.flows![i]!);
    const offered = samples.reduce((sum, flow) => sum + flow.offered, 0), served = samples.reduce((sum, flow) => sum + flow.served, 0);
    return { id, name, offered: r3(offered), served: r3(served), errorRate: r3(offered ? Math.max(0, offered - served) / offered : 0), p95: weightedLatency(samples) };
  });
  const retries = s.retry && {
    original: r3(ticks.reduce((sum, tick) => sum + tick.retries!.original, 0)),
    attempts: r3(ticks.reduce((sum, tick) => sum + tick.retries!.attempts, 0)),
    recovered: r3(ticks.reduce((sum, tick) => sum + tick.retries!.recovered, 0)),
    exhausted: r3(ticks.reduce((sum, tick) => sum + tick.retries!.exhausted, 0)),
    pending: r3(last.retries!.pending),
  };
  return { offered: r3(offered), served: r3(offered - errors), errorRate, p95, maxQueue, growingQueues: growing, stalledQueues: stalled, queues, queueFailures: r3(queueFailures), backgroundFailures: r3(totals.backgroundFailures), usersServed, verdict, bottleneck, spofs, spofAt: baseline?.t ?? null, longestOutage, hints, ...(cost ? { cost } : {}), ...(flows ? { flows } : {}), ...(retries ? { retries } : {}) };
}

/** Blocks and zones whose failure breaks the first active load against the unmodified diagram. */
function singlePointsOfFailure(m: Model, offered: FlowLoads, maxErr: number): SimSummary['spofs'] {
  const once = (failNode: string | null, failZone: string | null) => {
    const st = m.freshState();
    if (failNode) st.get(failNode)!.failed = true;
    return m.tick(0, offered, st, new Set(failZone ? [failZone] : []), new Set(), false, maxErr).tick.usersServed;
  };
  if (!once(null, null)) return [];
  const out: SimSummary['spofs'] = [];
  for (const n of m.nodes) if (!isSource(n.role) && !once(n.id, null)) out.push({ kind: 'node', id: n.id });
  for (const z of [...m.d.zones].sort(byId)) if (!once(null, z.id)) out.push({ kind: 'zone', id: z.id });
  return out;
}
