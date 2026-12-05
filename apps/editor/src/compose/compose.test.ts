import { describe, expect, it } from 'vitest';
import { composeDiagram, parseCompose } from './compose.ts';

describe('local Compose import', () => {
  it('retains explicit hardware and networks while keeping startup order out of request paths', () => {
    const draft = parseCompose(`
name: review-api
services:
  api:
    image: example/api:1
    networks: { front: {}, back: {} }
    depends_on: { db: { condition: service_healthy } }
    environment: { TOKEN: local-test-value }
    deploy:
      resources:
        limits: { cpus: '1.25', memory: 768MiB }
  db:
    image: postgres:17
    mem_limit: 1073741824
`, 'compose.yaml');
    expect(draft.services[0]).toMatchObject({ networks: ['front', 'back'], vcpus: 1.25, ramGiB: 0.75 });
    const topology = composeDiagram(draft, new Map());
    expect(topology.edges).toEqual([]);
    expect(topology.nodes.map(({ role }) => role)).toEqual(['containers', 'relational-db']);
    expect(topology.nodes[0]?.sim?.resource).toMatchObject({ vcpus: 1.25, ramGiB: 0.75, useForCapacity: false });
    expect(topology.nodes[1]?.notes).toContain('Memory limit: 1 GiB');
    expect(topology.nodes[1]?.sim?.resource).toBeUndefined();
    expect(JSON.stringify(topology)).not.toContain('local-test-value');
    expect(composeDiagram(draft, new Map([['e1', 'request']])).edges).toEqual([
      { id: 'e1', from: 'n1', to: 'n2', kind: 'request' },
    ]);
  });

  it('reports unsupported references locally and withholds unresolved values', () => {
    const input = 'include: other.yml\nservices:\n  api:\n    image: ${IMAGE}\n    depends_on: [elsewhere]\n    network_mode: host\n';
    const draft = parseCompose(input, 'compose.yml');
    expect(draft.services[0]).toMatchObject({ name: 'api', networks: [], outsideNetworks: true });
    expect(draft.services[0]?.image).toBeUndefined();
    expect(draft.dependencies).toEqual([]);
    expect(draft.warnings).toHaveLength(4);
    expect(() => parseCompose('services: [invalid', 'compose.yml')).toThrow(/line 1/);
    expect(() => parseCompose('services: {}', 'compose.yml')).toThrow(/non-empty services mapping/);
  });
});
