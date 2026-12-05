import { parseDocument } from 'yaml';
import { emptyDiagram, LIMITS, parseDiagram, supportsResourceCapacity, type DEdge, type Diagram, type DNode, type EdgeKind } from '@archboard/engine';
import { firstResource } from '../sim/ResourceControls.tsx';

const object = (input: unknown) => input instanceof Map ? input as Map<unknown, unknown> : undefined;
const name = (input: unknown): input is string => typeof input === 'string' && /^[\w.-]+$/.test(input);
const memberNames = (input: unknown) => (Array.isArray(input) ? input : [...(object(input)?.keys() ?? [])]).filter(name);

export interface ComposeService {
  name: string;
  image?: string;
  networks: string[];
  vcpus?: number;
  ramGiB?: number;
  outsideNetworks?: boolean;
}

export interface ComposeDraft {
  title: string;
  services: ComposeService[];
  dependencies: { id: string; from: string; to: string }[];
  warnings: string[];
}

function cpu(value: unknown): number | undefined {
  const count = typeof value === 'number' || (typeof value === 'string' && /^\d*\.?\d+$/.test(value)) ? Number(value) : 0;
  return count >= 0.01 && count <= 1024 ? count : undefined;
}

function memory(value: unknown): number | undefined {
  const raw = typeof value === 'number' || typeof value === 'string' ? String(value) : '';
  const match = /^(\d+(?:\.\d+)?)\s*([bkmg])?(?:i?b)?$/i.exec(raw.trim());
  if (!match) return undefined;
  const power = 'bkmg'.indexOf(match[2]?.toLowerCase() ?? 'b');
  const gib = Number(match[1]) * 1024 ** (power - 3);
  return gib >= 0.01 && gib <= 16384 ? gib : undefined;
}

export function parseCompose(text: string, filename: string): ComposeDraft {
  if (new TextEncoder().encode(text).length > LIMITS.bytes) throw new Error('Choose a Compose file smaller than 256 KiB.');
  let yaml: ReturnType<typeof parseDocument>;
  let root: Map<unknown, unknown> | undefined;
  try {
    yaml = parseDocument(text, { merge: true, prettyErrors: false });
    if (yaml.errors.length) {
      const offset = yaml.errors[0]?.pos[0] ?? 0;
      throw new Error(`Check the YAML around line ${text.slice(0, offset).split('\n').length}.`);
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Check the YAML around line ')) throw error;
    throw new Error('The file could not be read as YAML. Use a single Compose document.');
  }
  if (yaml.warnings.length) throw new Error('The YAML uses an unsupported tag. Use standard Compose values.');
  try {
    root = object(yaml.toJS({ mapAsMap: true, maxAliasCount: 30 }));
  } catch {
    throw new Error('The YAML could not be expanded. Simplify nested values and anchors, then try again.');
  }
  const definitions = object(root?.get('services'));
  if (!definitions?.size) throw new Error('The file needs a non-empty services mapping.');
  if (definitions.size > LIMITS.nodes) throw new Error(`Import up to ${LIMITS.nodes} services at a time.`);
  const warnings: string[] = [];
  if (root?.has('include')) warnings.push('Included files were skipped. To include their services, import a single combined Compose file.');
  const services: ComposeService[] = [];
  const depends: { from: string; to: string }[] = [];
  for (const [key, raw] of definitions) {
    if (!name(key) || key.length > LIMITS.label) throw new Error(`Use service names of up to ${LIMITS.label} letters, numbers, dots, hyphens or underscores.`);
    const spec = object(raw);
    if (!spec) throw new Error(`Set ${key} to a service mapping.`);
    if (spec.has('extends')) warnings.push(`${key} extends another service. Inherited settings were skipped.`);
    if (spec.has('profiles')) warnings.push(`${key} is assigned to a Compose profile. It is included in this draft.`);
    const image = spec.get('image');
    const safeImage = typeof image === 'string' && /^[\w./:-]+(?:@sha256:[0-9a-f]{64})?$/.test(image) ? image.slice(0, 160) : undefined;
    if (image !== undefined && !safeImage) warnings.push(`${key} has an unresolved or unsupported image name. Choose its technology after import.`);
    const limits = object(object(object(spec.get('deploy'))?.get('resources'))?.get('limits'));
    const cpuValue = spec.get('cpus') ?? limits?.get('cpus');
    const memoryValue = spec.get('mem_limit') ?? limits?.get('memory');
    const vcpus = cpu(cpuValue), ramGiB = memory(memoryValue);
    if ((cpuValue !== undefined && vcpus === undefined) || (memoryValue !== undefined && ramGiB === undefined)) {
      warnings.push(`${key} has an unresolved or out-of-range resource limit. Check it before calibration.`);
    }
    const networkMode = spec.get('network_mode');
    const networks = memberNames(spec.get('networks'));
    const outsideNetworks = typeof networkMode === 'string' && networkMode !== 'default' && networkMode !== 'bridge';
    services.push({ name: key, image: safeImage, networks: networks.length ? networks : outsideNetworks ? [] : ['default'], vcpus, ramGiB, outsideNetworks });
    if (outsideNetworks) warnings.push(`${key} uses a special network mode. Confirm where it can connect.`);
    for (const to of new Set(memberNames(spec.get('depends_on')))) {
      if (!definitions.has(to) || to === key) warnings.push(`${key} has an unresolved startup dependency. Add it manually if needed.`);
      else depends.push({ from: key, to });
      if (depends.length > LIMITS.edges) throw new Error(`Import up to ${LIMITS.edges} startup dependencies at a time.`);
    }
  }
  const project = root?.get('name');
  const title = name(project) ? project : filename.replace(/\.ya?ml$/i, '') || 'Compose draft';
  return { title: title.slice(0, 80), services, dependencies: depends.map((edge, i) => ({ ...edge, id: `e${i + 1}` })), warnings };
}

const imageRole: Record<string, string> = {
  postgres: 'relational-db', postgresql: 'relational-db', mysql: 'relational-db', mariadb: 'relational-db',
  mongo: 'nosql-db', redis: 'cache', valkey: 'cache', memcached: 'cache', rabbitmq: 'queue',
  kafka: 'stream', redpanda: 'stream', nginx: 'load-balancer', traefik: 'load-balancer',
};

export function composeDiagram(draft: ComposeDraft, connections: ReadonlyMap<string, EdgeKind>): Diagram {
  const diagram = emptyDiagram(draft.title);
  const nodes = new Map<string, DNode>();
  draft.services.forEach((service, i) => {
    const product = service.image?.split('/').at(-1)?.split(/[:@]/)[0]?.toLowerCase() ?? '';
    const role = Object.hasOwn(imageRole, product) ? imageRole[product]! : 'containers';
    const notes = [
      service.image ? `Compose image: ${service.image}` : '',
      service.networks.length ? `Compose networks: ${service.networks.join(', ')}` : 'Check Compose network mode.',
      service.vcpus !== undefined ? `CPU limit: ${service.vcpus} vCPU.` : 'CPU limit not specified.',
      service.ramGiB !== undefined ? `Memory limit: ${service.ramGiB} GiB.` : 'Memory limit not specified.',
    ].filter(Boolean).join('\n');
    const node: DNode = { id: `n${i + 1}`, label: service.name, role, x: (i % 8) * 3, y: Math.floor(i / 8) * 3, notes: notes.slice(0, LIMITS.notes) };
    if (service.image) node.technology = { pack: 'custom', product: service.image.slice(0, LIMITS.label) };
    if (supportsResourceCapacity(role) && service.vcpus !== undefined && service.ramGiB !== undefined) {
      node.sim = { resource: { ...firstResource, vcpus: service.vcpus, ramGiB: service.ramGiB, useForCapacity: false } };
    }
    nodes.set(service.name, node);
  });
  diagram.nodes = [...nodes.values()];
  diagram.edges = draft.dependencies.flatMap(({ id, from, to }): DEdge[] => {
    const kind = connections.get(id);
    return kind ? [{ id, from: nodes.get(from)!.id, to: nodes.get(to)!.id, kind }] : [];
  });
  const validated = parseDiagram(diagram);
  if (!validated.ok) throw new Error(validated.errors[0] ?? 'The Compose draft could not be validated.');
  return validated.diagram;
}
