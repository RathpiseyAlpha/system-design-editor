// Simulate mode's panels (design page, Screen E): the scenario on the left, the run bar under the canvas, the results on
// the right, and a selected block's capacity settings above the results. Every number shown comes from the engine's run.
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { calibratedCapacity, defaultsFor, roleInfo, supportsHourlyPrice, type CpuCreditCostTick, type DEdge, type DNode, type Diagram, type NodeSim, type SimResult } from '@archboard/engine';
import { useEditor } from '../state/store.ts';
import { Icon } from '../ui/Icon.tsx';
import { isRunCurrent, useSim, type Speed } from './store.ts';
import { clock, describeEvent, parseClock, targets, type ScenarioConfig } from './scenario.ts';
import { describeTrace } from './trace.ts';
import { TechnologyPicker } from '../ui/TechnologyPicker.tsx';
import { presentRun } from '../present/ReviewPresent.tsx';
import { FlowControls } from './FlowControls.tsx';
import { ExperimentComparison } from './Experiment.tsx';
import { ResourceControls, ResourceCosts, UsageCostControls } from './ResourceControls.tsx';

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;

// ---------------------------------------------------------------- small fields

function Num({ label, value, onChange, min = 0, max = 1_000_000, step = 1, width = 70 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; width?: number }) {
  return <input className="input" type="number" aria-label={label} value={value} min={min} max={max} step={step} style={{ width }}
    onChange={(e) => { const v = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(v) && v >= min && v <= max) onChange(v); }} />;
}
function Time({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return <input className="input" aria-label={label} defaultValue={clock(value)} key={value} style={{ width: 56 }}
    onBlur={(e) => { const v = parseClock(e.target.value); if (v !== null && v <= 3600) onChange(v); else e.target.value = clock(value); }}
    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
}
function Pick({ label, value, options, onChange }: { label: string; value: string; options: { id: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <select className="input select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{options.length ? 'Pick…' : 'None in the diagram'}</option>
      {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );
}

function Preset({ title, desc, on, toggle, children }: { title: string; desc: string; on: boolean; toggle: (on: boolean) => void; children?: ReactNode }) {
  return (
    <div className={`scn${on ? ' on' : ''}`}>
      <label className="scn-pick"><input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} /><b>{title}</b></label>
      <small>{desc}</small>
      {on && children && <span className="fields">{children}</span>}
    </div>
  );
}

function Recovery({ name, at, end, value, onChange }: { name: string; at: number; end: number; value?: number; onChange: (v: number | undefined) => void }) {
  return <span className="recovery">
    <label><input type="checkbox" aria-label={`${name} recovery`} checked={value !== undefined}
      onChange={(e) => onChange(e.target.checked ? Math.min(end - 1, at + 60) : undefined)} />Recover</label>
    {value !== undefined && <>at <Time label={`${name} recovery at`} value={value} onChange={onChange} /></>}
  </span>;
}

// ---------------------------------------------------------------- scenario

export function ScenarioPanel() {
  const d = useEditor((s) => s.diagram);
  const { config: c, custom, errors } = useSim();
  const set = useSim((s) => s.setConfig);
  const t = targets(d);
  const up = <K extends keyof ScenarioConfig>(k: K, patch: Partial<ScenarioConfig[K]>) => set((cfg) => ({ ...cfg, [k]: { ...(cfg[k] as object), ...patch } }));
  const recovery = (key: 'spike' | 'blockFail' | 'zoneDown' | 'regionDown' | 'slowDb' | 'cacheMiss' | 'backlog' | 'linkCut', name: string) =>
    <Recovery name={name} at={c[key].at} end={c.duration} value={c[key].recoverAt} onChange={(recoverAt) => up(key, { recoverAt })} />;
  const opt = (xs: { id: string; label: string }[]) => xs.map((x) => ({ id: x.id, label: x.label }));
  const edgeOpts = t.edges.map((e) => ({ id: e.id, label: `${d.nodes.find((n) => n.id === e.from)?.label ?? e.from} > ${d.nodes.find((n) => n.id === e.to)?.label ?? e.to}` }));
  return (
    <aside className="side side--scn" aria-label="Scenario">
      <div className="panel-head">
        <h3>Scenario</h3>
        <span className="dur">Length {custom ? clock(custom.duration) : <Time label="Scenario length" value={c.duration} onChange={(v) => set((cfg) => ({ ...cfg, duration: Math.max(10, v) }))} />}</span>
      </div>
      <FlowControls diagram={d} />
      {custom ? (
        <div className="scn-file">
          <p>From a file: <b>{custom.title}</b>, {clock(custom.duration)}, {custom.events.length} events.</p>
          <button className="btn btn--sm" type="button" onClick={() => useSim.getState().setCustom(null)}>Use the presets</button>
        </div>
      ) : (
        <div className="scn-list">
          <Preset title="Steady load" desc="Requests per second per source, unless overridden in Flows and traffic" on={c.steady.on} toggle={(on) => set((cfg) => ({ ...cfg, steady: { ...cfg.steady, on }, spike: { ...cfg.spike, on: on ? false : cfg.spike.on } }))}>
            <Num label="Requests per second" value={c.steady.rps} onChange={(rps) => up('steady', { rps })} />req/s
          </Preset>
          <Preset title="Traffic spike" desc="Load jumps; recovery returns to the starting load" on={c.spike.on} toggle={(on) => set((cfg) => ({ ...cfg, spike: { ...cfg.spike, on }, steady: { ...cfg.steady, on: on ? false : cfg.steady.on } }))}>
            <Num label="From requests per second" value={c.spike.from} onChange={(from) => up('spike', { from })} />to
            <Num label="To requests per second" value={c.spike.to} onChange={(to) => up('spike', { to })} />req/s at
            <Time label="Spike at" value={c.spike.at} onChange={(at) => up('spike', { at })} />
            {recovery('spike', 'Spike')}
          </Preset>
          <Preset title="Block fails" desc="One block switches off" on={c.blockFail.on} toggle={(on) => up('blockFail', { on })}>
            <Pick label="Block" value={c.blockFail.node} options={opt(t.blocks)} onChange={(node) => up('blockFail', { node })} />at
            <Time label="Fails at" value={c.blockFail.at} onChange={(at) => up('blockFail', { at })} />
            {recovery('blockFail', 'Block')}
          </Preset>
          <Preset title="Zone goes down" desc="Every block inside it switches off" on={c.zoneDown.on} toggle={(on) => up('zoneDown', { on })}>
            <Pick label="Zone" value={c.zoneDown.zone} options={opt(t.zones)} onChange={(zone) => up('zoneDown', { zone })} />at
            <Time label="Down at" value={c.zoneDown.at} onChange={(at) => up('zoneDown', { at })} />
            {recovery('zoneDown', 'Zone')}
          </Preset>
          <Preset title="Region goes down" desc="A whole region switches off" on={c.regionDown.on} toggle={(on) => up('regionDown', { on })}>
            <Pick label="Region" value={c.regionDown.zone} options={opt(t.regions)} onChange={(zone) => up('regionDown', { zone })} />at
            <Time label="Region down at" value={c.regionDown.at} onChange={(at) => up('regionDown', { at })} />
            {recovery('regionDown', 'Region')}
          </Preset>
          <Preset title="Slow database" desc="Slower and less capacity" on={c.slowDb.on} toggle={(on) => up('slowDb', { on })}>
            <Pick label="Database" value={c.slowDb.node} options={opt(t.databases)} onChange={(node) => up('slowDb', { node })} />
            <Num label="Latency factor" value={c.slowDb.latency} min={0.1} max={100} step={0.5} width={56} onChange={(latency) => up('slowDb', { latency })} />× slower,
            <Num label="Capacity factor" value={c.slowDb.capacity} min={0} max={1} step={0.1} width={56} onChange={(capacity) => up('slowDb', { capacity })} />× capacity at
            <Time label="Slow from" value={c.slowDb.at} onChange={(at) => up('slowDb', { at })} />
            {recovery('slowDb', 'Database')}
          </Preset>
          <Preset title="Cache misses" desc="Hit rate drops" on={c.cacheMiss.on} toggle={(on) => up('cacheMiss', { on })}>
            <Pick label="Cache" value={c.cacheMiss.node} options={opt(t.caches)} onChange={(node) => up('cacheMiss', { node })} />hit rate
            <Num label="Hit rate" value={c.cacheMiss.value} min={0} max={1} step={0.1} width={56} onChange={(value) => up('cacheMiss', { value })} />at
            <Time label="Misses from" value={c.cacheMiss.at} onChange={(at) => up('cacheMiss', { at })} />
            {recovery('cacheMiss', 'Cache')}
          </Preset>
          <Preset title="Queue backlog" desc="Consumers fall behind" on={c.backlog.on} toggle={(on) => up('backlog', { on })}>
            <Pick label="Queue" value={c.backlog.node} options={opt(t.queues)} onChange={(node) => up('backlog', { node })} />consumers at
            <Num label="Consumer speed" value={c.backlog.consumers} min={0} max={1} step={0.1} width={56} onChange={(consumers) => up('backlog', { consumers })} />× from
            <Time label="Backlog from" value={c.backlog.at} onChange={(at) => up('backlog', { at })} />
            {recovery('backlog', 'Queue')}
          </Preset>
          <Preset title="Link cut" desc="One connection stops" on={c.linkCut.on} toggle={(on) => up('linkCut', { on })}>
            <Pick label="Connection" value={c.linkCut.edge} options={edgeOpts} onChange={(edge) => up('linkCut', { edge })} />at
            <Time label="Cut at" value={c.linkCut.at} onChange={(at) => up('linkCut', { at })} />
            {recovery('linkCut', 'Link')}
          </Preset>
        </div>
      )}
      {!custom && <div className="scn-seed"><label>Request seed <Num label="Request seed" value={c.seed} max={2147483647} onChange={(seed) => set((cfg) => ({ ...cfg, seed }))} /></label><small>The same seed, second and request number replay the same choices.</small></div>}
      {errors && <div className="scn-errors" role="alert">{errors.map((e, i) => <p key={i}><Icon name="alert" />{e}</p>)}</div>}
      {!custom && (
        <div className="expect">{c.expect.errorPct === 0 ? 'Required error rate ' : 'Error rate below '}
          <Num label="Error rate limit in percent" value={c.expect.errorPct} min={0} max={100} step={0.5} width={54} onChange={(errorPct) => set((cfg) => ({ ...cfg, expect: { ...cfg.expect, errorPct } }))} />% and estimated p95 below
          <Num label="p95 limit in milliseconds" value={c.expect.p95} min={1} max={600000} width={64} onChange={(p95) => set((cfg) => ({ ...cfg, expect: { ...cfg.expect, p95 } }))} />ms
          <label className="scn-option">Max continuous outage (seconds)
            <input className="input" aria-label="Maximum outage in seconds" type="number" min={0} max={3600} step={1} placeholder="No limit"
              value={c.expect.maxOutage ?? ''} onChange={(e) => {
                const raw = e.target.value, value = Number(raw);
                if (raw === '' || (Number.isInteger(value) && value >= 0 && value <= 3600)) {
                  set((cfg) => ({ ...cfg, expect: { ...cfg.expect, maxOutage: raw === '' ? undefined : value } }));
                }
              }} />
          </label>
        </div>
      )}
    </aside>
  );
}

// ---------------------------------------------------------------- run bar

function scalingEvents(result: SimResult | null, diagram: Diagram | undefined) {
  if (!result || !diagram) return [];
  const pools = diagram.nodes.filter((node) => node.sim?.autoscale);
  const events: { at: number; text: string; bad: boolean }[] = [];
  for (const [at, tick] of result.ticks.entries()) {
    if (events.length >= 120) break;
    for (const node of pools) {
      const current = tick.nodes[node.id]?.scaling, previous = result.ticks[at - 1]?.nodes[node.id]?.scaling;
      if (!current) continue;
      if (previous && !tick.nodes[node.id]!.failed && !result.ticks[at - 1]?.nodes[node.id]?.failed) {
        const change = current.mode === 'vertical' ? current.size - previous.size : current.ready - previous.ready;
        if (change) events.push({ at, text: current.mode === 'vertical'
          ? `${node.label} resized to ${current.size}× capacity per instance.`
          : `${node.label} now has ${current.ready} ready instances.`, bad: false });
      }
      if (current.requested) events.push({ at, text: current.mode === 'vertical'
        ? `${node.label} requested a capacity upgrade.`
        : `${node.label} is starting ${current.requested} more instances.`, bad: false });
      if (current.cancelled) events.push({ at, text: `${node.label} cancelled pending scale-up after demand stayed low.`, bad: false });
    }
  }
  return events.slice(0, 120);
}

export function RunBar() {
  const state = useSim();
  const { result, running, playing, speed, at, ran, trace, traceAt, tracing, labChecking } = state;
  const diagram = useEditor((s) => s.diagram);
  const stressLab = useEditor((s) => s.look === 'stress-lab');
  const scaling = useMemo(() => scalingEvents(result, ran?.diagram), [result, ran]);
  const strip = useMemo(() => {
    if (!stressLab || !result) return '';
    const ticks = result.ticks;
    const points = Math.min(240, ticks.length);
    return Array.from({ length: points }, (_, i) => {
      const x = i / Math.max(1, points - 1);
      const tick = ticks[Math.round(x * (ticks.length - 1))]!;
      return `${x * 100},${26 - (tick.offered > 0 ? tick.served / tick.offered : 0) * 21}`;
    }).join(' ');
  }, [stressLab, result]);
  const stale = !!ran && !isRunCurrent(state, diagram);
  const n = result?.ticks.length ?? 0;
  useEffect(() => { if (stale && playing) useSim.getState().play(false); }, [stale, playing]);
  // Playing moves through the computed ticks: speed simulated seconds per real second.
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (!playing) { last.current = null; return; }
    let raf = 0, acc = 0;
    const loop = (now: number) => {
      const s = useSim.getState();
      if (!s.playing || !s.result) return;
      if (last.current !== null) acc += ((now - last.current) / 1000) * s.speed;
      last.current = now;
      if (acc >= 1) {
        const step = Math.floor(acc);
        acc -= step;
        const end = s.result.ticks.length - 1;
        const next = Math.min(end, s.at + step);
        useSim.setState({ at: next, playing: next < end });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const sim = useSim.getState();
  const primary = running ? 'Cancel run' : !result || stale ? 'Run' : playing ? 'Pause' : 'Play';
  const onPrimary = () => {
    if (running) sim.cancel();
    else if (!result || stale) void sim.run(useEditor.getState().diagram);
    else sim.play(!playing);
  };
  const marks = ran ? [...ran.scenario.events.map((e) => ({ at: e.at, text: describeEvent(e, ran.diagram), bad: e.type === 'fail' || e.type === 'cut' })), ...scaling] : [];
  const dur = ran?.scenario.duration ?? 1;
  return (
    <div className="runbar" role="group" aria-label="Run">
      <button className="btn btn--primary" type="button" onClick={onPrimary} disabled={labChecking}><Icon name={running ? 'x' : playing ? 'pause' : 'play'} />{primary}</button>
      <button className="btn btn--sm" type="button" aria-label="Step request" title="Trace one request, one hop at a time" disabled={labChecking || running || tracing || !result || stale || (!!trace && traceAt === trace.steps.length - 1)} onClick={() => void sim.step(diagram)}>{tracing ? 'Tracing…' : 'Step'}</button>
      <button className="btn btn--icon btn--ghost" type="button" aria-label="Back to the start" title="Back to the start" disabled={labChecking || !result} onClick={() => sim.reset()}><Icon name="back" /></button>
      <div className="seg" role="group" aria-label="Speed">
        {([1, 10, 60] as Speed[]).map((v) => <button key={v} type="button" aria-pressed={speed === v} onClick={() => sim.setSpeed(v)}>×{v}</button>)}
      </div>
      <div className="timeline">
        <span className="track" />
        {strip && <svg className="sim-strip" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polyline points={strip} /></svg>}
        <span className="done" style={{ width: `${(at / Math.max(1, dur - 1)) * 100}%` }} />
        {marks.map((m, i) => <span key={i} className={`mark${m.bad ? ' bad' : ''}`} style={{ left: `${(m.at / dur) * 100}%` }} title={`${clock(m.at)} ${m.text}`} />)}
        <span className="thumb" style={{ left: `${(at / Math.max(1, dur - 1)) * 100}%` }} />
        <input type="range" aria-label="Scenario time" min={0} max={Math.max(0, n - 1)} value={at} disabled={labChecking || !result}
          aria-valuetext={`${clock(at)} of ${clock(dur)}`} onChange={(e) => { sim.play(false); sim.seek(Number(e.target.value)); }} />
      </div>
      <span className="clock">{clock(at)} / {clock(ran?.scenario.duration ?? useSim.getState().config.duration)}</span>
    </div>
  );
}

// ---------------------------------------------------------------- results

export function ResultsPanel() {
  const state = useSim();
  const { result, ran, at } = state;
  const scaling = useMemo(() => scalingEvents(result, ran?.diagram), [result, ran]);
  const diagram = useEditor((s) => s.diagram);
  const selected = useEditor((s) => s.selected);
  const look = useEditor((s) => s.look);
  const node = diagram.nodes.find((x) => x.id === selected);
  const edge = diagram.edges.find((x) => x.id === selected && x.kind !== 'data');
  const stale = !!ran && !isRunCurrent(state, diagram);
  const label = (idn: string) => diagram.nodes.find((x) => x.id === idn)?.label ?? diagram.zones.find((z) => z.id === idn)?.label ?? idn;
  const body = (() => {
    if (!result || !ran) return <p className="sim-empty">{state.lab ? <>Choose a lab scenario, then press <b>Run</b>.</>
      : <>Tick the problems to try on the left, then press <b>Run</b>. The blocks fill with their load, and the verdict appears here.</>}</p>;
    if (state.lab && stale) return <p className="sim-empty">Run this scenario again to see results for the current diagram.</p>;
    const s = result.summary, t = result.ticks[at]!, sc = ran.scenario;
    const maxP95 = sc.expect.p95 ?? 1000;
    const broke = result.ticks.find((x) => x.offered > 0 && (!x.usersServed || x.p95 >= maxP95));
    const queues = Object.entries(t.nodes).filter(([, v]) => v.queue !== undefined).sort((a, b) => (b[1].queue ?? 0) - (a[1].queue ?? 0));
    const busiest = Object.entries(t.nodes).filter(([, v]) => !v.failed).sort((a, b) => b[1].util - a[1].util)[0];
    const handles = s.verdict === 'handles';
    const inconclusive = s.verdict === 'inconclusive';
    const remaining = s.queues.reduce((sum, queue) => sum + queue.remaining, 0);
    return (
      <>
        <button className="btn btn--sm sim-present-trigger" type="button" disabled={stale || state.running} onClick={presentRun}><Icon name="play" />Present run</button>
        {look === 'transit-map' && <div className="line-status"><b>Line status</b><span>{Object.values(t.nodes).filter((n) => n.failed).length} blocks off · {Object.values(t.edges).filter((rate) => rate > 0).length} active connections</span></div>}
        <div className={`verdict${handles ? ' ok' : inconclusive ? ' neutral' : ''}`}>
          <span className="row" style={{ gap: 8 }}>
            {inconclusive ? <span className="chip"><Icon name="alert" />Inconclusive</span>
              : handles ? <span className="chip chip--ok"><Icon name="check" />Handles it</span> : <span className="chip chip--bad"><Icon name="x" />Breaks</span>}
            {handles && <b className="mono">{pct(s.errorRate)} errors</b>}
          </span>
          {inconclusive ? (
            <p>{s.spofAt === null ? 'This run offered no traffic. Set a positive load and run again.' : 'The run ended before queue growth could be assessed. Extend the scenario.'}</p>
          ) : handles ? (
            <p>The run meets its modeled targets.{busiest ? ` ${label(busiest[0])} is busiest at this second, at ${Math.round(busiest[1].util * 100)}% of capacity.` : ''}</p>
          ) : (
            <>
              <p>{pct(s.errorRate)} of requests fail over the run{s.p95 >= maxP95 ? `, and estimated p95 reaches ${n0(s.p95)} ms` : ''}.</p>
              {s.bottleneck && <p><b>Bottleneck:</b> {label(s.bottleneck.node)} at {Math.round(s.bottleneck.peakUtil * 100)}% of its capacity.</p>}
              {s.growingQueues.length > 0 && <p><b>Growing queue:</b> {s.growingQueues.map(label).join(', ')}.</p>}
              {s.stalledQueues.length > 0 && <p><b>Stalled queue:</b> {s.stalledQueues.map(label).join(', ')}.</p>}
              {s.queueFailures > 0 && <p>{n0(s.queueFailures)} deliveries failed or expired.</p>}
            </>
          )}
          {s.spofs.length > 0 && <p><b>Single points of failure at the load from {clock(s.spofAt!)}:</b> {s.spofs.slice(0, 3).map((f) => label(f.id)).join(', ')}{s.spofs.length > 3 ? ` and ${s.spofs.length - 3} more` : ''}.</p>}
          {remaining > 0 && <p>{n0(remaining)} messages remain queued at the end of the run.</p>}
          {s.longestOutage && <p>Longest complete outage: <b>{s.longestOutage.duration} s</b> from {clock(s.longestOutage.start)}
            {sc.expect.maxOutage !== undefined ? ` (limit ${sc.expect.maxOutage} s)` : ''}.</p>}
          {s.backgroundFailures > 0 && <p>{n0(s.backgroundFailures)} optional background calls failed. The request verdict excludes them.</p>}
          <span className="hint">{!inconclusive && s.hints[0] ? s.hints[0] : ''}</span>
        </div>
        {s.cost && <ResourceCosts cost={s.cost} diagram={ran.diagram} tick={t} />}
        {s.flows && <details className="scn scn-details sim-flow-results" open>
          <summary>Named flow results</summary>
          {!stale && <label className="field">Flow to trace
            <select className="input select" value={state.traceFlow ?? ''} onChange={(e) => state.setTraceFlow(e.target.value || undefined)}>
              <option value="">Sample all traffic</option>
              {s.flows.map((flow) => <option key={flow.id} value={flow.id}>{flow.name}</option>)}
            </select>
          </label>}
          <ul>{s.flows.map((flow, i) => <li key={flow.id}>
            <b>{flow.name}</b> <span>{n0(t.flows![i]!.served)} of {n0(t.flows![i]!.offered)} req/s</span>
            <div>{pct(flow.errorRate)} errors over run · {flow.served ? `${n0(flow.p95)} ms estimated p95` : 'No served requests'}</div>
          </li>)}</ul>
        </details>}
        {s.retries && <details className="scn scn-details sim-flow-results">
          <summary>Retry results</summary>
          <p>{n0(s.retries.original)} original requests · {n0(s.retries.attempts)} retry attempts</p>
          <p>{n0(s.retries.recovered)} recovered · {n0(s.retries.exhausted)} exhausted · {n0(s.retries.pending)} pending</p>
          <p>Throughput and error targets count individual attempts. Pending retries may need a longer run.</p>
        </details>}
        {!stale && <ExperimentComparison diagram={ran.diagram} scenario={ran.scenario} result={result} flow={state.traceFlow} baseline={state.baseline} setBaseline={state.setBaseline} />}
        {s.queues.some((queue) => queue.enqueuedCopies > 0) && <details className="scn scn-details message-delivery">
          <summary>Message delivery</summary>
          {s.queues.filter((queue) => queue.enqueuedCopies > 0).map((queue) => <p key={queue.node}>
            <b>{label(queue.node)}</b><br />{n0(queue.completed)} completed or handed off · {n0(queue.remaining)} pending · {n0(queue.retried)} retried · {n0(queue.failedAfterDelivery)} failed · {n0(queue.expired)} expired
          </p>)}
        </details>}
        <h3 className="sim-h">At {clock(at)}</h3>
        <div className="tiles">
          <div className="tile"><small>Throughput</small><b>{n0(t.served)}</b> <span>of {n0(t.offered)} req/s</span></div>
          <div className="tile"><small>Error rate</small><b>{t.offered > 0 ? pct(t.errorRate) : 'none'}</b></div>
          <div className="tile"><small>Estimated p95</small><b>{t.served > 0 ? `${n0(t.p95)} ms` : 'none'}</b> <span>target {n0(maxP95)}</span></div>
          <div className="tile"><small>Longest queue</small><b>{queues[0] ? n0(queues[0][1].queue ?? 0) : 'none'}</b> <span>{queues[0] ? label(queues[0][0]) : 'no queues'}</span></div>
          <div className="tile wide">
            <span><small>Request error target</small><span>{t.offered > 0 ? `${pct(1 - t.errorRate)} of requests succeed` : 'No traffic at this second'}</span></span>
            {t.offered > 0 && (t.usersServed ? <span className="chip chip--ok"><Icon name="check" />Met</span> : <span className="chip chip--bad"><Icon name="x" />Missed</span>)}
          </div>
        </div>
        <div>
          <h3 className="sim-h">What happened</h3>
          <ul className="events">
            {[
              { at: 0, text: `${n0(result.ticks[0]!.offered)} req/s offered.` },
              ...sc.events.map((e) => ({ at: e.at, text: describeEvent(e, ran.diagram) })),
              ...scaling,
              ...(broke ? [{ at: broke.t + 0.5, text: `First second outside the request targets. ${n0(broke.served)} of ${n0(broke.offered)} req/s served${broke.p95 >= maxP95 ? `, estimated p95 ${n0(broke.p95)} ms` : ''}.` }] : []),
            ].sort((a, b) => a.at - b.at).map((x, i) => <li key={i}><time>{clock(Math.floor(x.at))}</time><span>{x.text}</span></li>)}
          </ul>
        </div>
      </>
    );
  })();
  return (
    <aside className="side side--r sim-results" aria-label="Results" tabIndex={0} data-summary={result && !(state.lab && stale) ? JSON.stringify(result.summary) : undefined}
      data-trace={result ? result.ticks.map((x) => `${x.served}/${x.p95}`).join(' ') : undefined}>
      <div className="results">
        {!stale && <TracePanel />}
        {node && <CapacityForm node={node} cpu={stale ? undefined : result?.ticks[at]?.nodes[node.id]?.cpu} />}
        {edge && !state.lab && <ConnectionTiming key={edge.id} edge={edge} label={`${label(edge.from)} → ${label(edge.to)}`} />}
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 className="sim-h" style={{ margin: 0 }}>{look === 'stress-lab' ? 'Test report' : 'Results'}</h3>
          <span className="chip chip--sm">indicative</span>
        </div>
        {stale && <p className="learn-stale" role="status">The diagram or scenario changed since this run. Press Run again.</p>}
        {body}
        <p className="indicative">Results depend on modeled capacity, latency and traffic assumptions. Request success includes queue acknowledgements. Background failures are shown separately.</p>
      </div>
    </aside>
  );
}

function TracePanel() {
  const { trace, traceAt, traceErrors, ran, tracing } = useSim();
  const pack = useEditor((s) => s.pack);
  const sim = useSim.getState();
  if (traceErrors) return <div className="trace-panel" role="status">{traceErrors.join(' ')}</div>;
  if (!trace || !ran) return null;
  const step = trace.steps[traceAt]!;
  return <section className="trace-panel" aria-label="Request trace" data-request-trace={JSON.stringify(trace)} data-hop={traceAt}>
    <h3 className="sim-h">Request {trace.request + 1} at {clock(trace.t)}</h3>
    <span className="trace-meta">{trace.flow && `${trace.flow} · `}Hop {traceAt + 1} of {trace.steps.length} · seed {trace.seed}</span>
    <p aria-live="polite" aria-atomic="true">{describeTrace(step, ran.diagram, pack)}</p>
    {step.kind === 'complete' && <span className={`chip chip--${trace.served ? 'ok' : 'bad'}`}><Icon name={trace.served ? 'check' : 'x'} />{trace.served ? 'Request succeeds' : 'Request fails'}</span>}
    <div className="trace-actions">
      <button className="btn btn--sm" type="button" aria-label="Previous hop" disabled={traceAt === 0 || tracing} onClick={() => sim.setTraceAt(traceAt - 1)}>Back</button>
      <button className="btn btn--sm" type="button" aria-label="Next hop" disabled={traceAt === trace.steps.length - 1 || tracing} onClick={() => void sim.step(ran.diagram)}>Next hop</button>
      <button className="btn btn--sm" type="button" disabled={tracing} onClick={() => void sim.step(ran.diagram, true)}>Next request</button>
    </div>
    <details><summary>Visited hops</summary><ol>{trace.steps.slice(0, traceAt + 1).map((hop, i) => <li key={i}><button type="button" onClick={() => sim.setTraceAt(i)} aria-current={i === traceAt ? 'step' : undefined}>{describeTrace(hop, ran.diagram, pack)}</button></li>)}</ol></details>
  </section>;
}

// ---------------------------------------------------------------- capacity settings (13.1)

function ConnectionTiming({ edge, label }: { edge: DEdge; label: string }) {
  const update = useEditor((s) => s.updateEdge);
  return <div className="cap">
    <h3 className="sim-h">{label}</h3>
    <div className="cap-grid">
      {(['latency', 'timeoutMs'] as const).map((key) => <label className="field" key={key}>
        {key === 'latency' ? 'Link delay (ms)' : 'Response timeout (ms)'}
        <input className="input" type="number" min={key === 'latency' ? 0 : 1} max={key === 'latency' ? 60_000 : 600_000}
          step="any" value={edge.sim?.[key] ?? ''} onChange={(e) => {
            const input = e.currentTarget;
            if (!input.validity.valid) return;
            const sim = { ...edge.sim };
            if (input.value === '') delete sim[key]; else sim[key] = input.valueAsNumber;
            update(edge.id, { sim: Object.keys(sim).length ? sim : undefined }, `sim-edge-${edge.id}-${key}`);
          }} />
      </label>)}
    </div>
    <p className="note">A timed-out call still consumes downstream capacity.</p>
  </div>;
}

function CapacityForm({ node, cpu }: { node: DNode; cpu?: CpuCreditCostTick }) {
  const def = defaultsFor(node.role), info = roleInfo(node.role), s = node.sim ?? {};
  const lab = useSim((state) => state.lab);
  const update = useEditor((st) => st.update);
  const pack = useEditor((st) => st.pack);
  if (info.category === 'client') {
    return <div className="cap"><h3 className="sim-h">{node.label}</h3><p className="note">{info.name} send the scenario's load: they have no capacity of their own.</p></div>;
  }
  const calibrated = calibratedCapacity(node);
  const updateResource = (patch: Partial<NodeSim>, field: string) => {
    const sim = { ...s, ...patch };
    if (!sim.resource) delete sim.resource;
    if (sim.hourlyUsd === undefined) delete sim.hourlyUsd;
    if (sim.monthlyUsdCap === undefined) delete sim.monthlyUsdCap;
    if (!sim.usage) delete sim.usage;
    if (sim.rateLimit === undefined) delete sim.rateLimit;
    if (sim.callMode === undefined) delete sim.callMode;
    update(node.id, { sim: Object.keys(sim).length ? sim : undefined }, `sim-${node.id}-resource-${field}`);
  };
  const field = (key: 'instances' | 'capacity' | 'latency' | 'hitRate' | 'queueSize' | 'retries', label: string, ph: number | undefined, max: number, step = 1) => (
    <div className="field">
      <label htmlFor={`cap-${key}`}>{label}</label>
      <input className="input" id={`cap-${key}`} type="number" min={0} max={max} step={step} placeholder={ph === undefined ? '' : `${ph} (default)`} value={s[key] ?? ''}
        disabled={(key === 'capacity' || key === 'latency' || key === 'hitRate') && lab?.locked.includes(key)}
        onChange={(e) => {
          const raw = e.target.value, v = Number(raw), next = { ...s };
          if (raw === '') delete next[key];
          else if (Number.isFinite(v) && v >= 0 && v <= max && (key !== 'capacity' || v > 0)) next[key] = step === 1 ? Math.round(v) : v;
          else return;
          update(node.id, { sim: Object.keys(next).length ? next : undefined }, `sim-${node.id}-${key}`);
        }} />
    </div>
  );
  const compute = info.category === 'compute' && !def.fn;
  const as = s.autoscale;
  const vertical = as?.mode === 'vertical';
  const setAs = (patch: Partial<NonNullable<typeof as>> | null) => {
    const next = { ...s };
    if (patch === null) delete next.autoscale;
    else next.autoscale = { min: def.instances, max: Math.max(6, def.instances), threshold: 0.7, ...as, ...patch };
    update(node.id, { sim: Object.keys(next).length ? next : undefined }, `sim-${node.id}-as`);
  };
  return (
    <div className="cap">
      <h3 className="sim-h">Capacity of {node.label}</h3>
      <TechnologyPicker node={node} fallback={pack} />
      <p className="note">{lab ? 'Locked values use the role defaults.' : `Optional. An empty field uses the default for a ${info.name.toLowerCase()}, shown in grey.`}</p>
      {!lab && supportsHourlyPrice(node.role) && <ResourceControls key={node.id} node={node} change={updateResource} cpu={cpu} />}
      {!lab && <UsageCostControls key={`usage-${node.id}`} node={node} change={updateResource} />}
      {!lab && <details className="resource-settings request-policy">
        <summary>Request policy</summary>
        <div className="resource-fields">
          <label className="field">Rate limit (req/s)
            <input className="input" type="number" min={0} max={1_000_000} step="any" placeholder="No limit" value={s.rateLimit ?? ''}
              onChange={(e) => { const input = e.currentTarget; if (input.validity.valid) updateResource({ rateLimit: input.value === '' ? undefined : input.valueAsNumber }, 'rateLimit'); }} />
          </label>
          {info.category !== 'messaging' && <label className="field">Wait for independent calls
            <select className="input select" value={s.callMode ?? 'serial'} onChange={(e) => updateResource({ callMode: e.target.value === 'parallel' ? 'parallel' : undefined }, 'callMode')}>
              <option value="serial">In sequence</option><option value="parallel">In parallel</option>
            </select>
          </label>}
        </div>
      </details>}
      <div className="cap-grid">
        {!def.fn && field('instances', 'Instances', def.instances, 1000)}
        {calibrated === undefined ? field('capacity', 'Capacity, req/s each', def.capacity, 1_000_000)
          : <div className="field"><label htmlFor="cap-capacity">Calibrated req/s each</label>
            <output id="cap-capacity" className="input">{calibrated.toLocaleString('en-US', { maximumFractionDigits: 2 })}</output>
          </div>}
        {field('latency', 'Latency, ms', def.latency, 60_000)}
        {def.hitRate !== undefined && field('hitRate', 'Hit rate (0 to 1)', def.hitRate, 1, 0.05)}
        {!lab && def.queueSize !== undefined && field('queueSize', node.role === 'stream' ? 'Retained records' : node.role === 'pubsub' ? 'Space per subscriber' : 'Queue size', def.queueSize, 1_000_000_000)}
        {!lab && def.queueSize !== undefined && field('retries', 'Retry attempts', 0, 10)}
        {compute && (
          <div className="field">
            <label htmlFor="cap-as">Autoscaling</label>
            <select className="input select" id="cap-as" value={as ? 'on' : 'off'} onChange={(e) => setAs(e.target.value === 'on' ? {} : null)}>
              <option value="off">Off</option><option value="on">On</option>
            </select>
          </div>
        )}
        {compute && as && (
          <>
            <div className="field"><label htmlFor="cap-scaling-mode">Scaling mode</label>
              <select id="cap-scaling-mode" className="input select" value={as.mode ?? 'horizontal'} onChange={(e) => {
                if (e.target.value === 'vertical') setAs({ mode: 'vertical', min: 1, max: 4 });
                else setAs({ mode: 'horizontal', min: def.instances, max: Math.max(6, def.instances) });
              }}>
                <option value="horizontal">Horizontal · replicas</option>
                <option value="vertical" disabled={lab?.locked.includes('capacity')}>Vertical · capacity</option>
              </select>
            </div>
            <div className="field"><label htmlFor="cap-min">{vertical ? 'Min capacity (×)' : 'Minimum replicas'}</label><input className="input" id="cap-min" type="number" min={vertical ? 1 : 0} max={1000} value={as.min} onChange={(e) => { const v = Math.round(Number(e.target.value)); if (v >= (vertical ? 1 : 0) && v <= as.max) setAs({ min: v }); }} /></div>
            <div className="field"><label htmlFor="cap-max">{vertical ? 'Max capacity (×)' : 'Maximum replicas'}</label><input className="input" id="cap-max" type="number" min={1} max={1000} value={as.max} onChange={(e) => { const v = Math.round(Number(e.target.value)); if (v >= as.min && v <= 1000) setAs({ max: v }); }} /></div>
            <div className="field"><label htmlFor="cap-threshold">Scale at utilisation</label><input className="input" id="cap-threshold" type="number" min={0.1} max={1} step={0.05} value={as.threshold} onChange={(e) => { const v = Number(e.target.value); if (v >= 0.1 && v <= 1) setAs({ threshold: v }); }} /></div>
            <div className="field"><label htmlFor="cap-warmup">Warm-up, seconds</label><input className="input" id="cap-warmup" type="number" min={0} max={600} step={1} value={as.warmup ?? 60} onChange={(e) => { const v = Number(e.target.value); if (Number.isInteger(v) && v >= 0 && v <= 600) setAs({ warmup: v }); }} /></div>
          </>
        )}
      </div>
    </div>
  );
}
