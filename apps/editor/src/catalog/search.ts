// The one search behind the palette and the Technology setting (SPEC section 5): neutral blocks, every AWS service and its
// parts, open-source products and zones. Every word typed has to match; the best match comes first and is what Enter adds.
import { ROLES, roleInfo, type Category, type ZoneKind } from '@archboard/engine';
import type { LineIcon } from '../ui/sprite.ts';
import { AWS_GROUP_NAMES, technologyChoices, zoneLabel, type Shown, type TechnologyChoice } from './packs.ts';

export const CATEGORY_NAMES: Record<Category, string> = {
  client: 'Clients', network: 'Network', compute: 'Compute', storage: 'Storage', database: 'Databases', messaging: 'Messaging', observe: 'Observability', security: 'Security',
};

export interface BlockItem extends TechnologyChoice { type: 'block'; role: string; heading: string; hint: string }
export interface ZoneItem {
  type: 'zone'; key: string; kind: ZoneKind; access?: 'public' | 'private'; pack?: 'aws';
  name: string; heading: string; hint: string; icon: LineIcon; shown?: Shown;
}
export type PaletteItem = BlockItem | ZoneItem;

const ZONES = 'Zones';
const zone = (key: string, kind: ZoneKind, name: string, hint: string, icon: LineIcon, access?: 'public' | 'private'): ZoneItem => ({ type: 'zone', key, kind, name, heading: ZONES, hint, icon, ...(access ? { access } : {}) });
/** Zones in the palette, by their generic names. */
export const ZONE_ITEMS: ZoneItem[] = [
  zone('network', 'network', 'Network', 'VPC, virtual network', 'layout'),
  zone('subnet-public', 'subnet', 'Public subnet', 'reachable from the internet', 'split', 'public'),
  zone('subnet-private', 'subnet', 'Private subnet', 'inside only', 'lock', 'private'),
  zone('zone', 'zone', 'Failure zone', 'Availability Zone, rack', 'shield'),
  zone('region', 'region', 'Region', 'a data-centre region', 'globe'),
  zone('group', 'group', 'Group', 'any boundary', 'flat'),
];
/** The same zones as AWS draws them, offered by the search only. */
const awsZone = (key: string, name: string, hint: string): ZoneItem => {
  const z = ZONE_ITEMS.find((x) => x.key === key)!, icon = zoneLabel(z.kind, z.access, 'aws').icon;
  return { ...z, key: `aws-${key}`, pack: 'aws', name, hint, shown: { name, short: name, icon, kind: icon ? 'aws' : 'line', line: z.icon } };
};
const AWS_ZONES = [
  awsZone('network', 'Amazon VPC', 'your private network in AWS'), awsZone('subnet-public', 'Public subnet (AWS)', 'reachable from the internet'),
  awsZone('subnet-private', 'Private subnet (AWS)', 'inside only'), awsZone('zone', 'Availability Zone', 'one or more AWS data centres'), awsZone('region', 'AWS Region', 'where your resources run'),
];

/** Other names people type for a neutral block or a zone. */
const SYNONYMS: Record<string, string[]> = {
  client: ['user', 'browser', 'customer', 'actor'], mobile: ['android', 'ios', 'phone', 'app'], device: ['iot', 'sensor'], external: ['third party', 'partner', 'saas'],
  'web-app': ['frontend', 'front-end', 'website', 'ui', 'spa'], service: ['microservice', 'backend', 'back-end', 'app server'], job: ['cron', 'worker', 'etl', 'pipeline'],
  dns: ['domain', 'name server'], cdn: ['content delivery', 'edge'], 'load-balancer': ['reverse proxy', 'lb', 'proxy'], 'api-gateway': ['apigw', 'gateway'], waf: ['waf', 'web application firewall'],
  nat: ['nat gateway', 'network address translation'], 'network-gateway': ['router', 'vpn', 'gateway', 'internet gateway', 'firewall appliance'], vm: ['vm', 'server', 'instance'],
  autoscaling: ['auto scaling', 'scaling group'], containers: ['docker', 'pod'], kubernetes: ['k8s'], function: ['serverless', 'faas', 'lambda'], 'object-storage': ['bucket', 'blob', 'files'],
  'block-storage': ['disk', 'volume'], 'file-storage': ['nfs', 'shared folder'], 'relational-db': ['sql', 'rdbms', 'database'], 'nosql-db': ['database', 'document', 'key value', 'graph'],
  cache: ['in-memory', 'session store'], search: ['full text search'], warehouse: ['olap', 'analytics'], queue: ['message queue', 'broker'], pubsub: ['pub sub', 'topic', 'event bus', 'message broker'],
  stream: ['streaming', 'real-time'], monitoring: ['metrics', 'alerts', 'dashboard'], logs: ['logging'], identity: ['login', 'authentication', 'auth'], secrets: ['password', 'keys', 'vault', 'certificate'],
  registry: ['docker registry', 'artifact'], network: ['vpc', 'vnet'], zone: ['az', 'data centre', 'data center'], subnet: ['subnet'], region: ['region'], group: ['boundary', 'security group', 'account'],
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Words that carry no meaning in a product name: "Amazon MemoryDB for Redis" still has to find MemoryDB. */
const FILLER = new Set(['for', 'on', 'of', 'the', 'and', 'with', 'by', 'in', 'a']);
const squash = (s: string) => norm(s).replaceAll(' ', '');

interface Entry { item: PaletteItem; order: number; names: string[]; flat: string[]; words: Set<string>; own: string; about: string; all: string }
let index: Entry[] | null = null;

function entry(item: PaletteItem, order: number, names: string[], words: string[], context: string[], more: string[] = []): Entry {
  const n = [...new Set(names.flatMap((x) => [norm(x), norm(x.replace(/^(Amazon|AWS|Apache) /, ''))]))];
  const own = ` ${n.join(' ')}`, about = `${own} ${norm([...words, ...context].join(' '))}`;
  return { item, order, names: n, flat: n.map((x) => x.replaceAll(' ', '')), words: new Set(words.map(squash)), own, about, all: `${about} ${norm(more.join(' '))}` };
}

function build(): Entry[] {
  const out: Entry[] = [];
  ZONE_ITEMS.forEach((z) => out.push(entry(z, 0, [z.name], SYNONYMS[z.kind] ?? [], [z.hint, 'zone'])));
  AWS_ZONES.forEach((z) => out.push(entry(z, 0, [z.name], z.kind === 'network' ? ['virtual private cloud', 'vpc'] : z.kind === 'zone' ? ['az'] : [], [z.hint, 'zone aws amazon'])));
  for (const role of Object.keys(ROLES)) {
    if (role === 'custom') continue;
    const { name, category } = roleInfo(role), choices = technologyChoices(role), generic = choices[0]!.shown;
    for (const c of choices) {
      const pack = c.technology.pack, s = c.service;
      const heading = s ? AWS_GROUP_NAMES[s.group] ?? s.group : CATEGORY_NAMES[category];
      const item: BlockItem = { ...c, type: 'block', role, heading, hint: s ? s.what : pack === 'generic' ? '' : name };
      if (s) out.push(entry(item, s.of ? 3 : s.default ? 1 : 2, [s.name, s.short, s.id], s.words, [s.what, name, heading, 'aws amazon', s.of ?? ''], s.more));
      else if (pack === 'oss') out.push(entry(item, 2, [c.shown.name, c.shown.short, c.technology.product ?? ''], [], [name, generic.short, 'open source']));
      else out.push(entry(item, 0, [name, generic.short, role], SYNONYMS[role] ?? [], ['generic']));
    }
  }
  return out;
}

/** How well an entry matches: 0 is best, null is no match. */
function rank(e: Entry, q: string, flat: string, tokens: string[]): number | null {
  // Every word typed starts a word of the text; a plural also finds the singular ("spot instances").
  const starts = (text: string) => tokens.every((t) => text.includes(` ${t}`) || (t.length > 3 && t.endsWith('s') && text.includes(` ${t.slice(0, -1)}`)));
  if (e.flat.includes(flat)) return 0;                                             // "alb", "Route53", "dynamo db"
  if (e.words.has(flat)) return 1;                                                 // "sso", "graphql", "mongodb"
  if (e.names.some((n) => n.startsWith(q)) || (flat.length > 2 && e.flat.some((n) => n.startsWith(flat)))) return 2;
  if (starts(e.own)) return 3;                                                     // "aurora postgres"
  if (starts(` ${e.about}`)) return 4;                                             // "aws graph", "managed kafka"
  if (flat.length > 3 && e.flat.some((n) => n.includes(flat))) return 5;           // "base" in "database"
  return starts(` ${e.all}`) ? 6 : null;
}

export interface PaletteSection { heading: string; items: PaletteItem[] }

/** What the search shows for `query`: sections with the best match first, or [] when nothing matches. */
export function searchPalette(query: string, keep: (item: PaletteItem) => boolean = () => true): PaletteSection[] {
  const q = norm(query);
  if (!q) return [];
  index ??= build();
  const flat = q.replaceAll(' ', ''), all = q.split(' '), telling = all.filter((t) => !FILLER.has(t)), tokens = telling.length ? telling : all;
  const hits = index.flatMap((e, at) => {
    const r = keep(e.item) ? rank(e, q, flat, tokens) : null;
    return r === null ? [] : [{ item: e.item, score: r * 10 + e.order, at }];
  }).sort((a, b) => a.score - b.score || a.at - b.at);
  const sections = new Map<string, PaletteItem[]>();
  for (const { item } of hits) sections.get(item.heading)?.push(item) ?? sections.set(item.heading, [item]);
  return [...sections].map(([heading, items]) => ({ heading, items }));
}
