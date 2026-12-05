import type { Diagram, TraceStep } from '@archboard/engine';
import { nodeTechnology, showNode, type PackId } from '../catalog/packs.ts';

/** Product names are presentation only; the engine traces roles and IDs. */
export function describeTrace(step: TraceStep, d: Diagram, pack: PackId): string {
  const name = (id?: string) => {
    const n = d.nodes.find((x) => x.id === id);
    if (!n) return id ?? 'the request';
    const product = showNode(n, pack).short;
    return nodeTechnology(n, pack).pack === 'generic' || n.label === product ? n.label : `${n.label} (${product})`;
  };
  const who = name(step.node);
  switch (step.kind) {
    case 'start': return `${who} sends one request at this paused second.`;
    case 'call': return `${name(step.from)} calls ${who}.`;
    case 'balance': return `${who} routes to an available target.${step.skipped?.length ? ` Other targets: ${step.skipped.map(name).join(', ')}.` : ''}`;
    case 'background': return step.served
      ? `${name(step.from)} dispatches work to ${who} in the background. The request continues independently.`
      : `Background work for ${who} fails. The request continues independently.`;
    case 'down': return `${who} is switched off, or its zone is down. This branch fails.`;
    case 'cut': return `The connection from ${name(step.from)} to ${who} is cut. This branch cannot continue.`;
    case 'timeout': return `${name(step.from)} stops waiting for ${who} when the response deadline expires.`;
    case 'rejected': return `${who} rejects this request. Check its rate limit, available capacity and queue space.`;
    case 'hit': return `${who} answers from its cache. The request does not need the origin or paired database.`;
    case 'miss': return `${who} does not answer from cache. The request continues to the origin or paired database.`;
    case 'skip': return `This request skips the optional call from ${name(step.from)} to ${who}, using the connection's share.`;
    case 'prerequisite': return `${name(step.prerequisite)} did not succeed, so ${name(step.from)} does not call ${who}.`;
    case 'queued': return `${who} accepts the message. Its consumers process it separately; this request does not wait for them.`;
    case 'dead-end': return `${who} has no ${step.skipped?.length ? 'healthy ' : ''}outgoing path for this request.`;
    case 'complete': return step.served ? 'The request succeeds. Every required branch was handled.' : 'The request fails. At least one required branch could not be handled.';
  }
}
