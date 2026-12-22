// Icon packs: what each pack shows for a neutral role (SPEC section 5). Data comes from design/icons/manifest.json, written by
// tools/fetch_icons.py. Icon files are found at build time; a missing file (the AWS icons in a fresh clone or in CI) simply
// falls back to the generic line icon, so the editor never depends on them.
import { roleInfo, ZONE_KINDS, type DNode, type Technology, type ZoneKind } from '@archboard/engine';
import manifest from '../../../../design/icons/manifest.json';
import type { LineIcon } from '../ui/sprite.ts';
import { isPack, type PackId } from './packIds.ts';

export { isPack, PACKS, type PackId } from './packIds.ts';

interface AwsProduct { name: string; short: string; icon: string }
/** An AWS service, or a part of one (`of` names the service), from tools/aws_catalog.txt. */
export interface AwsService {
  id: string; name: string; short: string; role: string; group: string; what: string;
  /** Search words written by hand, and the names of its smaller parts (they rank lower). */
  words: string[]; more?: string[];
  icon: string | null; of?: string; default?: boolean;
}
interface OssProduct { id: string; name: string; short: string; licence: string; icon: string | null }
const AWS = manifest.packs.aws as unknown as { products: Record<string, AwsProduct>; groups: Record<string, { icon: string }>; zone_names: Record<string, string>; group_names: Record<string, string>; services: AwsService[] };
const OSS = manifest.packs.oss as unknown as { products: Record<string, OssProduct[]> };

/** Every AWS service and part, in catalog order; `products` holds the one a plain "aws" means for each role. */
export const AWS_SERVICES = AWS.services;
export const AWS_GROUP_NAMES = AWS.group_names;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const AWS_BY_ID = new Map<string, AwsService>([
  ...AWS_SERVICES.map((s) => [slug(s.short), s] as const).reverse(), // "aws:kms" typed by hand works too
  ...AWS_SERVICES.map((s) => [s.id, s] as const),
]);
export const awsService = (id: string | undefined): AwsService | undefined => (id ? AWS_BY_ID.get(id.toLowerCase()) : undefined);

const FILES = import.meta.glob('../../../../design/icons/**/*.svg', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const iconUrl = (rel: string | null | undefined): string | null => (rel ? FILES[`../../../../design/icons/${rel}`] ?? null : null);

/** The generic pack's line icon and short label for each role. */
export const LINE: Record<string, LineIcon> = {
  client: 'users', mobile: 'phone', device: 'chip', external: 'plug', 'web-app': 'window', service: 'cube', job: 'clock', dns: 'globe', cdn: 'radio',
  'load-balancer': 'balance', 'api-gateway': 'gate', waf: 'shield', nat: 'route', 'network-gateway': 'split', vm: 'server', autoscaling: 'scale', containers: 'layers', kubernetes: 'wheel',
  function: 'fn', 'object-storage': 'bucket', 'block-storage': 'disk', 'file-storage': 'folder', 'relational-db': 'db', 'nosql-db': 'db', cache: 'bolt',
  search: 'search', warehouse: 'db', queue: 'queue', pubsub: 'radio', stream: 'wave', monitoring: 'chart', logs: 'note', identity: 'key', secrets: 'lock',
  registry: 'layers', custom: 'cube',
};
const SHORT: Record<string, string> = {
  client: 'Users', mobile: 'Mobile app', device: 'Device', external: 'External', 'web-app': 'Front end', service: 'Service', job: 'Batch job', dns: 'DNS', cdn: 'CDN',
  'load-balancer': 'Load balancer', 'api-gateway': 'API gateway', waf: 'Firewall', nat: 'NAT', 'network-gateway': 'Net gateway', vm: 'VM', autoscaling: 'Autoscaling', containers: 'Containers',
  kubernetes: 'Cluster', function: 'Function', 'object-storage': 'Object store', 'block-storage': 'Block store', 'file-storage': 'File store', 'relational-db': 'SQL database',
  'nosql-db': 'NoSQL', cache: 'Cache', search: 'Search', warehouse: 'Warehouse', queue: 'Queue', pubsub: 'Pub/sub', stream: 'Stream', monitoring: 'Metrics', logs: 'Logs',
  identity: 'Identity', secrets: 'Secrets', registry: 'Registry', custom: 'Custom',
};

export interface Shown {
  name: string;
  short: string;
  icon: string | null;
  kind: 'aws' | 'logo' | 'line';
  line: LineIcon;
  licence?: string;
  /** What the product is, in a few words (AWS catalog). */
  what?: string;
}

/** What `pack` shows for `role`; `product` may pick one of a pack's products ({ oss: 'mysql' }, { aws: 'aurora' }). */
export function show(role: string, pack: PackId, product?: Record<string, string>, icon?: string): Shown {
  const line = (icon as LineIcon) || LINE[role] || 'cube';
  const generic: Shown = { name: roleInfo(role).name, short: SHORT[role] ?? roleInfo(role).name, icon: null, kind: 'line', line };
  if (pack === 'aws') {
    // A named service is shown whatever the block's role is; without a name, the role's own product.
    const service = awsService(product?.aws), p = service ?? AWS.products[role];
    if (!p) return generic;
    const url = iconUrl(p.icon);
    return { name: p.name, short: p.short, icon: url, kind: url ? 'aws' : 'line', line, ...(service ? { what: service.what } : {}) };
  }
  if (pack === 'oss') {
    const list = OSS.products[role] ?? [];
    const p = list.find((x) => x.id === product?.oss) ?? list[0];
    if (!p) return generic;
    const url = iconUrl(p.icon);
    return { name: p.name, short: p.short, icon: url, kind: url ? 'logo' : 'line', line, licence: p.licence };
  }
  return generic;
}

/** The name a pack gives a zone kind, and its group icon when the pack has one. */
export function zoneLabel(kind: ZoneKind, access: string | undefined, pack: PackId, technology?: Technology): { kind: string; icon: string | null } {
  if (technology) pack = technology.pack === 'aws' ? 'aws' : 'generic';
  if (technology?.pack === 'custom') return { kind: technology.product!, icon: null };
  if (kind === 'subnet') return { kind: `${access ?? 'private'} subnet`, icon: pack === 'aws' ? iconUrl(AWS.groups[`subnet-${access ?? 'private'}`]?.icon) : null };
  const name = pack === 'aws' ? AWS.zone_names[kind] ?? ZONE_KINDS[kind] : ZONE_KINDS[kind];
  return { kind: name, icon: pack === 'aws' ? iconUrl(AWS.groups[kind]?.icon) : null };
}

/** The open-source products a role can be shown as (empty when the pack has none). */
export function ossProducts(role: string): { id: string; name: string; licence: string }[] {
  return (OSS.products[role] ?? []).map(({ id, name, licence }) => ({ id, name, licence }));
}

export interface TechnologyChoice { key: string; technology: Technology; shown: Shown; service?: AwsService }
/** The picker and search share the same catalog. No diagram-wide pack is required. */
export function technologyChoices(role: string): TechnologyChoice[] {
  return [
    { key: 'generic', technology: { pack: 'generic' as const }, shown: show(role, 'generic') },
    // The role's own AWS product first (saved as a plain "aws"), then the other services and parts that play this role.
    ...AWS_SERVICES.filter((s) => s.role === role).sort((a, b) => Number(!!b.default) - Number(!!a.default)).map((s) => (
      { key: s.default ? 'aws' : `aws:${s.id}`, technology: { pack: 'aws' as const, ...(s.default ? {} : { product: s.id }) }, shown: show(role, 'aws', { aws: s.id }), service: s })),
    ...(OSS.products[role] ?? []).map((p) => ({ key: `oss:${p.id}`, technology: { pack: 'oss' as const, product: p.id }, shown: show(role, 'oss', { oss: p.id }) })),
  ];
}

/** Legacy show/product fields are a fallback only; explicit choices always win. */
export function nodeTechnology(n: DNode, fallback: PackId = 'generic'): Technology {
  if (n.technology) return n.technology;
  if (fallback === 'aws' && !AWS.products[n.role]) return { pack: 'generic' };
  if (fallback === 'oss') {
    const product = n.product?.oss ?? OSS.products[n.role]?.[0]?.id;
    return product ? { pack: 'oss', product } : { pack: 'generic' };
  }
  return { pack: fallback };
}
/** The key of a technology in the list of `role` (technologyChoices). */
export function technologyKey(t: Technology, role: string): string {
  if (t.pack === 'oss') return `oss:${t.product ?? ''}`;
  if (t.pack !== 'aws' || !t.product) return t.pack;
  const s = awsService(t.product);
  return s?.default && s.role === role ? 'aws' : `aws:${s?.id ?? t.product}`;
}

export function showNode(n: DNode, fallback: PackId = 'generic'): Shown {
  const t = nodeTechnology(n, fallback), base = show(n.role, 'generic', n.product, n.icon);
  if (t.pack === 'custom' || !isPack(t.pack)) return { ...base, name: t.product ?? t.pack, short: t.product ?? t.pack };
  if (t.pack === 'oss' && t.product && !OSS.products[n.role]?.some((p) => p.id === t.product)) return { ...base, name: t.product, short: t.product };
  if (t.pack === 'aws' && t.product) {
    // A service this version does not know (a newer file, a typing mistake) keeps its own name: never another service's.
    return awsService(t.product) ? show(n.role, 'aws', { aws: t.product }, n.icon) : { ...base, name: t.product, short: t.product };
  }
  return show(n.role, t.pack, t.pack === 'oss' ? { ...n.product, oss: t.product ?? n.product?.oss ?? '' } : n.product, n.icon);
}
