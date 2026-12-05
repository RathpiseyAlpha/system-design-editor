import { describe, expect, it } from 'vitest';
import definition from '../../../challenges/labs/survive-a-zone.lab.json';
import solution from '../../../challenges/labs/survive-a-zone.lab.solution.json';
import { checkLab, parseLab } from './lab.ts';

function score(diagram: unknown, lab: unknown = definition) {
  const evaluated = checkLab(diagram, lab);
  if (!evaluated.ok) throw new Error(evaluated.errors.join('\n'));
  return evaluated.result;
}

describe('standalone simulation lab', () => {
  it('scores the starter and solution from the authored scenarios', () => {
    expect(score(definition.start)).toMatchObject({ valid: true, score: 1, max: 6, instances: 4 });
    expect(score(solution)).toMatchObject({ valid: true, score: 6, max: 6, instances: 7 });
  });

  it('rejects locked overrides, disguised calibration, and unbudgeted horizontal capacity', () => {
    const forged = structuredClone(solution);
    Object.assign(forged.nodes[2]!, { sim: {
      capacity: 1_000_000,
      latency: 0,
      autoscale: { min: 10, max: 2, threshold: 0.7 },
      resource: { useForCapacity: true, vcpus: 500, ramGiB: 500, cpuTarget: 100, cpuMs: 0.01, residentMiB: 0, requestMiB: 1, holdMs: 1 },
    } });
    const checked = score(forged);
    expect(checked).toMatchObject({ valid: false, score: 0, max: 6 });
    expect(checked.errors?.join(' ')).toMatch(/Reserves 15 instances.*capacity is locked.*latency is locked.*resource settings/);
  });

  it('blocks vertical scaling when per-instance capacity is locked', () => {
    const forged = structuredClone(solution);
    Object.assign(forged.nodes[2]!, { sim: { autoscale: { mode: 'vertical', min: 1, max: 1000, threshold: 0.7 } } });
    expect(score(forged).errors?.join(' ')).toContain('vertical scaling changes the locked capacity');
  });

  it('fails no-load behavior checks and counts zero as the unchanged backlog', () => {
    const checks = [{ id: 'quiet', text: 'Queue is empty', points: 1, scenario: 'peak', expect: { maxQueue: 0 } }];
    const real = { ...definition, checks };
    expect(score(solution, real)).toMatchObject({ score: 1, max: 1 });
    const quiet = { ...real, scenarios: [{
      ...definition.scenarios[1], load: [{ from: 'shoppers', rps: [[0, 0]] }],
    }] };
    expect(score(solution, quiet)).toMatchObject({ score: 0, max: 1, results: [{ pass: false, message: 'This scenario offered no traffic.' }] });
  });

  it('rejects unknown scenario references and refuses to score a missing scenario target', () => {
    expect(parseLab({ ...definition, scenarios: [definition.scenarios[1]] })).toMatchObject({ ok: false });
    const incomplete = { ...solution, zones: solution.zones.filter((zone) => zone.id !== 'zone-a'),
      nodes: solution.nodes.map((node) => node.zone === 'zone-a' ? { ...node, zone: undefined } : node) };
    const checked = score(incomplete);
    expect(checked).toMatchObject({ valid: false, score: 0 });
    expect(checked.errors?.join(' ')).toContain('no zone has the id');
  });
});
