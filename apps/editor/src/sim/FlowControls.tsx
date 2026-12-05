import { useMemo, useState } from 'react';
import { canRoute, inspectSimulation, isOrigin, parseScenario, reachable, SCENARIO_LIMITS, type Diagram, type SimFlow } from '@archboard/engine';
import { buildScenario, targets } from './scenario.ts';
import { useSim } from './store.ts';

export function FlowControls({ diagram }: { diagram: Diagram }) {
  const { config, custom, setConfig } = useSim();
  const edges = useMemo(() => diagram.edges.filter((edge) => edge.kind !== 'data'), [diagram.edges]);
  const { sources, queues } = useMemo(() => targets(diagram), [diagram]);
  const [activeId, setActiveId] = useState('');
  const mix = config.mix;
  const picked = mix?.find((entry) => entry.id === activeId) ?? mix?.[0];
  const flow = picked?.flow ?? config.flow;
  const rates = picked ? picked.rates : config.sourceRates;
  const included = new Set(flow?.edges);
  const name = (id: string) => diagram.nodes.find((n) => n.id === id)?.label || id;
  const edgeName = (id: string) => {
    const e = edges.find((edge) => edge.id === id);
    return e ? `${name(e.from)} → ${name(e.to)}${e.label ? ` (${e.label})` : ''}` : id;
  };
  const replace = (next: SimFlow) => setConfig((current) => picked
    ? { ...current, mix: current.mix?.map((entry) => entry.id === picked.id ? { ...entry, flow: next } : entry) }
    : { ...current, flow: next });
  const initialFlow = (name: string): SimFlow => {
    const reached = reachable(edges, sources.map((source) => source.id));
    return { name, edges: edges.filter((e) => reached.has(e.from)).map((e) => e.id), background: [], caches: [], routes: [] };
  };
  const toggle = () => {
    if (flow) setConfig((current) => ({ ...current, flow: undefined, mix: undefined }));
    else replace(initialFlow('Checkout'));
  };
  const addFlow = () => {
    if (!flow) return;
    const start = mix ?? [{ id: 'flow-1', flow, rates: config.sourceRates }];
    let number = start.length + 1;
    while (start.some((entry) => entry.id === `flow-${number}`)) number++;
    const id = `flow-${number}`;
    setActiveId(id);
    setConfig((current) => ({ ...current, flow: undefined, mix: [...start, { id, flow: initialFlow(`Flow ${number}`) }] }));
  };
  const removeFlow = () => {
    if (!picked || !mix) return;
    const remaining = mix.filter((entry) => entry.id !== picked.id);
    const [only] = remaining;
    setActiveId(only?.id ?? '');
    setConfig((current) => remaining.length === 1
      ? { ...current, mix: undefined, flow: only!.flow, sourceRates: only!.rates }
      : { ...current, mix: remaining, flow: undefined });
  };
  const report = useMemo(() => {
    const parsed = custom ? parseScenario(custom, diagram) : buildScenario(config, diagram);
    return parsed.ok ? inspectSimulation(diagram, parsed.scenario) : { errors: parsed.errors, warnings: [] };
  }, [custom, config, diagram]);
  const selectEdge = (id: string, enabled: boolean) => {
    if (!flow) return;
    const edge = edges.find((e) => e.id === id)!;
    const shares = { ...flow.shares };
    delete shares[id];
    replace({
      ...flow,
      edges: enabled ? [...flow.edges, id] : flow.edges.filter((key) => key !== id),
      background: flow.background.filter((key) => key !== id),
      shares,
      after: flow.after && Object.fromEntries(Object.entries(flow.after).filter(([dependent, prerequisite]) => dependent !== id && prerequisite !== id)),
      caches: flow.caches.filter((binding) => binding.lookup !== id && !binding.origins.includes(id)),
      inlineCaches: flow.inlineCaches?.filter((cache) => cache !== edge.from),
      routes: flow.routes.filter((route) => route.from !== edge.from),
    });
  };
  const active = edges.filter((e) => included.has(e.id));
  const canBeOrdered = (edgeId: string) => !flow?.caches.some((b) => b.lookup === edgeId || b.origins.includes(edgeId));
  const earlier = (edge: Diagram['edges'][number]) => {
    const caller = diagram.nodes.find((n) => n.id === edge.from);
    if (!flow || !caller || ['load-balancer', 'cdn'].includes(caller.role) || flow.inlineCaches?.includes(caller.id)
      || flow.routes.some((r) => r.from === caller.id) || !canBeOrdered(edge.id)) return [];
    return active.filter((first) => first.from === edge.from && first.to !== edge.to && first.kind === 'request'
      && isOrigin(diagram.nodes.find((n) => n.id === first.to)?.role ?? '')
      && !active.some((e) => e.from === first.to)
      && (flow.shares?.[first.id] ?? first.sim?.share ?? 1) === 1
      && !flow.background.includes(first.id) && !flow.after?.[first.id] && canBeOrdered(first.id)
      && !Object.values(flow.after ?? {}).includes(edge.id));
  };
  return <>
    {!custom && <details className="scn scn-details">
      <summary>Flows and traffic</summary>
      <label className="scn-option"><input type="checkbox" checked={!!flow} onChange={toggle} />Use a named flow</label>
      {flow && <>
        {!!mix && <label className="field">Edit flow
          <select className="input select" aria-label="Edit flow" value={picked?.id} onChange={(e) => setActiveId(e.target.value)}>
            {mix.map((entry) => <option key={entry.id} value={entry.id}>{entry.flow.name || entry.id}</option>)}
          </select>
        </label>}
        <div className="flow-actions">
          <button className="btn btn--sm" type="button" onClick={addFlow} disabled={(mix?.length ?? 1) >= SCENARIO_LIMITS.workloads}>Add flow</button>
          {picked && <button className="btn btn--sm" type="button" onClick={removeFlow}>Remove flow</button>}
        </div>
        <label className="scn-option">Flow name <input className="input" aria-label="Flow name" value={flow.name} maxLength={80} onChange={(e) => replace({ ...flow, name: e.target.value })} /></label>
        <p className="note">Include this flow's connections. Named flows run together and share block capacity.</p>
        <details>
          <summary>Connections ({active.length})</summary>
          {edges.map((e) =>
            <label key={e.id} className="scn-option scn-check"><input type="checkbox" checked={included.has(e.id)} onChange={(event) => selectEdge(e.id, event.target.checked)} /><span>{edgeName(e.id)}</span></label>)}
        </details>
        <details>
          <summary>Call shares and background</summary>
          <small>Set call probabilities or relative route weights. Blank uses the diagram setting, or 1.</small>
          {active.filter((e) => !queues.some((n) => n.id === e.from)).map((e) => <div className="scn-group" key={e.id}>
            <label className="scn-option">
              {edgeName(e.id)}
              <input className="input" type="number" min={0} max={1} step={0.05} aria-label={`${edgeName(e.id)} share`}
                value={flow.shares?.[e.id] ?? ''} placeholder={String(e.sim?.share ?? 'Default')} onChange={(event) => {
                  const raw = event.target.value;
                  const shares = { ...flow.shares };
                  if (raw === '') delete shares[e.id];
                  else shares[e.id] = Math.min(1, Math.max(0, Number(raw)));
                  replace({ ...flow, shares });
                }} />
            </label>
            {e.kind === 'async' && !flow.routes.some((route) => route.from === e.from) && !flow.caches.some((binding) => binding.lookup === e.id || binding.origins.includes(e.id)) &&
              <label className="scn-option scn-check"><input type="checkbox" checked={flow.background.includes(e.id)} onChange={(event) => replace({ ...flow, background: event.target.checked ? [...flow.background, e.id] : flow.background.filter((id) => id !== e.id) })} /><span>Background</span></label>}
            {(earlier(e).length > 0 || flow.after?.[e.id]) && <label className="scn-option">
              Run after
              <select className="input" aria-label={`${edgeName(e.id)} prerequisite`} value={flow.after?.[e.id] ?? ''} onChange={(event) => {
                const after = { ...flow.after };
                if (event.target.value) after[e.id] = event.target.value;
                else delete after[e.id];
                replace({ ...flow, after });
              }}>
                <option value="">Independent call</option>
                {earlier(e).map((first) => <option key={first.id} value={first.id}>{name(first.to)} succeeds</option>)}
                {flow.after?.[e.id] && !earlier(e).some((first) => first.id === flow.after?.[e.id]) &&
                  <option value={flow.after[e.id]}>Current prerequisite is invalid</option>}
              </select>
            </label>}
          </div>)}
        </details>
        <details>
          <summary>Routing and cache bindings</summary>
          {diagram.nodes.map((node) => {
            const outgoing = active.filter((e) => e.from === node.id);
            const inline = node.role === 'cache' && outgoing.some((e) => isOrigin(diagram.nodes.find((n) => n.id === e.to)?.role ?? ''));
            if (outgoing.length < 2 && !inline) return null;
            const route = flow.routes.find((r) => r.from === node.id);
            const binding = flow.caches.find((b) => outgoing.some((e) => e.id === b.lookup));
            const lookups = outgoing.filter((e) => node.role !== 'load-balancer' && diagram.nodes.find((n) => n.id === e.to)?.role === 'cache' && !flow.background.includes(e.id) && !flow.inlineCaches?.includes(e.to));
            const origins = outgoing.filter((e) => isOrigin(diagram.nodes.find((n) => n.id === e.to)?.role ?? '') && !flow.background.includes(e.id));
            const allowRouting = canRoute(node.role) && !binding && outgoing.every((e) => !flow.background.includes(e.id));
            if (!inline && !allowRouting && !(lookups.length && origins.length)) return null;
            return <div className="scn-group" key={node.id}>
              <b>{node.label}</b>
              {inline && <label className="scn-option"><input type="checkbox" checked={flow.inlineCaches?.includes(node.id) ?? false} onChange={(e) => {
                const inlineCaches = (flow.inlineCaches ?? []).filter((id) => id !== node.id);
                if (e.target.checked) inlineCaches.push(node.id);
                const caches = flow.caches.filter((binding) => !active.some((edge) => edge.id === binding.lookup && edge.to === node.id));
                replace({ ...flow, inlineCaches, caches });
              }} />Inline cache · forward misses</label>}
              {allowRouting && <label className="scn-option">Routing
                <select className="input" aria-label={`${node.label} routing`} value={route?.policy ?? ''} onChange={(e) => {
                  const policy = e.target.value;
                  const routes = flow.routes.filter((r) => r.from !== node.id);
                  if (policy === 'split' || policy === 'failover') routes.push({ from: node.id, policy, targets: outgoing.map((edge) => edge.id) });
                  replace({ ...flow, routes });
                }}>
                  <option value="">{node.role === 'load-balancer' ? 'Default split' : 'Call included dependencies'}</option>
                  <option value="split">Split across targets</option><option value="failover">Primary and standby</option>
                </select>
              </label>}
              {route?.policy === 'failover' && <label className="scn-option">Primary
                <select className="input" value={route.targets[0]} onChange={(e) => replace({ ...flow, routes: flow.routes.map((r) => r === route ? { ...r, targets: [e.target.value, ...r.targets.filter((id) => id !== e.target.value)] } : r) })}>
                  {outgoing.map((e) => <option key={e.id} value={e.id}>{edgeName(e.id)}</option>)}
                </select>
              </label>}
              {!route && !!lookups.length && !!origins.length && <label className="scn-option">Cache binding
                <select className="input" aria-label={`${node.label} cache binding`} value={binding ? `${binding.lookup}/${binding.origins[0]}` : ''} onChange={(e) => {
                  const [lookup, origin] = e.target.value.split('/');
                  const caches = flow.caches.filter((b) => b !== binding);
                  if (lookup && origin) caches.push({ lookup, origins: [origin] });
                  replace({ ...flow, caches });
                }}>
                  <option value="">Independent calls</option>
                  {lookups.flatMap((lookup) => origins.map((origin) => <option key={`${lookup.id}/${origin.id}`} value={`${lookup.id}/${origin.id}`}>{name(lookup.to)} covers {name(origin.to)}</option>))}
                </select>
              </label>}
            </div>;
          })}
        </details>
      </>}
      {config.spike.on ? <small>The spike applies to each included source.</small> :
        sources.filter((source) => !flow || active.some((e) => e.from === source.id)).map((source) =>
          <label className="scn-option" key={source.id}>{source.label} (req/s)
            <input className="input" type="number" min={0} max={1_000_000} aria-label={`${source.label} requests per second`}
              value={rates?.[source.id] ?? ''} placeholder={String(config.steady.rps)} onChange={(e) => {
                const value = e.target.value;
                setConfig((c) => {
                  const sourceRates = { ...(picked ? picked.rates : c.sourceRates) };
                  if (value === '') delete sourceRates[source.id];
                  else sourceRates[source.id] = Math.min(1_000_000, Math.max(0, Number(value)));
                  return picked ? { ...c, mix: c.mix?.map((entry) => entry.id === picked.id ? { ...entry, rates: sourceRates } : entry) } : { ...c, sourceRates };
                });
              }} />
          </label>)}
      <details className="flow-retry">
        <summary>Request retries</summary>
        <p className="note">Failed attempts return to their source after a delay. Use automatic retries for operations safe to repeat.</p>
        <label className="scn-option scn-check"><input type="checkbox" checked={!!config.retry} onChange={(e) => setConfig((c) => ({
          ...c, retry: e.target.checked ? { attempts: 2, backoffSeconds: 1 } : undefined,
        }))} />Retry failed requests</label>
        {config.retry && <div className="cap-grid">
          <label className="field">Extra attempts<input type="number" className="input" min={1} max={5} value={config.retry.attempts}
            onChange={(e) => { const attempts = Number(e.target.value); if (Number.isInteger(attempts) && attempts >= 1 && attempts <= 5) setConfig((c) => ({ ...c, retry: { ...c.retry!, attempts } })); }} /></label>
          <label className="field">Initial delay (s)<input type="number" className="input" min={1} max={120} value={config.retry.backoffSeconds}
            onChange={(e) => { const backoffSeconds = Number(e.target.value); if (Number.isInteger(backoffSeconds) && backoffSeconds >= 1 && backoffSeconds <= 120) setConfig((c) => ({ ...c, retry: { ...c.retry!, backoffSeconds } })); }} /></label>
        </div>}
      </details>
    </details>}
    <details className="scn scn-details" open={report.errors.length > 0 || undefined}>
      <summary>Preflight{report.errors.length ? ` · ${report.errors.length} to fix` : report.warnings.length ? ` · ${report.warnings.length} assumptions` : ' · ready'}</summary>
      {report.errors.length + report.warnings.length > 0
        ? <ul>{[...report.errors, ...report.warnings].map((item, index) => <li key={index}>{item}</li>)}</ul>
        : <small>The selected connections and traffic are ready to run.</small>}
    </details>
  </>;
}
