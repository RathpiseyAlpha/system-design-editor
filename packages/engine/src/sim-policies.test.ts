import { describe, expect, it } from 'vitest';
import { emptyDiagram, type Diagram, type DNode } from './format.ts';
import { inspectSimulation, parseScenario, simulate, traceRequest, type Scenario } from './sim.ts';

const n = (id: string, role: string, sim?: DNode['sim']): DNode => ({ id, label: id, role, x: 0, y: 0, sim });
const edge = (id: string, from: string, to: string) => ({ id, from, to, kind: 'request' as const });
const diagram = (nodes: Diagram['nodes'], edges: Diagram['edges']): Diagram => ({ ...emptyDiagram(), nodes, edges });
const workload = (id: string, edges: string[], rate: number) => ({
  id, flow: { name: id, edges, routes: [], caches: [], background: [] },
  load: [{ from: 'u', rps: [[0, rate] as [number, number]] }],
});
const scenario = (rate: number, overrides: Partial<Scenario> = {}): Scenario => ({
  format: 'archboard-scenario', version: 1, seed: 1, title: 'Policy test', duration: 10,
  load: [{ from: 'u', rps: [[0, rate]] }], events: [], expect: {}, ...overrides,
});
function run(d: Diagram, s: Scenario) {
  const result = simulate(d, s);
  if (!result.ok) throw new Error(result.errors.join(', '));
  return result.result;
}

describe('concurrent workloads and request policies', () => {
  it('preserves path isolation and allocates the same bottleneck proportionally across both flows', () => {
    const d = diagram([
      n('u', 'client'), n('api', 'api-gateway'), n('checkout', 'service'), n('search', 'service'),
      n('db', 'relational-db', { capacity: 120 }),
    ], [edge('in', 'u', 'api'), edge('c', 'api', 'checkout'), edge('s', 'api', 'search'), edge('cdb', 'checkout', 'db'), edge('sdb', 'search', 'db')]);
    const s = scenario(0, { duration: 2, load: [], workloads: [workload('Checkout', ['in', 'c', 'cdb'], 80), workload('Search', ['in', 's', 'sdb'], 120)] });
    const r = run(d, s), t = r.ticks[0]!;
    expect(t.nodes.db).toMatchObject({ arrival: 200, accepted: 120 });
    expect(t.edges).toMatchObject({ in: 200, c: 80, s: 120, cdb: 80, sdb: 120 });
    expect(t.flows).toMatchObject([{ name: 'Checkout', offered: 80, served: 48 }, { name: 'Search', offered: 120, served: 72 }]);
    expect(r.summary.flows).toMatchObject([{ offered: 160, served: 96 }, { offered: 240, served: 144 }]);
    const trace = traceRequest(d, s, 0, 0, 'Search');
    expect(trace.ok && trace.trace.flow).toBe('Search');
    expect(trace.ok && trace.trace.steps.some((step) => step.node === 'checkout')).toBe(false);
  });

  it('keeps one backlog and dispatches a shared worker only once', () => {
    const d = diagram([n('u', 'client'), n('q', 'queue', { capacity: 100 }), n('w', 'job', { instances: 1, capacity: 60 })],
      [edge('in', 'u', 'q'), edge('job', 'q', 'w')]);
    const s = scenario(0, { load: [], workloads: [workload('A', ['in', 'job'], 80), workload('B', ['in', 'job'], 80)] });
    const r = run(d, s);
    expect(r.ticks[0]?.flows).toMatchObject([{ served: 50 }, { served: 50 }]);
    expect(r.ticks[0]?.nodes.q?.queue).toBe(100);
    expect(r.ticks[1]?.nodes.q?.queueWork).toMatchObject({ delivered: 60, enqueued: 100 });
    expect(r.ticks[1]?.edges.job).toBe(60);
  });

  it('lets a queue wake workers from zero while retaining work through warm-up', () => {
    const d = diagram([
      n('u', 'client'), n('q', 'queue'),
      n('w', 'job', { instances: 0, capacity: 100, autoscale: { min: 0, max: 3, threshold: 0.7, warmup: 5 } }),
    ], [edge('in', 'u', 'q'), edge('job', 'q', 'w')]);
    const r = run(d, scenario(40, { duration: 45 }));
    expect(r.ticks[29]?.nodes.w?.instances).toBe(0);
    expect(r.ticks[30]?.nodes.w?.scaling?.warming).toBe(3);
    expect(r.ticks[34]?.nodes.q?.queueWork?.delivered).toBe(0);
    expect(r.ticks[34]?.nodes.q?.queue).toBe(1400);
    expect(r.ticks[35]?.nodes.q?.queueWork).toMatchObject({ delivered: 300, enqueued: 40, completed: 300 });
    expect(r.ticks[35]?.nodes.q?.queue).toBe(1140);
  });

  it('uses the ready burst budget when dispatching queue consumers', () => {
    const d = diagram([
      n('u', 'client'), n('q', 'queue'), n('w', 'job', { instances: 1, resource: {
        useForCapacity: true, vcpus: 2, ramGiB: 2, cpuBaseline: 20, cpuTarget: 70, cpuMs: 4,
        residentMiB: 256, requestMiB: 1, holdMs: 50,
        burst: { mode: 'unlimited', initialCredits: 0, surplusUsdPerVcpuHour: 0.05 },
      } }),
    ], [edge('in', 'u', 'q'), edge('job', 'q', 'w')]);
    const r = run(d, scenario(250));
    expect(r.ticks[1]?.nodes.q?.queueWork).toMatchObject({ dispatched: 250, delivered: 250, completed: 250 });
    expect(r.ticks[1]?.nodes.w?.accepted).toBe(250);
  });

  it('reports rejected background work in Step and leaves the foreground result successful', () => {
    const d = diagram([
      n('u', 'client'), n('app', 'service'), n('audit', 'service', { rateLimit: 0 }),
    ], [edge('in', 'u', 'app'), { ...edge('log', 'app', 'audit'), kind: 'async' }]);
    const s = scenario(40, { flow: { name: 'API call', edges: ['in', 'log'], background: ['log'], caches: [], routes: [] } });
    const r = run(d, s);
    expect(r.ticks[0]).toMatchObject({ served: 40, backgroundFailures: 40 });
    const trace = traceRequest(d, s, 0);
    expect(trace.ok && trace.trace.served).toBe(true);
    expect(trace.ok && trace.trace.steps.find((step) => step.kind === 'background')).toMatchObject({ served: false });
  });

  it('rejects conflicting worker paths and identifies mixed graphs that close a cycle', () => {
    const d = diagram([n('u', 'client'), n('q', 'queue'), n('a', 'job'), n('b', 'job')],
      [edge('in', 'u', 'q'), edge('a', 'q', 'a'), edge('b', 'q', 'b')]);
    const s = scenario(0, { load: [], workloads: [workload('A', ['in', 'a'], 1), workload('B', ['in', 'b'], 1)] });
    expect(inspectSimulation(d, s).errors[0]).toContain('common consumer path');
    expect(simulate(d, s).ok).toBe(false);
    expect(parseScenario({ ...s, load: [{ from: 'u', rps: [[0, 1]] }] }, d).ok).toBe(false);
    const cyclic = diagram([n('u', 'client'), n('a', 'service'), n('b', 'service')],
      [edge('a', 'u', 'a'), edge('b', 'u', 'b'), edge('ab', 'a', 'b'), edge('ba', 'b', 'a')]);
    expect(inspectSimulation(cyclic, { ...s, workloads: [workload('A', ['a', 'ab'], 1), workload('B', ['b', 'ba'], 1)] }).errors[0]).toContain('circle');
  });

  it('uses max delay for parallel calls, keeps downstream work on timeout, and traces the deadline', () => {
    const d = diagram([n('u', 'client'), n('api', 'service', { latency: 0 }), n('a', 'service', { latency: 10 }), n('b', 'service', { latency: 25 })],
      [edge('in', 'u', 'api'), edge('a', 'api', 'a'), edge('b', 'api', 'b')]);
    const s = scenario(1);
    const serial = run(d, s).ticks[0]!;
    d.nodes[1]!.sim!.callMode = 'parallel';
    const parallel = run(d, s).ticks[0]!;
    expect(parallel.p95).toBeCloseTo(2 * parallel.nodes.b!.latency, 2);
    expect(serial.p95).toBeGreaterThan(parallel.p95 + 15);
    d.edges[2]!.sim = { timeoutMs: 10 };
    const timed = run(d, s).ticks[0]!;
    expect(timed.nodes.b!.accepted).toBe(1);
    expect(timed.served).toBe(0);
    const trace = traceRequest(d, s, 0);
    expect(trace.ok && trace.trace.steps.some((step) => step.kind === 'timeout' && step.edge === 'b')).toBe(true);
  });

  it('limits combined admission before work reaches a dependency', () => {
    const d = diagram([n('u', 'client'), n('api', 'service', { rateLimit: 90 }), n('db', 'relational-db')],
      [edge('in', 'u', 'api'), edge('db', 'api', 'db')]);
    const r = run(d, scenario(0, { load: [], workloads: [workload('A', ['in', 'db'], 60), workload('B', ['in', 'db'], 60)] }));
    expect(r.ticks[0]?.nodes.db?.arrival).toBe(90);
    expect(r.ticks[0]?.flows).toMatchObject([{ served: 45 }, { served: 45 }]);
  });

  it('retries no earlier than the backoff and preserves recovered, exhausted and pending outcomes', () => {
    const d = diagram([n('u', 'client'), n('api', 'service')], [edge('in', 'u', 'api')]);
    const s = scenario(0, { load: [{ from: 'u', rps: [[0, 100], [1, 0]] }], retry: { attempts: 2, backoffSeconds: 2 },
      events: [{ at: 0, type: 'fail', node: 'api' }, { at: 1, type: 'recover', node: 'api' }] });
    const r = run(d, s);
    expect(r.ticks[1]?.offered).toBe(0);
    expect(r.ticks[2]).toMatchObject({ offered: 100, served: 100 });
    expect(r.summary.retries).toEqual({ original: 100, attempts: 100, recovered: 100, exhausted: 0, pending: 0 });
    const failed = run(d, { ...s, events: s.events.slice(0, 1) });
    expect(failed.ticks.filter((tick) => tick.offered).map((tick) => tick.t)).toEqual([0, 2, 6]);
    expect(failed.summary.retries).toMatchObject({ attempts: 200, exhausted: 100, pending: 0 });
    expect(run(d, { ...s, duration: 2 }).summary.retries?.pending).toBe(100);
  });
});
