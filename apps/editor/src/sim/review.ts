import type { Diagram, Scenario, SimResult } from '@archboard/engine';
import { describeEvent, stateAt } from './scenario.ts';

export interface ReviewRun {
  diagram: Diagram;
  scenario: Scenario;
  result: SimResult;
  initialFlow: string;
}

export function reviewFlows(scenario: Scenario) {
  if (scenario.workloads) return scenario.workloads.map(({ id, flow }) => ({ id, ...flow }));
  return scenario.flow ? [{ id: '', ...scenario.flow }] : [];
}

export function reviewFrame(run: ReviewRun, index: number, flowId: string) {
  const tick = run.result.ticks[index]!;
  const previous = run.result.ticks[index - 1];
  const metrics = tick.flows?.find((flow) => flow.id === flowId) ?? tick;
  const down = stateAt(run.scenario, tick.t);
  const notes = run.scenario.events.filter((event) => Math.ceil(event.at) === tick.t)
    .map((event) => describeEvent(event, run.diagram));
  for (const edge of down.cut) {
    const note = describeEvent({ type: 'cut', at: tick.t, edge }, run.diagram);
    if (!notes.includes(note)) notes.push(note);
  }
  const previousMetrics = previous?.flows?.find((flow) => flow.id === flowId) ?? previous;
  if (previousMetrics && previousMetrics.offered !== metrics.offered) {
    notes.push(`Offered traffic changed from ${reviewNumber(previousMetrics.offered)} to ${reviewNumber(metrics.offered)} req/s.`);
  }
  if (metrics.offered > metrics.served) {
    notes.push(`${reviewNumber(metrics.offered - metrics.served)} req/s were not served at this second.`);
  }
  return { tick, metrics, notes, down };
}

export function reviewBlocks(run: ReviewRun, index: number, nodeIds?: ReadonlySet<string>) {
  const tick = run.result.ticks[index]!;
  return run.diagram.nodes.flatMap((node) => {
    if (nodeIds && !nodeIds.has(node.id)) return [];
    const state = tick.nodes[node.id];
    if (!state) return [];
    const previous = run.result.ticks[index - 1]?.nodes[node.id];
    const notes: string[] = [];
    if (state.failed) notes.push('Unavailable');
    else if (previous?.failed) notes.push('Available again');
    if (state.queue !== undefined && (state.queue > 0 || (previous?.queue ?? 0) > 0)) {
      const direction = state.queue > (previous?.queue ?? 0) ? ' and growing' : state.queue < (previous?.queue ?? 0) ? ' and draining' : '';
      notes.push(state.queue === 0 ? 'Queue drained' : `${reviewNumber(state.queue)} queued${direction}`);
    }
    const scaling = state.scaling;
    if (scaling && !state.failed) {
      const detail = scaling.mode === 'vertical' ? `${scaling.size}× capacity per instance` : `${scaling.ready} ready`;
      notes.push(scaling.warming ? `${detail}, ${scaling.warming} warming` : detail);
    }
    if (!state.failed && state.util >= 1) notes.push('At capacity');
    return notes.length ? [{ id: node.id, text: `${node.label}: ${notes.join(', ')}` }] : [];
  });
}

export function reviewPath(diagram: Diagram, edgeIds?: readonly string[]) {
  if (!edgeIds) return undefined;
  const edges = new Set(edgeIds);
  const nodes = new Set<string>();
  for (const edge of diagram.edges) {
    if (edges.has(edge.id)) { nodes.add(edge.from); nodes.add(edge.to); }
  }
  return { edges, nodes };
}

export const reviewNumber = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 });
