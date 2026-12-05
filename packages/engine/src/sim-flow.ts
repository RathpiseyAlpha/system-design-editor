import { z } from 'zod';
import type { DEdge, Diagram } from './format.ts';
import { roleInfo } from './roles.ts';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
export const flowSchema = z.object({
  name: z.string().trim().min(1).max(80),
  edges: z.array(id).min(1).max(400),
  background: z.array(id).max(400).default([]),
  shares: z.record(id, z.number().min(0).max(1)).optional(),
  inlineCaches: z.array(id).max(200).optional(),
  after: z.record(id, id).optional(),
  caches: z.array(z.object({ lookup: id, origins: z.array(id).min(1).max(50) }).strict()).max(50).default([]),
  routes: z.array(z.object({ from: id, policy: z.enum(['split', 'failover']), targets: z.array(id).min(1).max(50) }).strict()).max(50).default([]),
}).strict();
export type SimFlow = z.infer<typeof flowSchema>;
export const ROUTER_ROLES = ['load-balancer', 'api-gateway', 'dns', 'service', 'web-app'];
export const canRoute = (role: string) => ROUTER_ROLES.includes(role);
export const isOrigin = (role: string) => role !== 'cache' && roleInfo(role).category === 'database';

export function flowErrors(d: Diagram, flow: SimFlow, sources: string[]): string[] {
  const nodes = new Map(d.nodes.map((n) => [n.id, n]));
  const edges = new Map(d.edges.filter((e) => e.kind !== 'data').map((e) => [e.id, e]));
  const included = new Set(flow.edges);
  const active = flow.edges.flatMap((id) => edges.get(id) ?? []);
  const errors: string[] = [];
  if (included.size !== flow.edges.length) errors.push('Flow connections must be unique.');
  for (const id of included) if (!edges.has(id)) errors.push(`Flow connection "${id}" must carry requests or messages.`);
  const reached = reachable(active, sources);
  for (const e of active) if (!reached.has(e.from)) errors.push(`Flow connection "${e.id}" is unreachable from its sources.`);
  for (const id of sources) if (!active.some((e) => e.from === id)) errors.push(`Flow source "${id}" has no included connection.`);
  const background = new Set(flow.background);
  const used = (id: string) => included.has(id) ? edges.get(id) : undefined;
  for (const id of Object.keys(flow.shares ?? {})) if (!used(id)) errors.push(`A call share can only be set for an included connection ("${id}").`);
  for (const id of flow.inlineCaches ?? []) {
    if (nodes.get(id)?.role !== 'cache' || !active.some((e) => e.from === id && isOrigin(nodes.get(e.to)?.role ?? ''))) {
      errors.push(`Inline cache "${id}" must have an included outgoing database connection.`);
    }
  }
  for (const id of background) {
    const edge = used(id);
    if (!edge || edge.kind !== 'async' || roleInfo(nodes.get(edge.from)?.role ?? '').category === 'messaging') errors.push(`Background connection "${id}" must be an included async call from a non-messaging block.`);
  }
  const callers = new Set<string>();
  for (const binding of flow.caches) {
    const lookup = used(binding.lookup);
    if (!lookup || nodes.get(lookup.to)?.role !== 'cache' || background.has(binding.lookup) || flow.inlineCaches?.includes(lookup.to) || nodes.get(lookup.from)?.role === 'load-balancer') {
      errors.push(`Cache lookup "${binding.lookup}" must be an included call to a Cache.`);
      continue;
    }
    if (callers.has(lookup.from)) errors.push(`Block "${lookup.from}" can have only one cache binding per flow.`);
    callers.add(lookup.from);
    for (const id of binding.origins) {
      const origin = used(id);
      if (!origin || origin.from !== lookup.from || !isOrigin(nodes.get(origin.to)?.role ?? '') || background.has(id)) errors.push(`Cache origin "${id}" must be an included database call from the lookup caller.`);
    }
  }
  for (const route of flow.routes) {
    const block = nodes.get(route.from);
    if (!block || !canRoute(block.role) || callers.has(route.from)) errors.push(`Routing block "${route.from}" must be unique, support routing, and have no cache binding.`);
    callers.add(route.from);
    const outgoing = active.filter((e) => e.from === route.from);
    if (new Set(route.targets).size !== route.targets.length || outgoing.length !== route.targets.length || route.targets.some((id) => used(id)?.from !== route.from || background.has(id))) errors.push(`Routing block "${route.from}" must list all its flow connections once, with no background calls.`);
  }
  for (const [id, prerequisite] of Object.entries(flow.after ?? {})) {
    const edge = used(id), first = used(prerequisite);
    const conflicting = flow.caches.some((binding) => [id, prerequisite].some((x) => binding.lookup === x || binding.origins.includes(x)));
    const role = first ? nodes.get(first.to)?.role ?? '' : '';
    const sourceRole = edge ? nodes.get(edge.from)?.role ?? '' : '';
    if (!edge || !first || edge.from !== first.from || edge.to === first.to || first.kind !== 'request'
      || !isOrigin(role) || active.some((x) => x.from === first.to) || (flow.shares?.[prerequisite] ?? first.sim?.share ?? 1) !== 1
      || background.has(prerequisite) || Object.hasOwn(flow.after!, prerequisite) || conflicting
      || ['load-balancer', 'cdn'].includes(sourceRole) || flow.inlineCaches?.includes(edge.from)
      || roleInfo(sourceRole).category === 'messaging' || flow.routes.some((route) => route.from === edge.from)) {
      errors.push(`Connection "${id}" can wait only for a required terminal database call from the same block, outside routing or cache bindings.`);
    }
  }
  return errors;
}

export function reachable(edges: DEdge[], sources: string[]): Set<string> {
  const reached = new Set(sources);
  const outgoing = new Map<string, string[]>();
  for (const e of edges) outgoing.set(e.from, [...(outgoing.get(e.from) ?? []), e.to]);
  for (const id of reached) for (const next of outgoing.get(id) ?? []) reached.add(next);
  return reached;
}
