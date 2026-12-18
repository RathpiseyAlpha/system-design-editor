import { useMemo } from 'react';
import { reservedInstances } from '@archboard/engine';
import { useSim } from '../sim/store.ts';
import { useEditor } from '../state/store.ts';
import { block } from '../notes/MarkdownView.tsx';
import { parseMarkdown } from '../notes/markdown.ts';
import { Icon } from '../ui/Icon.tsx';

const lockLabels = { capacity: 'capacity', latency: 'latency', hitRate: 'cache hit rate' };

export function LabPanel({ readOnly = false }: { readOnly?: boolean }) {
  const lab = useSim((state) => state.lab);
  const scenario = useSim((state) => state.labScenarioId);
  const checked = useSim((state) => state.labChecked);
  const busy = useSim((state) => state.labChecking);
  const running = useSim((state) => state.running || state.tracing);
  const errors = useSim((state) => state.errors);
  const diagram = useEditor((state) => state.diagram);
  const brief = useMemo(() => parseMarkdown(lab?.brief ?? ''), [lab]);
  if (!lab) return null;
  const count = reservedInstances(diagram);
  const max = lab.checks.reduce((sum, check) => sum + check.points, 0);
  const rows = new Map(checked?.result.results.map((row) => [row.id, row]));
  return <aside className="learn-panel lab-panel" aria-label="Simulation lab">
    <div className="learn-head"><h2>{lab.title}</h2></div>
    <div className="learn-brief notes-view">{brief.map(block)}</div>
    <div className="lab-budget">
      <span>Reserved instances</span><b className={count > lab.budget.instances ? 'bad' : undefined}>{count} / {lab.budget.instances}</b>
      {lab.locked.length > 0 && <small>Locked to role defaults: {lab.locked.map((key) => lockLabels[key]).join(', ')}.</small>}
    </div>
    {!readOnly && <label className="field lab-select">Scenario
      <select className="input select" value={scenario} disabled={busy} onChange={(event) => useSim.getState().selectLabScenario(event.target.value)}>
        {lab.scenarios.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select>
    </label>}
    <div className="score">
      <span><span className="score-when">Practice score</span><b aria-live="polite">{checked?.result.score ?? '–'} / {max}</b></span>
      <button className="btn btn--sm" type="button" disabled={running || busy} onClick={() => void useSim.getState().checkLab(diagram)}>
        <Icon name="check" />{busy ? 'Checking…' : 'Check all'}
      </button>
    </div>
    {checked && checked.diagram !== diagram && <p className="learn-stale" role="status">The diagram changed. Check all again to update the score.</p>}
    {(errors ?? checked?.result.errors)?.length ? <ul className="scn-errors lab-errors" role="alert">
      {(errors ?? checked?.result.errors)?.map((message, i) => <li key={i}>{message}</li>)}
    </ul> : null}
    <ul className="rules" aria-label="Lab checks">
      {lab.checks.map((check) => {
        const row = rows.get(check.id);
        return <li key={check.id} className={row && !row.pass ? 'fail' : undefined}>
          <span className={row ? `chip chip--${row.pass ? 'ok' : 'warn'}` : 'chip'}>
            {row ? <><Icon name={row.pass ? 'check' : 'alert'} />{row.pass ? 'Met' : 'Not met'}</> : `${check.points} pt`}
          </span>
          <span>{check.text}{row && <small>{row.message}</small>}</span>
        </li>;
      })}
    </ul>
    <p className="learn-note">Practice checks use the fixed lab scenarios. Official scores come from the checker service.</p>
  </aside>;
}
