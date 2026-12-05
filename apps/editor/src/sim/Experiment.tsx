import { inspectSimulation, type Diagram, type Scenario, type SimResult } from '@archboard/engine';
import { Fragment, useState } from 'react';
import { usd } from './ResourceControls.tsx';
import { reviewFlows } from './review.ts';

export interface Experiment {
  diagram: Diagram;
  scenario: Scenario;
  engine: SimResult['engine'];
  summary: SimResult['summary'];
  timeline: Pick<SimResult['ticks'][number], 't' | 'offered' | 'served' | 'p95' | 'errorRate'>[];
}

export function experiment(diagram: Diagram, scenario: Scenario, result: SimResult): Experiment {
  return {
    diagram, scenario, engine: result.engine, summary: result.summary,
    timeline: result.ticks.map(({ t, offered, served, p95, errorRate }) => ({ t, offered, served, p95, errorRate })),
  };
}

function save(current: Experiment, baseline: Experiment | null) {
  const report = {
    format: 'archboard-experiment', version: 1,
    current: { ...current, preflight: inspectSimulation(current.diagram, current.scenario) },
    baseline: baseline ? { ...baseline, preflight: inspectSimulation(baseline.diagram, baseline.scenario) } : null,
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: 'archboard-experiment.json' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function comparisonRows(current: Experiment['summary'], baseline: Experiment | null): [string, string][] {
  if (!baseline) return [];
  const delta = (value: number) => `${value > 0 ? '+' : ''}${Math.round(value * 100) / 100}`;
  const beforeCost = baseline.summary.cost, currentCost = current.cost;
  const covered = (cost: typeof currentCost) => [
    ...(cost?.nodes.map((row) => `compute:${row.node}`) ?? []),
    ...(cost?.usage?.nodes.flatMap((row) => [
      ...(row.storage ? [`storage:${row.node}`] : []), ...(row.egress ? [`transfer:${row.node}`] : []), ...(row.cpu ? [`cpu:${row.node}`] : []),
    ]) ?? []),
  ];
  const beforeCoverage = covered(beforeCost), currentCoverage = covered(currentCost);
  const comparableCost = JSON.stringify(beforeCoverage) === JSON.stringify(currentCoverage);
  const verdict = { handles: 'Handles it', breaks: 'Breaks', inconclusive: 'Inconclusive' };
  const rows: [string, string][] = [
    ['Verdict', `${verdict[baseline.summary.verdict]} → ${verdict[current.verdict]}`],
    ['Request error rate', baseline.summary.offered && current.offered ? `${delta((current.errorRate - baseline.summary.errorRate) * 100)} pp` : 'No active load in one run'],
    ['Estimated p95', baseline.summary.served && current.served ? `${delta(current.p95 - baseline.summary.p95)} ms` : 'No served requests in one run'],
    ['Longest outage', `${delta((current.longestOutage?.duration ?? 0) - (baseline.summary.longestOutage?.duration ?? 0))} s`],
    ['Delivery failures', `${delta(current.queueFailures - baseline.summary.queueFailures)} jobs`],
    ['Optional background failures', `${delta(current.backgroundFailures - baseline.summary.backgroundFailures)} calls`],
  ];
  if (beforeCoverage.length || currentCoverage.length) {
    rows.push(['Resource cost / mo', comparableCost && beforeCost && currentCost
      ? `${usd(beforeCost.monthlyUsd)} → ${usd(currentCost.monthlyUsd)}` : 'Priced items differ']);
  }
  return rows;
}

export function ExperimentComparison({ diagram, scenario, result, flow, baseline, setBaseline }: {
  diagram: Diagram; scenario: Scenario; result: SimResult; flow?: string;
  baseline: Experiment | null; setBaseline: (baseline: Experiment | null) => void;
}) {
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState(false);
  const flows = reviewFlows(scenario);
  const initialFlow = flow ?? flows[0]?.id ?? '';
  const flowName = flows.find((item) => item.id === initialFlow)?.name ?? 'All traffic';
  const rows = comparisonRows(result.summary, baseline);
  const exportReview = async () => {
    setError(false);
    setExporting(true);
    try {
      const { downloadReview } = await import('./reviewExport.ts');
      downloadReview({ diagram, scenario, result, initialFlow }, baseline, rows);
    } catch {
      setError(true);
    } finally {
      setExporting(false);
    }
  };
  return <details className="scn scn-details experiment">
    <summary>Compare and export</summary>
    {baseline && <>
      <small>Baseline · {baseline.scenario.title}</small>
      <small>Current · {scenario.title}</small>
      <dl>
        {rows.map(([label, value]) => <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}
      </dl>
    </>}
    <div className="row experiment-actions">
      <button className="btn btn--sm" type="button" onClick={() => setBaseline(experiment(diagram, scenario, result))}>{baseline ? 'Replace baseline' : 'Pin baseline'}</button>
      {baseline && <button className="btn btn--sm" type="button" onClick={() => setBaseline(null)}>Clear baseline</button>}
      <button className="btn btn--sm" type="button" onClick={() => save(experiment(diagram, scenario, result), baseline)}>Export report</button>
    </div>
    <details className="scn-details review-export">
      <summary>Export HTML review</summary>
      <p>Includes the diagram, {flowName} playback, scenario inputs{baseline ? ', and the pinned baseline' : ''}. Diagram notes are excluded.</p>
      <button className="btn btn--sm" type="button" onClick={() => void exportReview()} disabled={exporting}>{exporting ? 'Preparing review…' : 'Download HTML review'}</button>
      {error && <p role="alert">The HTML review could not be exported. Try downloading again.</p>}
    </details>
  </details>;
}
