import { describe, expect, it } from 'vitest';
import { emptyDiagram, parseDiagram, type Diagram, type NodeSim } from './format.ts';
import { applyText, printText } from './text.ts';
import { inspectSimulation, simulate, type SimEvent } from './sim.ts';
import { billableUnits, calibrateResource, MONTH_HOURS, resourceHourlyAt, summarizeResourceCost, type ResourceCalibration } from './resources.ts';

const api: ResourceCalibration = {
  useForCapacity: true, vcpus: 2, ramGiB: 2, cpuTarget: 70, cpuMs: 4, residentMiB: 256, requestMiB: 1, holdMs: 50,
};
const topology = (sim: NodeSim): Diagram => ({
  ...emptyDiagram(),
  nodes: [
    { id: 'u', label: 'User', role: 'client', x: 0, y: 0 },
    { id: 'app', label: 'API', role: 'vm', x: 3, y: 0, sim },
    { id: 'db', label: 'DB', role: 'relational-db', x: 6, y: 0 },
  ],
  edges: [{ id: 'e1', from: 'u', to: 'app', kind: 'request' }, { id: 'e2', from: 'app', to: 'db', kind: 'request' }],
});
const scenario = (requests: number, events: SimEvent[] = []) => ({
  format: 'archboard-scenario' as const, version: 1 as const, title: 'Resource trial', duration: 40, seed: 1,
  load: [{ from: 'u', rps: [[0, requests] as [number, number]] }], events, expect: {},
});
function run(diagram: Diagram, requests: number, events: SimEvent[] = []) {
  const result = simulate(diagram, scenario(requests, events));
  if (!result.ok) throw new Error(result.errors.join(', '));
  return result.result;
}

describe('resource capacity and cost', () => {
  it('uses sustained CPU baseline and limits concurrency to available RAM', () => {
    expect(calibrateResource(api)).toMatchObject({ capacity: 350, limitedBy: 'CPU' });
    expect(calibrateResource({ ...api, cpuBaseline: 20 })).toMatchObject({ capacity: 100, limitedBy: 'CPU' });
    expect(calibrateResource({ ...api, requestMiB: 150, holdMs: 500 })).toMatchObject({ capacity: 22, limitedBy: 'memory' });
    expect(calibrateResource({ ...api, residentMiB: 2048 }).capacity).toBe(0);
  });

  it('drives admission with the estimate and resumes the manual limit when calibration is disabled', () => {
    expect(run(topology({ resource: api, capacity: 500 }), 500).ticks[0]?.served).toBe(350);
    expect(run(topology({ resource: { ...api, useForCapacity: false }, capacity: 500 }), 500).ticks[0]?.served).toBe(500);
    const full = topology({ resource: { ...api, residentMiB: 2048 }, capacity: 500 });
    expect(run(full, 500).ticks[0]?.served).toBe(0);
    expect(inspectSimulation(full, scenario(500)).warnings[0]).toContain('cannot fit one request');
  });

  it('charges warming horizontal units and keeps unavailable instances billable', () => {
    const result = run(topology({ resource: { ...api, cpuBaseline: 20 }, hourlyUsd: 0.02,
      autoscale: { min: 1, max: 3, threshold: 0.7, warmup: 5 } }), 200, [{ at: 37, type: 'fail', node: 'app' }]);
    expect(result.ticks[28]?.served).toBe(100);
    expect(result.ticks[29]?.nodes.app?.scaling).toMatchObject({ ready: 1, warming: 2 });
    expect(billableUnits(result.ticks[29]!.nodes.app!)).toBe(3);
    expect(result.ticks[34]?.served).toBe(200);
    expect(result.ticks[37]?.served).toBe(0);
    const cost = result.summary.cost!;
    expect(cost.peakHourlyUsd).toBeCloseTo(0.06);
    expect(cost.runUsd).toBeCloseTo((29 + 11 * 3) * 0.02 / 3600, 12);
    expect(cost.monthlyUsd).toBeCloseTo((29 + 11 * 3) / 40 * 0.02 * 730);
    expect(cost.unpriced).toEqual(['db']);
  });

  it('charges vertical upgrades at the active size and never counts a zero rate as missing', () => {
    const d = topology({ resource: { ...api, cpuBaseline: 20 }, hourlyUsd: 0.02,
      autoscale: { min: 1, max: 3, mode: 'vertical', threshold: 0.7, warmup: 5 } });
    d.nodes[2]!.sim = { hourlyUsd: 0 };
    const result = run(d, 200);
    expect(billableUnits(result.ticks[29]!.nodes.app!)).toBe(1);
    expect(result.ticks[34]?.nodes.app).toMatchObject({ instances: 1, scaling: { size: 3 } });
    expect(result.summary.cost?.runUsd).toBeCloseTo((34 + 6 * 3) * 0.02 / 3600, 12);
    expect(result.summary.cost?.unpriced).toEqual([]);
    expect(result.summary.cost?.nodes[1]?.unitHourlyUsd).toBe(0);
  });

  it('calculates simultaneous system peak and labels a diagram with no price', () => {
    const nodes = topology({ resource: api, hourlyUsd: 2 }).nodes;
    nodes[2]!.sim = { hourlyUsd: 3 };
    const ticks = [{ nodes: { app: { instances: 3 }, db: { instances: 1 } } },
      { nodes: { app: { instances: 1 }, db: { instances: 3 } } }];
    expect(summarizeResourceCost(nodes, ticks)?.peakHourlyUsd).toBe(11);
    expect(run(topology({ resource: api }), 100).summary.cost).toMatchObject({ nodes: [], unpriced: ['app', 'db'] });
    expect(run(topology({}), 100).summary.cost).toBeUndefined();
  });

  it('applies monthly caps to each slot while reporting raw hourly usage', () => {
    const nodes = topology({ resource: api, hourlyUsd: 0.02679, monthlyUsdCap: 18 }).nodes;
    nodes[2]!.sim = { hourlyUsd: 0.018, monthlyUsdCap: 12 };
    const ticks = [{ nodes: { app: { instances: 3 }, db: { instances: 1 } } },
      { nodes: { app: { instances: 1 }, db: { instances: 1 } } }];
    const cost = summarizeResourceCost(nodes, ticks)!;
    expect(cost.runUsd).toBeCloseTo((4 * 0.02679 + 2 * 0.018) / 3600);
    expect(cost.peakHourlyUsd).toBeCloseTo(3 * 0.02679 + 0.018);
    expect(cost.nodes[0]?.monthlyUsdCap).toBe(18);
    expect(cost.monthlyUsd).toBeCloseTo(18 + 2 * 365 * 0.02679 + 12);
    expect(parseDiagram(topology({ hourlyUsd: 0.018, monthlyUsdCap: -12 })).ok).toBe(false);
  });

  it('charges allocated storage through faults and prices transfer from accepted operations only', () => {
    const d = topology({ resource: api, hourlyUsd: 0.02, usage: {
      storageGiB: 100, storageUsdPerGiBMonth: 0.10, egressKiB: 8, egressUsdPerGiB: 0.09,
    } });
    const result = run(d, 500, [{ at: 20, type: 'fail', node: 'app' }]);
    const cost = result.summary.cost!;
    const runGiB = 350 * 20 * 8 / (1024 ** 2);
    const monthlyGiB = runGiB * MONTH_HOURS * 3600 / 40;
    const row = cost.usage!.nodes[0]!;
    expect(row.storage).toMatchObject({ allocatedGiB: 100, monthlyUsd: 10 });
    expect(row.storage?.runUsd).toBeCloseTo(10 * 40 / (MONTH_HOURS * 3600));
    expect(row.egress).toMatchObject({ runGiB, monthlyGiB, runUsd: runGiB * 0.09, monthlyUsd: monthlyGiB * 0.09 });
    expect(cost.monthlyUsd).toBeCloseTo(0.02 * MONTH_HOURS + 10 + monthlyGiB * 0.09);
    expect(cost.runUsd).toBeCloseTo(0.02 * 40 / 3600 + 10 * 40 / (MONTH_HOURS * 3600) + runGiB * 0.09);
    expect(resourceHourlyAt(d.nodes, result.ticks[0]!)).toBeCloseTo(cost.peakHourlyUsd);
    expect(resourceHourlyAt(d.nodes, result.ticks[20]!)).toBeCloseTo(0.02 + 10 / MONTH_HOURS);
  });

  it('reports incomplete inputs without pricing them and counts explicit free transfer', () => {
    const d = topology({ usage: { storageGiB: 20, egressKiB: 1, egressUsdPerGiB: 0 } });
    const cost = run(d, 100).summary.cost!;
    expect(cost.usage?.incomplete).toEqual([{ node: 'app', kind: 'storage' }]);
    expect(cost.usage?.nodes[0]?.storage).toBeUndefined();
    expect(cost.usage?.nodes[0]?.egress?.runGiB).toBeGreaterThan(0);
    expect(cost.monthlyUsd).toBe(0);
    expect(parseDiagram(topology({ usage: { egressUsdPerGiB: -0.09 } })).ok).toBe(false);
  });

  it('deducts the monthly allowance and consumes price tiers before the base rate', () => {
    const d = topology({ usage: { egressKiB: 20 * (1024 ** 2) / (MONTH_HOURS * 3600),
      egressUsdPerGiB: 0.1, egressAllowanceGiB: 5, egressTiers: [{ nextGiB: 10, usdPerGiB: 0.20 }] } });
    const cost = run(d, 1).summary.cost!;
    expect(cost.usage?.nodes[0]?.egress?.monthlyGiB).toBeCloseTo(20);
    expect(cost.monthlyUsd).toBeCloseTo(2.5);
    expect(cost.runUsd).toBeCloseTo(2.5 * 40 / (MONTH_HOURS * 3600), 12);
  });

  it('throttles Standard CPU after credits deplete and shows Unlimited long-run surplus', () => {
    const standard = topology({ resource: { ...api, cpuBaseline: 20,
      burst: { mode: 'standard', initialCredits: 0.01, surplusUsdPerVcpuHour: 0.05 } } });
    const limited = run(standard, 400);
    expect(limited.ticks[0]?.served).toBe(250);
    expect(limited.ticks[1]?.served).toBe(100);
    expect(limited.ticks[1]?.nodes.app?.cpu?.balance).toBe(0);
    const unlimited = topology({ resource: { ...api, cpuBaseline: 20,
      burst: { mode: 'unlimited', initialCredits: 0, surplusUsdPerVcpuHour: 0.05 } } });
    const burst = run(unlimited, 400);
    expect(burst.ticks[1]?.served).toBe(350);
    expect(burst.summary.cost?.usage?.nodes[0]?.cpu?.outstandingCredits).toBeCloseTo(40 / 60);
    expect(burst.summary.cost?.usage?.nodes[0]?.cpu?.runUsd).toBe(0);
    expect(burst.summary.cost?.monthlyUsd).toBeCloseTo(36.50);
  });

  it('validates imported resources and preserves the snapshots on a diagram-as-code edit', () => {
    const d = topology({ resource: { ...api, profile: 't3.small', cpuBaseline: 20 }, hourlyUsd: 0.0209 });
    expect(parseDiagram(JSON.parse(JSON.stringify(d)))).toEqual({ ok: true, diagram: d });
    const edit = applyText(d, printText(d).replace('Untitled', 'Sizing trial'));
    expect(edit.ok && edit.diagram.nodes.find((node) => node.id === 'app')?.sim).toEqual(d.nodes[1]?.sim);
    expect(parseDiagram(topology({ resource: { ...api, cpuMs: 0 }, hourlyUsd: -1 })).ok).toBe(false);
  });
});
