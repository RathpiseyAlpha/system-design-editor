import { describe, expect, it } from 'vitest';
import { emptyDiagram, parseDiagram, parseDiagramText, serializeDiagram } from './format.ts';
import { fromTemplate } from './templates.ts';
import { applyText, printText } from './text.ts';
import { simulate } from './sim.ts';

const techByName = (d: ReturnType<typeof fromTemplate>) => ({ nodes: Object.fromEntries(d.nodes.map((n) => [n.label, n.technology])), zones: Object.fromEntries(d.zones.map((z) => [z.label, z.technology])) });

describe('independent technology metadata', () => {
  it('round-trips a mixed stack through JSON, including custom names and zone choices', () => {
    const d = fromTemplate('mixed-stack');
    d.nodes[0]!.technology = { pack: 'custom', product: 'Partner system <external>' };
    const r = parseDiagramText(serializeDiagram(d));
    expect(r.ok && r.diagram).toEqual(d);
    expect(parseDiagram({ ...d, nodes: [{ ...d.nodes[0], technology: { pack: 'custom', product: ' ' } }] }).ok).toBe(false);
    expect(parseDiagram({ ...d, nodes: [{ ...d.nodes[0], technology: { pack: 'bad source!' } }] }).ok).toBe(false);
  });

  it('a code copy keeps technologies and code edits affect only the named block', () => {
    const d = fromTemplate('mixed-stack');
    d.nodes[0]!.technology = { pack: 'custom', product: 'Browser: lab "A"' };
    const text = printText(d), copy = applyText(emptyDiagram(), text);
    expect(copy.ok).toBe(true);
    if (!copy.ok) return;
    expect(techByName(copy.diagram)).toEqual(techByName(d));
    const r = applyText(d, text.replace('oss:postgresql', 'aws'));
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.diagram.nodes.find((n) => n.id === 'n5')!.technology).toEqual({ pack: 'aws' });
    expect(r.diagram.nodes.filter((n) => n.id !== 'n5')).toEqual(d.nodes.filter((n) => n.id !== 'n5'));
    expect(applyText(d, text.replace('[tech: aws]', '[tech: "custom:"]')).ok).toBe(false);
  });

  it('simulation reads roles, not technology choices', () => {
    const d = fromTemplate('mixed-stack');
    const plain = { ...d, nodes: d.nodes.map(({ technology: _t, ...n }) => n), zones: d.zones.map(({ technology: _t, ...z }) => z) };
    const sc = { format: 'archboard-scenario', version: 1, duration: 20, load: [{ from: 'n1', rps: [[0, 200]] }] };
    expect(simulate(d, sc)).toEqual(simulate(plain, sc));
  });
});
