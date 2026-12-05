import { describe, expect, it } from 'vitest';
import { fromTemplate, type DNode } from '@archboard/engine';
import { nodeTechnology, showNode, technologyChoices, zoneLabel } from './packs.ts';
import { describeTrace } from '../sim/trace.ts';

describe('mixed technology rendering', () => {
  it('renders AWS, an exact open-source product and a generic block together, regardless of the legacy fallback', () => {
    const d = fromTemplate('mixed-stack'), get = (id: string) => d.nodes.find((n) => n.id === id)!;
    expect(showNode(get('n3'), 'oss').short).toBe('EC2');
    expect(showNode(get('n5'), 'aws').name).toBe('PostgreSQL');
    expect(showNode(get('n6'), 'aws').name).toBe('Valkey');
    expect(showNode(get('n1'), 'aws').name).toBe('Users');
    expect(describeTrace({ kind: 'call', node: 'n5', from: 'n3' }, d, 'generic')).toContain('orders-db (PostgreSQL)');
    expect(zoneLabel('network', undefined, 'generic', { pack: 'aws' }).kind).toBe('VPC');
  });

  it('keeps legacy appearance and preserves unknown/custom product names safely', () => {
    const n: DNode = { id: 'x', role: 'relational-db', label: 'db', x: 0, y: 0, product: { oss: 'mysql' } };
    expect(nodeTechnology(n, 'aws')).toEqual({ pack: 'aws' });
    expect(showNode(n, 'oss').name).toBe('MySQL Community');
    expect(showNode({ ...n, technology: { pack: 'generic' } }, 'aws').kind).toBe('line');
    expect(showNode({ ...n, technology: { pack: 'oss', product: 'future-db' } }).name).toBe('future-db');
    expect(showNode({ ...n, technology: { pack: 'custom', product: '<My database>' } }).name).toBe('<My database>');
    expect(showNode({ ...n, technology: { pack: 'future-catalog', product: 'Future database' } }).name).toBe('Future database');
    expect(technologyChoices(n.role).map((c) => c.key)).toEqual(expect.arrayContaining(['generic', 'aws', 'oss:postgresql', 'oss:mysql']));
  });
});
