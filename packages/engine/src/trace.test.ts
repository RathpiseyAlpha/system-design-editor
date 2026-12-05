import { describe, expect, it } from 'vitest';
import { emptyDiagram, type Diagram, type DNode, type DEdge } from './format.ts';
import { simulate, traceRequest } from './sim.ts';

const n = (id: string, role: string, sim?: DNode['sim']): DNode => ({ id, label: id, role, x: 0, y: 0, sim });
const e = (id: string, from: string, to: string, extra: Partial<DEdge> = {}): DEdge => ({ id, from, to, kind: 'request', ...extra });
const diagram = (nodes: DNode[], edges: DEdge[]): Diagram => ({ ...emptyDiagram(), nodes, edges });
const scenario = (extra: object = {}) => ({ format: 'archboard-scenario', version: 1, duration: 30, load: [{ from: 'u', rps: [[0, 100]] }], ...extra });
const trace = (d: Diagram, sc: unknown, at = 0, req = 0) => { const r = traceRequest(d, sc, at, req); if (!r.ok) throw new Error(r.errors.join('; ')); return r.trace; };

describe('one-request tracing', () => {
  const balanced = diagram([n('u', 'client'), n('lb', 'load-balancer'), n('a', 'service'), n('b', 'service')], [e('ul', 'u', 'lb'), e('la', 'lb', 'a'), e('lb', 'lb', 'b')]);

  it('rotates healthy balancer targets and skips a failed nested zone until recovery', () => {
    const d: Diagram = { ...balanced, zones: [{ id: 'region', kind: 'region', label: 'region', x: 0, y: 0, w: 4, h: 4 }, { id: 'sub', parent: 'region', kind: 'subnet', label: 'sub', x: 0, y: 0, w: 2, h: 2 }], nodes: balanced.nodes.map((x) => x.id === 'a' ? { ...x, zone: 'sub' } : x) };
    const sc = scenario({ events: [{ at: 5, type: 'fail', zone: 'region' }, { at: 10, type: 'recover', zone: 'region' }] });
    expect(trace(d, sc, 0, 0).steps.find((x) => x.kind === 'balance')?.edge).toBe('la');
    expect(trace(d, sc, 0, 1).steps.find((x) => x.kind === 'balance')?.edge).toBe('lb');
    expect(trace(d, sc, 5).steps.find((x) => x.kind === 'balance')).toMatchObject({ edge: 'lb', skipped: ['a'] });
    expect(trace(d, sc, 10).steps.find((x) => x.kind === 'balance')?.edge).toBe('la');
    expect(trace(d, sc, 5).served).toBe(true);
  });

  it('replays cache choices with seed, time and request number, without changing aggregate rates', () => {
    const d = diagram([n('u', 'client'), n('a', 'service'), n('cache', 'cache', { hitRate: 0.5 }), n('db', 'relational-db')], [e('ua', 'u', 'a'), e('ac', 'a', 'cache'), e('ad', 'a', 'db')]);
    const seen = new Set<string>();
    for (let seed = 0; seed < 20; seed++) {
      const sc = scenario({ seed }), a = trace(d, sc);
      expect(a).toEqual(trace(d, sc));
      const choice = a.steps.find((x) => x.kind === 'hit' || x.kind === 'miss')!;
      seen.add(choice.kind);
      expect(a.steps.some((x) => x.edge === 'ad')).toBe(choice.kind === 'miss');
      expect(a.served).toBe(true);
    }
    expect([...seen].sort()).toEqual(['hit', 'miss']);
    expect(simulate(d, scenario({ seed: 1 }))).toEqual(simulate(d, scenario({ seed: 2 })));
  });

  it('a failed cache falls back to the database, while a cut required database call fails', () => {
    const d = diagram([n('u', 'client'), n('a', 'service'), n('c', 'cache'), n('db', 'relational-db')], [e('ua', 'u', 'a'), e('ac', 'a', 'c'), e('ad', 'a', 'db')]);
    const sc = scenario({ events: [{ at: 0, type: 'fail', node: 'c' }, { at: 10, type: 'cut', edge: 'ad' }] });
    expect(trace(d, sc).steps).toContainEqual({ kind: 'miss', node: 'c' });
    expect(trace(d, sc).served).toBe(true);
    expect(trace(d, sc, 10).served).toBe(false);
    expect(trace(d, sc, 10).steps.some((x) => x.kind === 'cut' && x.edge === 'ad')).toBe(true);
  });

  it('does not visit a zero-share dependency or data edges, and does not wait for queue consumers', () => {
    const d = diagram([n('u', 'client'), n('a', 'service'), n('q', 'queue'), n('worker', 'service'), n('optional', 'service')], [e('ua', 'u', 'a'), e('aq', 'a', 'q', { kind: 'async' }), e('qw', 'q', 'worker', { kind: 'async' }), e('ao', 'a', 'optional', { sim: { share: 0 } }), e('data', 'a', 'worker', { kind: 'data' })]);
    const t = trace(d, scenario({ events: [{ at: 0, type: 'fail', node: 'worker' }, { at: 0, type: 'fail', node: 'optional' }] }));
    expect(t.served).toBe(true);
    expect(t.steps.some((s) => s.kind === 'queued')).toBe(true);
    expect(t.steps.some((s) => s.edge === 'qw' || s.edge === 'data')).toBe(false);
    expect(t.steps.some((s) => s.kind === 'skip' && s.node === 'optional')).toBe(true);
  });

  it('rejects overload and a disconnected source; validates input time, traffic and cycles', () => {
    const d = diagram([n('u', 'client'), n('a', 'service')], [e('ua', 'u', 'a')]);
    const sc = scenario({ events: [{ at: 0, type: 'slow', node: 'a', capacity: 0 }] });
    expect(trace(d, sc).served).toBe(false);
    expect(trace(d, sc).steps.some((x) => x.kind === 'rejected')).toBe(true);
    expect(trace({ ...d, edges: [] }, scenario()).served).toBe(false);
    expect(traceRequest(d, scenario(), 30).ok).toBe(false);
    expect(traceRequest(d, scenario({ load: [{ from: 'u', rps: [[0, 0]] }] }), 0)).toMatchObject({ ok: false, errors: [expect.stringContaining('no offered traffic')] });
    expect(traceRequest({ ...d, edges: [...d.edges, e('au', 'a', 'u')] }, scenario(), 0)).toMatchObject({ ok: false, errors: [expect.stringContaining('circle')] });
  });

  it('recovery restores configured cache hit rate and queue-consumer speed', () => {
    const d = diagram([n('u', 'client'), n('a', 'service'), n('c', 'cache', { hitRate: 1 }), n('db', 'relational-db')], [e('ua', 'u', 'a'), e('ac', 'a', 'c'), e('ad', 'a', 'db')]);
    const sc = scenario({ events: [{ at: 0, type: 'hit-rate', node: 'c', value: 0 }, { at: 5, type: 'recover', node: 'c' }] });
    expect(trace(d, sc, 4).steps.some((x) => x.kind === 'miss')).toBe(true);
    expect(trace(d, sc, 5).steps.some((x) => x.kind === 'hit')).toBe(true);
    const pipeline = diagram([n('u', 'client'), n('q', 'queue'), n('w', 'service', { instances: 1, capacity: 100 })], [e('uq', 'u', 'q', { kind: 'async' }), e('qw', 'q', 'w', { kind: 'async' })]);
    const r = simulate(pipeline, scenario({ events: [{ at: 0, type: 'backlog', node: 'q', consumers: 0 }, { at: 5, type: 'recover', node: 'q' }] }));
    if (!r.ok) throw new Error();
    expect(r.result.ticks[4]!.edges.qw ?? 0).toBe(0);
    expect(r.result.ticks[5]!.edges.qw).toBe(100);
  });
});
