import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { Canvas } from '../canvas/Canvas.tsx';
import { reviewBlocks, reviewFlows, reviewFrame, reviewNumber, reviewPath, type ReviewRun } from '../sim/review.ts';
import { isRunCurrent, useSim } from '../sim/store.ts';
import { useEditor } from '../state/store.ts';
import { Icon, Sprite } from '../ui/Icon.tsx';
import { startPresenting, stopPresenting } from './PresentBar.tsx';
import { presentSteps } from './steps.ts';

/** Present what is on screen: the run in Simulate mode, the diagram everywhere else. */
export function present() {
  const { mode, viewOnly } = useEditor.getState();
  if (mode === 'simulate' && !viewOnly) void presentRun();
  else startPresenting();
}

/** Replay the run. With no run of this diagram and scenario yet, run it first; if that fails, the scenario panel says why. */
async function presentRun() {
  const ready = () => {
    const s = useSim.getState();
    return !s.running && !s.labChecking && !!s.result?.ticks.length && isRunCurrent(s, useEditor.getState().diagram);
  };
  const before = useSim.getState();
  if (before.running || before.labChecking) return;
  if (!ready()) await before.run(useEditor.getState().diagram);
  const state = useSim.getState();
  if (!ready() || !state.ran || !state.result || useEditor.getState().mode !== 'simulate') return;
  const { diagram, scenario } = state.ran;
  const initialFlow = state.traceFlow ?? reviewFlows(scenario)[0]?.id ?? '';
  state.play(false);
  useSim.setState({ presentation: { diagram, scenario, result: state.result, initialFlow } });
  startPresenting();
}

export function ReviewPresent({ run }: { run: ReviewRun }) {
  const [at, setAt] = useState(0);
  const [flowId, setFlow] = useState(run.initialFlow);
  const [playing, setPlaying] = useState(false);
  const step = useEditor((s) => s.step);
  const views = useMemo(() => presentSteps(run.diagram), [run.diagram]);
  const flows = useMemo(() => reviewFlows(run.scenario), [run.scenario]);
  const flow = flows.find((item) => item.id === flowId);
  const path = useMemo(() => reviewPath(run.diagram, flow?.edges), [run.diagram, flow]);
  const { tick, metrics, notes } = reviewFrame(run, at, flowId);
  const blocks = reviewBlocks(run, at, path?.nodes);
  const end = run.result.ticks.length - 1;

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setAt((index) => Math.min(index + 1, end)), 1000);
    return () => window.clearInterval(timer);
  }, [playing, end]);
  useEffect(() => {
    if (at >= end) setPlaying(false);
  }, [at, end]);

  const seek = (index: number) => {
    setPlaying(false);
    setAt(Math.max(0, Math.min(end, index)));
  };
  const toggle = () => {
    if (end === 0) return;
    if (at === end) setAt(0);
    setPlaying(!playing);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.target instanceof Element && event.target.closest('button, select, input')) return;
    if (event.key === 'ArrowLeft') seek(at - 1);
    else if (event.key === 'ArrowRight') seek(at + 1);
    else if (event.key === 'Home') seek(0);
    else if (event.key === 'End') seek(end);
    else if (event.key === ' ') toggle();
    else return;
    event.preventDefault();
  };

  return (
    <div className="app app--present app--review" onKeyDown={onKey}>
      <Sprite />
      <div className="canvas-wrap"><Canvas replay={{ diagram: run.diagram, scenario: run.scenario, tick, path }} /></div>
      <section className="review-deck" aria-label="Present simulation">
        <header className="review-header">
          <h1 title={run.scenario.title}>{run.scenario.title}</h1>
          {flows.some((item) => item.id !== '') ? <label className="review-select">Flow
            <select autoFocus className="input select" value={flowId} onChange={(e) => setFlow(e.target.value)}>
              <option value="">All traffic</option>
              {flows.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label> : flow && <span>{flow.name}</span>}
          <label className="review-select">View
            <select className="input select" value={step} onChange={(e) => useEditor.getState().setStep(Number(e.target.value))}>
              {views.map((view, index) => <option key={view.id ?? ''} value={index}>{index === 0 ? 'Overview' : view.title}</option>)}
            </select>
          </label>
          <button className="btn btn--sm" type="button" onClick={stopPresenting}><Icon name="x" />Exit</button>
        </header>
        <div className="review-playback">
          <button className="btn btn--icon" type="button" aria-label="Previous second" disabled={at === 0} onClick={() => seek(at - 1)}><Icon name="arrow" className="flip" /></button>
          <button className="btn btn--sm" type="button" disabled={end === 0} onClick={toggle}><Icon name={playing ? 'pause' : 'play'} />{playing ? 'Pause' : 'Play'}</button>
          <button className="btn btn--icon" type="button" aria-label="Next second" disabled={at === end} onClick={() => seek(at + 1)}><Icon name="arrow" /></button>
          <input type="range" aria-label="Review time" aria-valuetext={`Second ${tick.t} of ${end}`} min={0} max={end} value={at} onChange={(e) => seek(Number(e.target.value))} />
          <span className="mono">{tick.t} / {end} s</span>
        </div>
        <div className="review-readout" data-review-second={tick.t} role="region" aria-label="Recorded outcome" tabIndex={0} aria-live={playing ? 'off' : 'polite'}>
          <p><b>{reviewNumber(metrics.served)} of {reviewNumber(metrics.offered)} req/s served</b> · {metrics.served ? `${reviewNumber(metrics.p95)} ms estimated p95` : 'No served requests'}</p>
          <ul>
            {notes.map((note, i) => <li key={i}>{note}</li>)}
            {blocks.map((block) => <li key={block.id}>{block.text}</li>)}
            {!notes.length && !blocks.length && <li>No new scenario event or notable block state at this second.</li>}
          </ul>
          <small>Indicative results. Block and connection load includes concurrent workloads.</small>
        </div>
      </section>
    </div>
  );
}
