import { inspectSimulation, roleInfo, type Diagram } from '@archboard/engine';
import tokens from '../../../../design/tokens.css?raw';
import look from '../../../../design/looks/stress-lab.css?raw'; // the default look (decision 62)
import styles from './reviewFile.css?raw';
import player from './reviewFile.js?raw';
import { bounds, f, projectionOf, route } from '../canvas/geometry.ts';
import { showNode } from '../catalog/packs.ts';
import type { Experiment } from './Experiment.tsx';
import { reviewBlocks, reviewFlows, reviewFrame, reviewNumber, reviewPath, type ReviewRun } from './review.ts';

const escapeText = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function publicDiagram(diagram: Diagram): Diagram {
  return { ...diagram, notes: undefined, nodes: diagram.nodes.map((node) => ({ ...node, notes: undefined })) };
}

function diagramSvg(diagram: Diagram, path?: ReturnType<typeof reviewPath>) {
  const projection = projectionOf(true);
  const view = bounds(diagram, projection);
  const margin = 28;
  const byId = new Map(diagram.nodes.map((node) => [node.id, node]));
  const zones = diagram.zones.map((zone) => {
    const [x, y] = projection.P(zone.x, zone.y);
    const [right, bottom] = projection.P(zone.x + zone.w, zone.y + zone.h);
    return `<g data-zone="${zone.id}"><rect class="zone-frame" x="${f(x)}" y="${f(y)}" width="${f(right - x)}" height="${f(bottom - y)}" rx="8"/><text class="zone-name" x="${f(x + 8)}" y="${f(y + 17)}">${escapeText(zone.label)}</text></g>`;
  });
  const wires = diagram.edges.map((edge) => {
    const points = route(byId.get(edge.from)!, byId.get(edge.to)!, diagram.nodes)
      .map(([x, y]) => projection.P(x, y).map(f).join(',')).join(' ');
    const focused = !path || path.edges.has(edge.id);
    return `<polyline data-wire="${edge.id}" class="wire ${edge.kind}${focused ? ' focused' : ''}" points="${points}" marker-end="url(#arrow)"><title></title></polyline>`;
  });
  const nodes = diagram.nodes.map((node) => {
    const [x, y] = projection.P(node.x, node.y);
    const focused = !path || path.nodes.has(node.id);
    const type = node.technology?.product ? showNode(node).name : roleInfo(node.role).name;
    return `<g data-block="${node.id}" class="block${focused ? ' focused' : ''}" transform="translate(${f(x)} ${f(y)})">
      <title>${escapeText(`${node.label} (${type})`)}</title>
      <rect class="block-frame" x="-31" y="-20" width="62" height="40" rx="6"/>
      <text x="0" y="4" class="block-status"></text>
      <text x="0" y="35" class="block-name">${escapeText(node.label.length > 24 ? `${node.label.slice(0, 22)}…` : node.label)}</text>
    </g>`;
  });
  return `<svg viewBox="${view.x0 - margin} ${view.y0 - margin} ${view.w + 2 * margin} ${view.h + 2 * margin}" role="img" aria-label="${escapeText(diagram.title)} architecture">
    <defs><marker id="arrow" viewBox="0 0 7 7" refX="7" refY="3.5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L7 3.5 L0 7z" fill="var(--muted)"/></marker></defs>
    ${zones.join('')}${wires.join('')}${nodes.join('')}
  </svg>`;
}

export function buildReviewHtml(run: ReviewRun, baseline: Experiment | null, comparison: [string, string][]) {
  const diagram = publicDiagram(run.diagram);
  const flow = reviewFlows(run.scenario).find((item) => item.id === run.initialFlow);
  const path = reviewPath(diagram, flow?.edges);
  const frames = run.result.ticks.map((_, index) => {
    const { tick, metrics, notes, down } = reviewFrame(run, index, run.initialFlow);
    return {
      t: tick.t, offered: metrics.offered, served: metrics.served, p95: metrics.p95,
      notes: [...notes, ...reviewBlocks(run, index, path?.nodes).map((block) => block.text)],
      // These arrays follow the fixed diagram element order in the SVG.
      nodes: diagram.nodes.map(({ id }) => {
        const state = tick.nodes[id];
        if (!state) return null;
        return [state.failed, state.util, state.scaling?.ready ?? null, state.scaling?.warming ?? null,
          state.scaling?.mode === 'vertical' ? state.scaling.size : null, state.queue ?? null];
      }),
      edges: diagram.edges.map((edge) => down.cut.has(edge.id) || tick.nodes[edge.to]?.failed ? -1 : tick.edges[edge.id] ?? 0),
      zones: [...down.zones],
    };
  });
  const assumptions = inspectSimulation(diagram, run.scenario).warnings;
  const snapshot = {
    version: 1, diagram, scenario: run.scenario, engine: run.result.engine, flow: run.initialFlow,
    assumptions, frames, comparison,
    baseline: baseline ? { ...baseline, diagram: publicDiagram(baseline.diagram) } : null,
    summary: run.result.summary,
  };
  const json = JSON.stringify(snapshot).replaceAll('<', '\\u003c');
  const facts = [
    ['Engine', run.result.engine],
    ['Baseline', baseline?.scenario.title ?? 'No baseline pinned'],
    ['Verdict', { handles: 'Handles it', breaks: 'Breaks', inconclusive: 'Inconclusive' }[run.result.summary.verdict]],
    ['Requests served', `${reviewNumber(run.result.summary.served)} of ${reviewNumber(run.result.summary.offered)}`],
  ];
  const cost = run.result.summary.cost;
  if (cost) facts.push(['Estimated resource cost / mo', cost.monthlyUsd.toLocaleString('en-US', { style: 'currency', currency: 'USD' })]);
  return `<!doctype html>
<html lang="en" data-look="stress-lab"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escapeText(run.scenario.title)} · Archboard review</title><style>${tokens}\n${look}\n${styles}</style></head>
<body><main>
  <header><div><h1>${escapeText(run.scenario.title)}</h1><p>${escapeText(diagram.title)} · ${escapeText(flow?.name ?? 'All traffic')}</p></div><span>Archboard review</span></header>
  <section class="play" aria-label="Recorded simulation">
    <figure>${diagramSvg(diagram, path)}<figcaption>Focused path highlighted. Block and connection load includes concurrent workloads.</figcaption></figure>
    <div class="controls">
      <button id="previous" aria-label="Previous second">←</button>
      <button id="play">Play</button>
      <button id="next" aria-label="Next second">→</button>
      <input id="time" type="range" min="0" max="${Math.max(0, frames.length - 1)}" value="0" aria-label="Review time">
      <output id="clock" for="time"></output>
    </div>
    <div class="readout" aria-live="polite"><strong id="metrics"></strong><ul id="notes"></ul></div>
  </section>
  <section class="findings" aria-labelledby="results-title"><h2 id="results-title">Run results</h2><dl>
    ${facts.map(([label, value]) => `<dt>${escapeText(label!)}</dt><dd>${escapeText(value!)}</dd>`).join('')}
  </dl>${comparison.length ? `<h2>Baseline comparison</h2><dl id="comparison">
    ${comparison.map(([label, value]) => `<dt>${escapeText(label)}</dt><dd>${escapeText(value)}</dd>`).join('')}
  </dl>` : ''}<p>Modeled estimates. Cost comparisons cover the configured price inputs.</p></section>
  <details><summary>Scenario inputs and assumptions</summary>
    <ul>${assumptions.map((text) => `<li>${escapeText(text)}</li>`).join('')}</ul>
    <pre>${escapeText(JSON.stringify(run.scenario, null, 2))}</pre></details>
</main>
<script id="review-data" type="application/json">${json}</script>
<script>${player}</script></body></html>`;
}

export function downloadReview(run: ReviewRun, baseline: Experiment | null, comparison: [string, string][]) {
  const url = URL.createObjectURL(new Blob([buildReviewHtml(run, baseline, comparison)], { type: 'text/html;charset=utf-8' }));
  const title = run.scenario.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'architecture';
  Object.assign(document.createElement('a'), { href: url, download: `${title}-review.html` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
