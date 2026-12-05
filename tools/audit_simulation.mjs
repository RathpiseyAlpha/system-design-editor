// Repeatable product audit: acceptance checks deliberately report unmet user expectations.
// This is not a green regression suite. No production files, accounts or servers are modified.
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const bundle = await build({ stdin: { contents: `
export * from './packages/engine/src/index.ts';
export { addEdge } from './apps/editor/src/state/ops.ts';
export { buildScenario, DEFAULT_CONFIG } from './apps/editor/src/sim/scenario.ts';
`, resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent' });
const { simulate, traceRequest, inspectSimulation, parseScenario, parseDiagram, emptyDiagram, ROLES, TEMPLATES, SIM_ENGINE, addEdge, buildScenario, DEFAULT_CONFIG } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const n = (id, role, sim = {}) => ({ id, role, label: id, x: 0, y: 0, sim });
const e = (from, to, kind = 'request', sim = {}) => ({ id: `${from}_${to}`, from, to, kind, sim });
const d = (nodes, edges, zones = []) => ({ ...emptyDiagram(), nodes, edges, zones });
const sc = (extra = {}) => ({ format: 'archboard-scenario', version: 1, duration: 40, load: [{ from: 'u', rps: [[0, 100]] }], ...extra });
const run = (diagram, scenario = sc()) => { const parsed = parseDiagram(diagram); if (!parsed.ok) throw Error(parsed.errors.join('; ')); const r = simulate(parsed.diagram, scenario); if (!r.ok) throw Error(r.errors.join('; ')); return r.result; };
const rows = [];
function check(id, persona, expectation, f) {
  try { const { met, actual } = f(); rows.push({ id, persona, expectation, status: met ? 'met' : 'gap', actual }); }
  catch (err) { rows.push({ id, persona, expectation, status: 'error', actual: String(err) }); }
}
const base = () => d([n('u', 'client'), n('app', 'service'), n('db', 'relational-db')], [e('u', 'app'), e('app', 'db')]);
const flow = (diagram, extra = {}) => ({ name: 'Checkout', edges: diagram.edges.filter(e => e.kind !== 'data').map(e => e.id), ...extra });
// Exhaust every ordered role pair and connection kind. Passing means structurally accepted and numerically finite,
// not that the relationship represents a meaningful application or real network compatibility.
const pairs = { roles: Object.keys(ROLES).length, cases: 0, editorAccepted: 0, parsed: 0, simulated: 0, invariantFailures: [] };
function finite(r) {
  const nonnegative = (value) => Number.isFinite(value) && value >= 0;
  const near = (a, b) => Math.abs(a - b) <= 0.0031; // Up to six independently rounded fields.
  return r.ticks.every((t, i) => {
    if (!nonnegative(t.served) || !nonnegative(t.offered) || !nonnegative(t.p95) || t.served > t.offered + 0.001 || !nonnegative(t.errorRate) || t.errorRate > 1) return false;
    return Object.entries(t.nodes).every(([id, node]) => {
      if (!Object.values(node).every((v) => typeof v !== 'number' || nonnegative(v))) return false;
      const work = node.queueWork;
      if (!work) return true;
      const before = r.ticks[i - 1]?.nodes[id].queue ?? 0;
      return Object.values(work).every(nonnegative)
        && near(node.arrival, work.enqueued + work.rejected)
        && near(before + work.enqueuedCopies + work.retried, node.queue + work.delivered + work.expired)
        && near(work.completed + work.retried + work.failedAfterDelivery, work.delivered)
        && work.failedAfterDelivery <= work.delivered + 0.001
        && work.delivered <= work.dispatched + 0.001;
    });
  });
}
for (const a of Object.keys(ROLES)) for (const b of Object.keys(ROLES)) for (const kind of ['request', 'async', 'data']) {
  pairs.cases++;
  let diagram = d([n('u', 'client'), n('a', a), n('b', b)], [e('u', 'a')]);
  const added = addEdge(diagram, 'a', 'b', kind); if (added.id) pairs.editorAccepted++;
  diagram = added.diagram;
  if (parseDiagram(diagram).ok) pairs.parsed++;
  const r = simulate(diagram, sc({ duration: 3 }));
  if (r.ok) { pairs.simulated++; if (!finite(r.result)) pairs.invariantFailures.push({ a, b, kind }); }
  else pairs.invariantFailures.push({ a, b, kind, errors: r.errors });
}
const templates = [];
for (const template of TEMPLATES) {
  const diagram = template.diagram;
  const sources = diagram.nodes.filter(x => ROLES[x.role].category === 'client');
  if (!sources.length) { templates.push({ template: template.id, status: 'no-source' }); continue; }
  const variants = [{ name: 'steady', events: [] }, { name: 'spike', events: [], spike: true }];
  for (const x of diagram.nodes.filter(x => ROLES[x.role].category !== 'client')) variants.push({ name: `fail/recover:${x.id}`, events: [{ at: 10, type: 'fail', node: x.id }, { at: 20, type: 'recover', node: x.id }] });
  for (const x of diagram.zones) variants.push({ name: `zone/recover:${x.id}`, events: [{ at: 10, type: 'fail', zone: x.id }, { at: 20, type: 'recover', zone: x.id }] });
  for (const x of diagram.edges.filter(x => x.kind !== 'data')) variants.push({ name: `cut/recover:${x.id}`, events: [{ at: 10, type: 'cut', edge: x.id }, { at: 20, type: 'recover', edge: x.id }] });
  for (const x of diagram.nodes) {
    if (ROLES[x.role].category === 'database' && x.role !== 'cache') variants.push({ name: `slow/recover:${x.id}`, events: [{ at: 10, type: 'slow', node: x.id, capacity: 0.1, latency: 5 }, { at: 20, type: 'recover', node: x.id }] });
    if (x.role === 'cache' || x.role === 'cdn') variants.push({ name: `miss/recover:${x.id}`, events: [{ at: 10, type: 'hit-rate', node: x.id, value: 0 }, { at: 20, type: 'recover', node: x.id }] });
    if (ROLES[x.role].category === 'messaging') variants.push({ name: `backlog/recover:${x.id}`, events: [{ at: 10, type: 'backlog', node: x.id, consumers: 0 }, { at: 20, type: 'recover', node: x.id }] });
  }
  const victim = diagram.nodes.find(x => ROLES[x.role].category !== 'client');
  if (victim) variants.push({ name: 'spike+failure+recovery', spike: true, events: [{ at: 10, type: 'fail', node: victim.id }, { at: 20, type: 'recover', node: victim.id }] });
  for (const v of variants) {
    const scenario = sc({ duration: 60, load: sources.map(x => ({ from: x.id, rps: v.spike ? [[0, 100], [10, 5000], [30, 100]] : [[0, 100]] })), events: v.events });
    const r = simulate(diagram, scenario);
    templates.push({ template: template.id, scenario: v.name, status: r.ok && finite(r.result) ? 'finite' : 'error', ...(r.ok ? { verdict: r.result.summary.verdict, errorRate: r.result.summary.errorRate, p95: r.result.summary.p95 } : { errors: r.errors }) });
  }
}
check('C01', 'Architect', 'Self connections and missing endpoints are blocked; duplicate direction does not add another edge.', () => {
  const x = base(); return { met: addEdge(x, 'app', 'app').id === null && addEdge(x, 'app', 'missing').id === null && addEdge(x, 'u', 'app').diagram.edges.length === 2, actual: 'Self/missing blocked, duplicate reused.' };
});
check('C02', 'Architect', 'A call cycle produces an actionable refusal rather than hanging.', () => {
  const x = base(); x.edges.push(e('db', 'app')); const r = simulate(x, sc()); return { met: !r.ok, actual: r.ok ? 'Accepted' : r.errors };
});
check('C03', 'Developer', 'Data links are explicitly excluded from request traffic.', () => {
  const x = base(); x.edges[1].kind = 'data'; const t = run(x).ticks[0]; return { met: t.nodes.db.arrival === 0, actual: { databaseArrival: t.nodes.db.arrival, served: t.served } };
});
check('C04', 'Architect', 'Simulation warns that a client directly accessing private storage bypasses an application/security boundary.', () => {
  const x = d([n('u', 'client'), { ...n('db', 'relational-db'), zone: 'private' }], [e('u', 'db')], [{ id: 'private', kind: 'subnet', access: 'private', label: 'private', x: 0, y: 0, w: 5, h: 5 }]);
  const { warnings } = inspectSimulation(x, parseScenario(sc(), x).scenario);
  return { met: warnings.some((line) => line.includes('private zone')), actual: warnings };
});
check('S01', 'Developer', 'A basic API serves steady traffic and rejects excess above its configured capacity.', () => {
  const x = base(); x.nodes[1].sim = { instances: 1, capacity: 50 }; const t = run(x).ticks[0]; return { met: t.served === 50 && t.errorRate === 0.5, actual: { served: t.served, errors: t.errorRate } };
});
check('S02', 'SRE', 'A balancer routes to a surviving replica after one replica fails.', () => {
  const x = d([n('u', 'client'), n('lb', 'load-balancer'), n('a', 'service'), n('b', 'service')], [e('u', 'lb'), e('lb', 'a'), e('lb', 'b')]);
  const t = run(x, sc({ events: [{ at: 0, type: 'fail', node: 'a' }] })).ticks[0]; return { met: t.served === 100 && t.nodes.b.arrival === 100, actual: { served: t.served, survivorArrival: t.nodes.b.arrival } };
});
check('S03', 'Developer', 'A noncritical async telemetry call does not fail the customer request.', () => {
  const x = base(); x.nodes.push(n('logs', 'logs')); x.edges.push(e('app', 'logs', 'async'));
  const scenario = sc({ flow: flow(x, { background: ['app_logs'] }), events: [{ at: 0, type: 'fail', node: 'logs' }] });
  const t = run(x, scenario).ticks[0], trace = traceRequest(x, scenario, 0);
  return { met: t.served === 100 && trace.ok && trace.trace.served && trace.trace.steps.some((step) => step.kind === 'background'), actual: { served: t.served, trace: trace.ok && trace.trace.steps } };
});
check('S04', 'Developer', 'Gateway routes separate API endpoints instead of calling every service for every request.', () => {
  const x = d([n('u', 'client'), n('g', 'api-gateway'), n('orders', 'service'), n('search', 'service')], [e('u', 'g'), e('g', 'orders'), e('g', 'search')]);
  const orders = run(x, sc({ flow: flow(x, { edges: ['u_g', 'g_orders'] }) })).ticks[0];
  const search = run(x, sc({ flow: flow(x, { name: 'Search', edges: ['u_g', 'g_search'] }) })).ticks[0];
  return { met: orders.nodes.orders.arrival === 100 && orders.nodes.search.arrival === 0 && search.nodes.orders.arrival === 0 && search.nodes.search.arrival === 100, actual: { checkout: orders.edges, search: search.edges } };
});
check('S05', 'Architect', 'Connecting a standby database provides failover or warns that failover is unsupported.', () => {
  const x = base(); x.nodes.push(n('replica', 'relational-db')); x.edges.push(e('app', 'replica'));
  const scenario = sc({ flow: flow(x, { routes: [{ from: 'app', policy: 'failover', targets: ['app_db', 'app_replica'] }] }), events: [{ at: 3, type: 'fail', node: 'db' }] });
  const r = run(x, scenario), trace = traceRequest(x, scenario, 3);
  return { met: r.ticks[0].nodes.db.arrival === 100 && r.ticks[3].nodes.replica.arrival === 100 && r.ticks[3].served === 100 && trace.ok && trace.trace.steps.some((step) => step.edge === 'app_replica'), actual: { primary: r.ticks[0].edges, standby: r.ticks[3].edges } };
});
const queueDiagram = (role = 'queue') => d([n('u', 'client'), n('q', role), n('a', 'service', { instances: 1, capacity: 10 }), n('b', 'service', { instances: 1, capacity: 90 })], [e('u', 'q', 'async'), e('q', 'a', 'async'), e('q', 'b', 'async')]);
check('S06', 'Platform engineer', 'Different-size queue consumers do not silently lose drained work.', () => {
  const r = run(queueDiagram()), t = r.ticks[2];
  const delivered = t.nodes.a.accepted + t.nodes.b.accepted;
  return { met: delivered === 100 && t.nodes.q.queueWork?.delivered === delivered && finite(r), actual: { consumersAccepted: [t.nodes.a.accepted, t.nodes.b.accepted], remaining: t.nodes.q.queue, ...t.nodes.q.queueWork } };
});
check('S07', 'Platform engineer', 'Every pub/sub subscriber receives its own copy of each message.', () => {
  const x = queueDiagram('pubsub'); x.nodes[2].sim.capacity = 1000; x.nodes[3].sim.capacity = 1000;
  const t = run(x).ticks[2]; return { met: t.nodes.a.arrival === 100 && t.nodes.b.arrival === 100 && t.nodes.q.queueWork.delivered === 200, actual: { a: t.nodes.a.arrival, b: t.nodes.b.arrival, work: t.nodes.q.queueWork } };
});
check('S08', 'Platform engineer', 'Consumer dependency failure retains/retries messages or reports failed jobs.', () => {
  const x = d([n('u', 'client'), n('q', 'queue'), n('w', 'service'), n('db', 'relational-db')], [e('u', 'q', 'async'), e('q', 'w', 'async'), e('w', 'db')]);
  const r = run(x, sc({ events: [{ at: 0, type: 'fail', node: 'db' }] }));
  const { verdict, queueFailures } = r.summary;
  return { met: verdict === 'breaks' && queueFailures === 3900 && r.ticks.every(t => t.served === 100), actual: { verdict, queueFailures, acknowledgedRequests: r.summary.served, queue: r.ticks[39].nodes.q.queue } };
});
check('S09', 'Developer', 'A cache failure falls back to the database and recovers.', () => {
  const x = base(); x.nodes.push(n('cache', 'cache')); x.edges.push(e('app', 'cache'));
  const r = run(x, sc({ events: [{ at: 5, type: 'fail', node: 'cache' }, { at: 10, type: 'recover', node: 'cache' }] }));
  return { met: r.ticks[5].nodes.db.arrival === 100 && r.ticks[11].nodes.db.arrival === 20 && r.ticks[5].served === 100, actual: { failedDbArrival: r.ticks[5].nodes.db.arrival, recoveredDbArrival: r.ticks[11].nodes.db.arrival } };
});
check('S10', 'Developer', 'A session cache alongside an orders database is not automatically treated as an orders read cache.', () => {
  const x = base(); x.nodes.push({ ...n('sessions', 'cache'), label: 'sessions' }); x.edges.push(e('app', 'sessions'));
  const independent = run(x, sc({ flow: flow(x) })).ticks[1];
  const bound = run(x, sc({ flow: flow(x, { caches: [{ lookup: 'app_sessions', origins: ['app_db'] }] }) })).ticks[1];
  return { met: independent.nodes.db.arrival === 100 && bound.nodes.db.arrival === 20, actual: { independent: independent.nodes.db.arrival, withBinding: bound.nodes.db.arrival } };
});
check('S11', 'SRE', 'Autoscaling respects warm-up and maximum instances.', () => {
  const x = base(); x.nodes[1].sim = { instances: 1, capacity: 50, autoscale: { min: 1, max: 4, threshold: 0.7, warmup: 10 } };
  const r = run(x, sc({ duration: 80 })); return { met: r.ticks[38].nodes.app.instances === 1 && r.ticks[39].nodes.app.instances === 3 && r.ticks.every(t => t.nodes.app.instances <= 4), actual: { before: r.ticks[38].nodes.app.instances, after: r.ticks[39].nodes.app.instances } };
});
check('S12', 'SRE', 'No-traffic scenarios do not claim a successful capacity test.', () => {
  const r = run(base(), sc({ load: [{ from: 'u', rps: [[0, 0]] }] })); return { met: r.summary.verdict !== 'handles', actual: { offered: r.summary.offered, verdict: r.summary.verdict } };
});
check('S13', 'SRE', 'Zero tolerated errors allows a run with exactly zero errors.', () => {
  const r = run(base(), sc({ expect: { errorRate: 0 } })); return { met: r.summary.verdict === 'handles', actual: { errorRate: r.summary.errorRate, verdict: r.summary.verdict } };
});
check('S14', 'SRE', 'Unsupported imported events are rejected instead of silently doing nothing.', () => {
  const x = base(); x.zones.push({ id: 'z', kind: 'region', label: 'z', x: 0, y: 0, w: 5, h: 5 }); x.nodes[1].zone = 'z';
  const r = simulate(x, sc({ events: [{ at: 1, type: 'slow', zone: 'z', latency: 10 }] }));
  return { met: !r.ok, actual: r.ok ? { before: r.result.ticks[0].p95, after: r.result.ticks[1].p95, explanation: 'Slow zone accepted by parser but applyEvent only slows nodes/roles.' } : r.errors };
});
check('S15', 'Developer', 'Independent source traffic rates are configurable in the scenario model.', () => {
  const x = base(); x.nodes.push(n('mobile', 'mobile')); x.edges.push(e('mobile', 'app'));
  const t = run(x, sc({ load: [{ from: 'u', rps: [[0, 80]] }, { from: 'mobile', rps: [[0, 20]] }] })).ticks[0]; return { met: t.offered === 100, actual: { offered: t.offered } };
});
check('S16', 'Developer', 'The preset traffic value is clearly a total or individually adjustable per source.', () => {
  const x = base(); x.nodes.push(n('mobile', 'mobile')); x.edges.push(e('mobile', 'app'));
  const built = buildScenario({ ...DEFAULT_CONFIG, steady: { on: true, rps: 100 }, sourceRates: { u: 80, mobile: 20 } }, x);
  const t = run(x, built.scenario).ticks[0];
  return { met: t.offered === 100 && t.nodes.u.arrival === 80 && t.nodes.mobile.arrival === 20, actual: { load: built.scenario.load, totalOffered: t.offered } };
});
check('S17', 'Architect', 'Product swaps preserve the role model and reproducible runs.', () => {
  const x = base(); const before = run(x); x.nodes[2].technology = { pack: 'oss', product: 'postgresql' };
  return { met: JSON.stringify(before) === JSON.stringify(run(x)), actual: 'Technology metadata does not alter simulated behavior or capacity defaults.' };
});
check('S18', 'Presenter', 'A traced request is reproducible at the same second and seed.', () => {
  const a = traceRequest(base(), sc(), 3, 2), b = traceRequest(base(), sc(), 3, 2); return { met: a.ok && JSON.stringify(a) === JSON.stringify(b), actual: a.ok ? a.trace.steps : a.errors };
});
check('S19', 'SRE', 'A cache cold/overload transition gives consistent aggregate and narrated success.', () => {
  const x = base(); x.nodes.push(n('cache', 'cache', { instances: 1, capacity: 10, hitRate: 1 })); x.edges.push(e('app', 'cache'));
  const scenario = sc({ duration: 2, events: [{ at: 0, type: 'fail', node: 'db' }] }); const rate = run(x, scenario).ticks[0].served / 100;
  let served = 0; for (let i = 0; i < 1000; i++) { const r = traceRequest(x, scenario, 0, i); if (r.ok && r.trace.served) served++; }
  return { met: rate === 0.1 && Math.abs(rate - served / 1000) < 0.05, actual: { aggregateSuccessFraction: rate, tracedSuccessFraction: served / 1000 } };
});
check('S20', 'SRE', 'A failed downstream dependency is distinguished from a healthy balancer target.', () => {
  const x = d([n('u', 'client'), n('lb', 'load-balancer'), n('a', 'service'), n('b', 'service'), n('db', 'relational-db')], [e('u', 'lb'), e('lb', 'a'), e('lb', 'b'), e('a', 'db')]);
  const t = run(x, sc({ flow: flow(x, { routes: [{ from: 'lb', policy: 'split', targets: ['lb_a', 'lb_b'] }] }), events: [{ at: 0, type: 'fail', node: 'db' }] })).ticks[0];
  return { met: t.served === 100 && t.nodes.a.arrival === 0 && t.nodes.b.arrival === 100, actual: { served: t.served, routes: t.edges } };
});
check('S21', 'SRE', 'A target explicitly assigned zero load-balancer weight receives no traffic.', () => {
  const x = d([n('u', 'client'), n('lb', 'load-balancer'), n('a', 'service'), n('b', 'service')], [e('u', 'lb'), e('lb', 'a', 'request', { share: 0 }), e('lb', 'b', 'request', { share: 0 })]);
  const t = run(x).ticks[0]; return { met: t.nodes.a.arrival === 0 && t.nodes.b.arrival === 0 && t.served === 0, actual: { a: t.nodes.a.arrival, b: t.nodes.b.arrival, served: t.served } };
});
check('S22', 'Developer', 'A cache drawn inline before a database reduces database traffic on hits.', () => {
  const x = d([n('u', 'client'), n('app', 'service'), n('c', 'cache', { hitRate: 0.8 }), n('db', 'relational-db')], [e('u', 'app'), e('app', 'c'), e('c', 'db')]);
  const t = run(x, sc({ flow: flow(x, { inlineCaches: ['c'] }) })).ticks[1]; return { met: t.nodes.db.arrival === 20, actual: { databaseArrival: t.nodes.db.arrival } };
});
check('S23', 'Developer', 'A CDN serves hits even when its origin fails.', () => {
  const x = d([n('u', 'client'), n('cdn', 'cdn', { hitRate: 0.8 }), n('origin', 'object-storage')], [e('u', 'cdn'), e('cdn', 'origin')]);
  const t = run(x, sc({ events: [{ at: 0, type: 'fail', node: 'origin' }] })).ticks[0]; return { met: t.served === 80, actual: { served: t.served } };
});
check('S24', 'SRE', 'A function scales from zero and includes a cold-start penalty.', () => {
  const x = d([n('u', 'client'), n('fn', 'function')], [e('u', 'fn')]); const r = run(x);
  return { met: r.ticks[0].nodes.fn.instances === 10 && Math.abs(r.ticks[0].nodes.fn.latency - r.ticks[1].nodes.fn.latency - 300) < 0.001, actual: { instances: r.ticks[0].nodes.fn.instances, cold: r.ticks[0].nodes.fn.latency, warm: r.ticks[1].nodes.fn.latency } };
});
check('S25', 'SRE', 'Region failure affects nested subnets and recovery restores service.', () => {
  const x = base(); x.zones = [{ id: 'r', label: 'r', kind: 'region', x: 0, y: 0, w: 8, h: 8 }, { id: 's', label: 's', kind: 'subnet', parent: 'r', x: 1, y: 1, w: 5, h: 5 }]; x.nodes[1].zone = 's';
  const r = run(x, sc({ events: [{ at: 5, type: 'fail', zone: 'r' }, { at: 10, type: 'recover', zone: 'r' }] }));
  return { met: r.ticks[5].served === 0 && r.ticks[10].served === 100, actual: { failed: r.ticks[5].served, recovered: r.ticks[10].served } };
});
check('S26', 'SRE', 'A short run with accumulating unfinished jobs does not claim the backlog is sustainable.', () => {
  const x = d([n('u', 'client'), n('q', 'queue')], [e('u', 'q', 'async')]); const r = run(x, sc({ duration: 20 }));
  return { met: r.summary.verdict === 'breaks' && r.summary.growingQueues.includes('q'), actual: { verdict: r.summary.verdict, remaining: r.ticks[19].nodes.q.queue, growingQueues: r.summary.growingQueues } };
});
check('S27', 'SRE', 'A scenario with delayed traffic still discovers single points of failure.', () => {
  const r = run(base(), sc({ load: [{ from: 'u', rps: [[10, 100]] }] }));
  return { met: r.summary.spofAt === 10 && r.summary.spofs.some(x => x.id === 'app'), actual: { spofAt: r.summary.spofAt, spofs: r.summary.spofs } };
});
check('S28', 'Developer', 'Traffic-free isolated blocks do not affect application results.', () => {
  const x = base(); const before = run(x); x.nodes.push(n('unused', 'warehouse'));
  const after = run(x); return { met: before.summary.served === after.summary.served && after.ticks[0].nodes.unused.arrival === 0, actual: { isolatedArrival: after.ticks[0].nodes.unused.arrival } };
});
check('S29', 'SRE', 'Events outside the run are rejected or reported as never executed.', () => {
  const r = simulate(base(), sc({ events: [{ at: 100, type: 'fail', node: 'app' }] }));
  return { met: !r.ok, actual: r.ok ? 'Imported event after duration accepted and silently never executed; preset UI rejects it.' : r.errors };
});
check('S30', 'Architect', 'Aggregate and narrated success agree for branches sharing one overloaded database.', () => {
  const x = d([n('u', 'client'), n('a', 'service'), n('b', 'service'), n('db', 'relational-db', { capacity: 100 })], [e('u', 'a'), e('u', 'b'), e('a', 'db'), e('b', 'db')]);
  const scenario = sc({ duration: 1 }); const rate = run(x, scenario).ticks[0].served / 100;
  let served = 0; for (let i = 0; i < 1000; i++) { const r = traceRequest(x, scenario, 0, i); if (r.ok && r.trace.served) served++; }
  return { met: rate === 0.25 && Math.abs(rate - served / 1000) < 0.05, actual: { aggregateSuccessFraction: rate, tracedSuccessFraction: served / 1000 } };
});
check('S31', 'Developer', 'CDN misses fail and are explained when the diagram has no origin.', () => {
  const x = d([n('u', 'client'), n('c', 'cdn', { hitRate: 0.6 })], [e('u', 'c')]);
  const scenario = sc();
  const r = run(x, scenario);
  const { warnings } = inspectSimulation(x, parseScenario(scenario, x).scenario);
  const traces = Array.from({ length: 40 }, (_, request) => traceRequest(x, scenario, 0, request).trace);
  const misses = traces.filter((trace) => trace.steps.some((step) => step.kind === 'miss'));
  return { met: r.ticks[0].served === 60 && misses.length > 0 && misses.every((trace) => !trace.served) && warnings.some((w) => w.includes('no origin')), actual: { served: r.ticks[0].served, misses: misses.length, warnings } };
});
check('S32', 'SRE', 'An explicit route keeps a fully cached target eligible when its origin fails.', () => {
  const x = d([n('u', 'client'), n('g', 'api-gateway'), n('c', 'cdn', { hitRate: 1 }), n('origin', 'object-storage'), n('b', 'service')],
    [e('u', 'g'), e('g', 'c'), e('c', 'origin'), e('g', 'b')]);
  const scenario = sc({ flow: flow(x, { routes: [{ from: 'g', policy: 'failover', targets: ['g_c', 'g_b'] }] }),
    events: [{ at: 0, type: 'fail', node: 'origin' }, { at: 2, type: 'hit-rate', node: 'c', value: 0.5 }] });
  const r = run(x, scenario);
  const traced = traceRequest(x, scenario, 0).trace;
  return { met: r.ticks[0].served === 100 && r.ticks[0].edges.g_c === 100 && r.ticks[2].edges.g_b === 100 && traced.served, actual: { cached: r.ticks[0].edges, partial: r.ticks[2].edges } };
});
check('S33', 'Developer', 'Checkout publishes only for successful required writes when a prerequisite is set.', () => {
  const x = d([n('u', 'client'), n('app', 'service'), n('db', 'relational-db', { capacity: 40 }), n('q', 'queue'), n('w', 'service')],
    [e('u', 'app'), e('app', 'db'), e('app', 'q', 'async'), e('q', 'w', 'async')]);
  const scenario = sc({ flow: flow(x, { after: { app_q: 'app_db' } }), events: [{ at: 3, type: 'fail', node: 'db' }] });
  const r = run(x, scenario);
  const failed = traceRequest(x, scenario, 3).trace;
  return { met: r.ticks[0].served === 40 && r.ticks[0].nodes.q.queueWork.enqueued === 40 && r.ticks[3].nodes.q.queueWork.enqueued === 0
    && failed.steps.some((step) => step.kind === 'prerequisite' && step.edge === 'app_q') && !failed.steps.some((step) => step.kind === 'queued'),
    actual: { success: r.ticks[0].served, enqueued: r.ticks[0].nodes.q.queueWork.enqueued, enqueuedWhileDown: r.ticks[3].nodes.q.queueWork.enqueued } };
});
check('S34', 'SRE', 'A continuous outage target catches a short total outage within the average error budget.', () => {
  const x = base();
  const scenario = sc({ duration: 200, events: [{ at: 50, type: 'fail', node: 'app' }, { at: 51, type: 'recover', node: 'app' }] });
  const r = run(x, { ...scenario, expect: { maxOutage: 0 } });
  const allowed = run(x, { ...scenario, expect: { maxOutage: 1 } });
  return { met: r.summary.errorRate === 0.005 && r.summary.verdict === 'breaks' && r.summary.longestOutage?.start === 50 && r.summary.longestOutage.duration === 1
    && allowed.summary.verdict === 'handles', actual: { errorRate: r.summary.errorRate, longestOutage: r.summary.longestOutage, verdict: r.summary.verdict } };
});
check('S35', 'SRE', 'Routers skip zero ready instances and an entirely cold routed pool can still scale.', () => {
  const x = d([n('u', 'client'), n('lb', 'load-balancer'), n('a', 'service', { instances: 0, capacity: 100, autoscale: { min: 0, max: 4, threshold: 0.7, warmup: 10 } }), n('b', 'service', { instances: 1, capacity: 200 })],
    [e('u', 'lb'), e('lb', 'a'), e('lb', 'b')]);
  const healthy = run(x).ticks[0];
  const cold = run(x, sc({ events: [{ at: 0, type: 'fail', node: 'b' }] }));
  return { met: healthy.served === 100 && !healthy.edges.lb_a && cold.ticks[29].nodes.a.scaling.warming === 2
    && cold.ticks[38].served === 0 && cold.ticks[39].served === 100, actual: { healthy: healthy.edges, warming: cold.ticks[29].nodes.a.scaling, recovered: cold.ticks[39].served } };
});
check('S36', 'SRE', 'Pending capacity is cancelled after a sustained drop in load.', () => {
  const x = base();
  x.nodes[1].sim = { instances: 1, capacity: 50, autoscale: { min: 1, max: 4, threshold: 0.7, warmup: 90 } };
  const r = run(x, sc({ duration: 160, load: [{ from: 'u', rps: [[0, 200], [35, 20]] }] }));
  return { met: r.ticks[29].nodes.app.scaling.requested === 3 && r.ticks[94].nodes.app.scaling.cancelled === 3 && r.ticks[119].nodes.app.instances === 1,
    actual: { requested: r.ticks[29].nodes.app.scaling, cancelled: r.ticks[94].nodes.app.scaling, instancesAfterOriginalWarmup: r.ticks[119].nodes.app.instances } };
});
check('S37', 'Developer', 'Every caller of a shared cache is accounted for on the same tick.', () => {
  const x = d([n('u', 'client'), n('lb', 'load-balancer'), n('a', 'service'), n('b', 'service'), n('c', 'cache', { capacity: 60, hitRate: 1 }), n('db', 'relational-db')],
    [e('u', 'lb'), e('lb', 'a'), e('lb', 'b'), e('a', 'c'), e('b', 'c'), e('a', 'db'), e('b', 'db')]);
  const r = run(x, sc({ load: [{ from: 'u', rps: [[0, 120]] }], events: [{ at: 0, type: 'fail', node: 'db' }] }));
  return { met: r.ticks[0].served === 60 && r.ticks[0].nodes.c.accepted === 60 && r.ticks[1].served === 60,
    actual: { cacheArrival: r.ticks[0].nodes.c.arrival, cacheAccepted: r.ticks[0].nodes.c.accepted, firstTickServed: r.ticks[0].served } };
});
check('S38', 'SRE', 'Vertical scaling changes capacity at the end of warm-up while preserving replicas.', () => {
  const x = base();
  x.nodes[1].sim = { instances: 1, capacity: 50, autoscale: { mode: 'vertical', min: 1, max: 4, threshold: 0.7, warmup: 10 } };
  const r = run(x, sc({ duration: 110, load: [{ from: 'u', rps: [[0, 100], [40, 20]] }] }));
  return { met: r.ticks[29].nodes.app.scaling.warming === 2 && r.ticks[38].served === 50 && r.ticks[39].served === 100
    && r.ticks[39].nodes.app.scaling.size === 3 && r.ticks[100].nodes.app.scaling.size === 1 && r.ticks.every((t) => t.nodes.app.instances === 1),
    actual: { warming: r.ticks[29].nodes.app.scaling, upgraded: r.ticks[39].nodes.app.scaling, downscaled: r.ticks[100].nodes.app.scaling } };
});
const regressions = rows.filter((x) => x.status !== 'met').map((x) => x.id);
const report = { generatedAt: new Date().toISOString(), engine: SIM_ENGINE, scope: 'Bounded executable audit, not exhaustive validation of all possible architectures. Personas are simulated reviewer perspectives, not interviews.', pairs, templates, expectations: rows, regressions, totals: { expectationChecks: rows.length, met: rows.filter(x => x.status === 'met').length, gaps: rows.filter(x => x.status === 'gap').length, errors: rows.filter(x => x.status === 'error').length, templateRuns: templates.filter(x => x.scenario).length } };
const folder = new URL('../artifacts/verification/', import.meta.url); mkdirSync(folder, { recursive: true });
writeFileSync(new URL('simulation-audit.json', folder), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ pairs, totals: report.totals, expectations: rows.map(({ id, status, actual }) => ({ id, status, actual })) }, null, 2));
if (regressions.length || pairs.invariantFailures.length || rows.some(x => x.status === 'error') || templates.some(x => x.status === 'error')) process.exitCode = 1;
