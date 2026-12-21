# Simulation audit for application teams

Reviewed 2026-11-21/22 (Asia/Phnom_Penh), engine `sim-2`, current uncommitted workspace on baseline `6548529`.

**Follow-up on `sim-10`.** All 42 prior probes pass. Added focused tests for a queue waking an entirely idle worker
pool, retaining pending work during warm-up, dispatching with the worker's available burst credits, and tracing
rejected optional work while the foreground request succeeds. The browser replay verifies the wake-up marker
and eventual message completion.

**Follow-up on `sim-9`.** All 42 existing probes pass. New policy tests cover Checkout and Search competing for
one database, shared queue acknowledgement and worker capacity, serial and parallel waits, traced timeouts,
shared rate limiting, bounded retry recovery, transfer allowances and tier pricing, and Standard versus Unlimited
CPU credit behavior. The tool is still an indicative architecture model. Provider-specific behavior and real
application-team usability remain separate validation steps.

**Follow-up on `sim-8`.** All 42 existing probes pass. Separate cost tests confirm that allocated storage accrues
through a failure and that a block's rejected operations add no outbound transfer. See decision 52.

**Follow-up on `sim-7`.** All 42 existing probes pass. The capacity model uses each block's saved hardware and
workload settings across providers. Separate tests cover per-unit monthly caps at different fleet sizes.

**Follow-up on `sim-6`.** All 42 existing probes pass. Separate resource tests check CPU-limited and memory-limited
capacity, the manual override, horizontal warm-up, vertical price multipliers, missing rates and model persistence.
See decision 50 for capacity and billing assumptions.

**Follow-up on `sim-5`.** The 42 probes include eight new acceptance cases (S31–S38). A CDN with a 60% hit
rate and no origin serves 60 of 100 requests, and misses show a dead end in Step. A routed fully cached CDN serves
100 after its origin fails. Shared cache contention is counted from the first tick. A checkout flow can publish only
after a required database call succeeds. An outage limit of zero detects one completely unavailable second even
when a 200-second run meets its overall error target. Ready-only routing preserves healthy traffic and can signal an
entirely cold pool to scale. Pending scale-ups are reconciled after sustained lower demand. Vertical scaling changes
capacity per replica at readiness while preserving replica count. In 3D and flat views, the user can scrub back through
those changes. See decision 49 for supported call ordering, the scaling policy, and the display limits.

**Latest follow-up on `sim-4`.** All 34 probes pass, with explicit flow settings for routing, optional async calls and
cache behavior. The matrix still runs all 3,675 role and connection combinations and 113 starter scenarios. It now checks
conservation of delivery copies, retries and expired work. Separate Checkout and Search runs are tested with different
gateway branches. The splitter reacts to a failed required database, and primary/standby switches both traffic and Step
to the standby. Pub/sub delivers twice when a publication has two subscriptions. Preflight reports assumed private
access. The editor can compare a saved baseline with a later run and export both as one experiment.

At `sim-4`, the model ran one named flow at a time. Decision 53 now supports mixed named journeys sharing capacity.
Actual database replication and real network access remain outside this verification. See decisions 48 and 53
for file compatibility and the routing and queue assumptions.

**November 22 follow-up on `sim-3`.** The original findings below are the `sim-2` baseline. The current audit meets
24 of 34 expectations. All 3,675 role and connection combinations and all 113 starter runs produced finite results
and passed the queue accounting invariants where applicable. The same audit command refreshes the JSON report.

| Corrected expectation | Result on `sim-3` |
|---|---|
| S06 unequal queue consumers | A 100-message dispatch delivers 10 to the smaller worker and 90 to the larger one. Deliveries rejected for capacity or queue space stay in the original queue. |
| S08 worker dependency failure | All 4,000 requests receive enqueue acknowledgements. The worker's failing dependency accounts for 3,900 background failures and the verdict breaks. |
| S19 transient cache overload | Aggregate success is 10%, versus 9.9% across 1,000 traced requests. Both use the same hit estimate. |
| S30 shared overloaded DB | Aggregate success remains 25%, versus 24.4% across 1,000 traces. Each branch makes its own call. |
| S12, S13, S26 verdicts | Zero load is inconclusive. Exactly zero errors meets a zero-error target. A short run with 2,000 accumulated messages breaks. |
| S14, S29 imported events | Unsupported targets and events that miss the last tick produce validation errors. |
| S27 delayed traffic | Single-point-of-failure analysis evaluates the first active load at second 10 in the delayed-load example. |

The 10 open probes are C04, S03, S04, S05, S07, S10, S16, S20, S21 and S22. They cover topology warnings,
optional async calls, endpoint routing, replica failover, pub/sub fan-out, explicit cache purpose, per-source preset
load, dependency-aware health, zero-sum routing weights and inline caching. The cache estimate can still lag for
shared contention. The queue model records acceptance and failure at each stage. It has no automatic post-acceptance
retries or dead-letter queue. The reported p95 remains a model estimate. See SPEC decision 47.

**Conclusion:** Archboard can explain a mixed-stack architecture and demonstrate simplified traffic, capacity and failure
behavior. It is not yet reliable enough to validate an application's architecture or predict production performance.
The issue is not only missing features: some currently supported shapes lose work or disagree between aggregate results
and narrated requests. Existing test-suite success must not be interpreted as professional simulation readiness.

This is an executable audit plus simulated reviewer perspectives, **not interviews with actual users**. The scenarios are
representative and bounded; no finite audit can cover every application, graph or combination of faults. No production
simulation behavior was changed during this audit. Proposed behavior below is a roadmap, not shipped functionality.

## Who this product should serve

The primary standalone audience should be people designing, building and explaining applications. Courses remain an
optional host integration, scheduled last. The core experience should use application and engineering language.

| Perspective | What I come here to do | What I expect before trusting the result |
|---|---|---|
| Application/backend developer | Explain checkout, login, search or upload; find where a request fails | Named request journeys, endpoint routing, calls per operation, optional dependencies, cache read/write behavior, errors and traces that agree |
| Software/solution architect | Compare designs and explain tradeoffs to a team or client | Mixed technologies, readable boundaries, explicit routing/failover, assumptions visible, baseline-versus-proposal comparison, exportable evidence |
| Platform engineer/SRE | Explore overload, scaling, AZ loss, slow dependencies and worker backlog | Conserved work, fault/recovery timing, retries/timeouts, queue completion metrics, per-journey objectives, worst intervals as well as totals |
| Technical lead/consultant | Walk someone through why a design exists and what happens when it fails | Saved presentation steps, understandable narration, named scenarios, before/after results, a portable diagram+scenario+assumptions bundle |
| Data/event engineer | Explain ingestion, subscriptions, consumers and processing lag | Distinct queue/pubsub/stream semantics, subscriber groups, offsets/lag, acknowledgements, retries/DLQ, completion separate from enqueue success |

The first coherent target is **developers and architects explaining an application and comparing explicit what-if
assumptions**. SRE and data-processing validation require the correctness and semantics work below. This is not a
capacity calculator, a security verifier, a cloud emulator or a substitute for a load test.

## Can any node connect to any node?

**Currently yes, between different existing blocks, regardless of their roles or products.** All 35 × 35 ordered role
pairs were accepted for each of request, async and data: **3,675 cases**. Same-role blocks are included; self-links are
not. The editor blocks a link to itself or a missing block, and reuses an existing same-direction connection rather than
adding a duplicate. The file parser checks endpoints/self-links but does not enforce role/protocol compatibility.

Request and async cycles can be drawn but simulation refuses them. This also rejects legitimate asynchronous feedback
loops; the error wording that requests “never end” is a limitation of this DAG model, not a fact about every cyclic system.
Data links are excluded from traffic and can form cycles. Zones can fail together, but private/public placement does not
enforce connectivity. Technology names and edge labels (HTTPS, SQL, etc.) do not establish protocol compatibility.

Recommended contract:

1. Keep drawing permissive: unusual architectures and conceptual relationships are legitimate.
2. Before simulation, show **blocking errors**, **warnings**, and **unmodeled relationships** separately, with affected
   blocks/edges and an explanation. A valid file is not necessarily a meaningful executable model.
3. Make connection intent explicit: synchronous call, routed alternative, optional/background work, queue publication,
   consumer/subscriber, replication or documentation-only relationship. Do not silently infer all of this from icons.
4. Warn about questionable relationships (private DB reached directly from a public client, no consumers, dangling paths,
   replicas without routing, async-to-service without defined semantics). Avoid a rigid vendor-to-vendor allowlist.
5. Unsupported behavior should be visible before Run; never silently turn it into a convincing “Handles it.”

## What was actually run

| Layer | Coverage | Result and meaning |
|---|---|---|
| Catalog connection matrix | 35 roles × 35 roles × 3 edge kinds | 3,675 accepted by editor, parsed and simulated; finite/nonnegative tick fields and bounded success/error rates. This establishes permissiveness and basic numeric invariants, not architectural validity. |
| Starter scenario matrix | All six nonblank starters; steady load, spike, every block failure/recovery, every zone failure/recovery, every active link cut/recovery, applicable DB slowdown/cache misses/backlog, combined spike+failure | 113 runs with finite/bounded outputs; blank starter recorded as no-source. A `breaks` verdict can be the correct result of an injected fault. |
| Persona acceptance probes | 34 concrete behavioral expectations | **14 met, 20 gaps**; no harness errors. Some gaps violate professional expectations while matching the existing deliberately simplified spec. |
| Existing regression suite | Full Vitest suite | **202/202 tests, 21 files passed**. |
| Actual browser | `check_sim.py` against local preview, isolated browser profile | **66/66 passed**: presets, worker/Node parity, Run/Step, recovery, timeline, save/open, capacities, keyboard, four desktop sizes, both themes and automated accessibility. |

Commands from repo root:

```powershell
node tools/audit_simulation.mjs
node --disable-warning=ExperimentalWarning node_modules/vitest/vitest.mjs run
python -u -I tools/check_sim.py http://127.0.0.1:4320/app/
node node_modules/typescript/bin/tsc -p tsconfig.json
```

The audit exits nonzero for harness errors, numeric-invariant failures or regressions in the ten addressed probes. **Exit zero does not mean acceptance gaps are
resolved**: inspect `totals.gaps` and the individual expectations. The JSON stores the exact examples and template results:
[machine-readable report](../artifacts/verification/simulation-audit.json),
[audit runner](../tools/audit_simulation.mjs).
Browser and unit logs are in `artifacts/verification/simulation-audit-{browser,unit}.log` (locally retained, ignored by git).
Browser captures: `../sim-check.png`, `../sim-check-dark.png`.

## Highest-priority findings: incorrect or misleading results

| ID / priority | Reproduced behavior | Why a professional user cares | Required acceptance criterion |
|---|---|---|---|
| S06 / P0 | Queue drains 100 messages to 10/s and 90/s workers, splits 50/50, workers accept only 60 total; remaining 40 disappear | Work conservation is broken | Track offered, enqueued, in-flight, completed, rejected/retried/dropped and remaining work; use explicit dispatch semantics and account for every message |
| S19 / P0 | Overloaded 100%-hit cache plus failed DB: first tick aggregate reports 100% success, 1,000 narrated samples report 8.6% | The explanation contradicts the result | Use one consistent cache acceptance/outcome model for aggregate and trace; test transient overload as well as steady state |
| S30 / P0 | Two branches share a half-accepting DB: aggregate success 25%, narrated samples 48.2% | Trace memoization and aggregate multiplication assume different correlations | Define whether repeated dependency calls are separate operations; apply that choice consistently |
| S14, S29 / P0 | Imported slow-zone event is accepted but has no effect; an event beyond duration is accepted but never executes | Saved/imported scenarios can appear to test faults they did not run | Reject unsupported targets/time ranges or explicitly report unexecuted events; align file and preset validation |
| S12 / P0 | Zero offered requests produces `handles` | An empty experiment looks like evidence | No-traffic/inconclusive result; do not report a capacity pass |
| S13 / P0 | Zero errors with an allowed threshold of zero produces `breaks` | A reasonable zero-error objective can never pass | Define inclusive/exclusive thresholds visibly; support zero tolerated errors without silently changing other thresholds |
| S26 / P0 | 20-second queue with no consumers accumulates 2,000 jobs and says `handles` | Short runs hide unprocessed work | Show remaining work and run sufficiency; do not equate enqueue acknowledgement with sustainable processing |
| S27 / P1 | A run beginning traffic at second 10 reports no SPOFs in a single-chain application | Failure analysis silently uses an irrelevant zero-load instant | Analyze an explicitly chosen active load/window and report that basis |

P0 means fix before presenting the simulator as dependable application validation. Updating these semantics should include
an engine version change, compatibility notes, targeted regressions, aggregate/trace parity and browser checks.

## Missing semantics and misleading defaults

| IDs | Reproduced scenario | Current behavior | Expected product capability |
|---|---|---|---|
| C04 | Client connects directly to a DB in a private subnet | Serves 100/100; no simulation topology warning | Flag the missing access/routing assumptions; do not claim network/security validation |
| S03 | Optional async logging destination fails | Customer success falls to zero | Explicit critical vs optional dependencies; direct async dispatch semantics |
| S04 | API gateway connects to orders and search | Both get all 100 req/s | Named journeys, endpoint routing and a workload mix; intentional fan-out separate from alternatives |
| S05 | App connects to primary and standby DB | Primary failure still fails all requests | Explicit primary/replica routing and failover; drawing a second DB must not imply resilience |
| S07 | Pubsub topic has two subscribers | Each receives 50 of 100 messages | Publish a copy per subscription; separate competing-consumer groups from fan-out |
| S08 | Queued worker depends on failed DB | `handles`, stable queue, no job-failure count | Completion, acknowledgements, retry and DLQ outcomes distinct from enqueue success |
| S10 | App calls a sessions cache and orders database | Orders DB traffic falls from 100 to 20/s | Explicit cache binding and operation type; session cache must not erase unrelated DB work |
| S16 | Two clients with preset 100 req/s | 200 total req/s | Per-source rates and visible total; file model already supports independent rates (S15) |
| S20 | Balancer target is alive but its DB is down | Half the requests still go to that target and fail | Configurable health-check scope/timing; no implicit promise of dependency-aware failover |
| S21 | Both balancer weights set to zero | Each still gets 50 req/s | Reject/flag zero-sum weights or explicitly configure fallback |
| S22 | App → cache → DB, hit rate 80% | DB still receives all 100 req/s | Explicit inline/read-through versus cache-aside mode, with supported shapes explained |

These are not all “bad algorithms”: several follow decision 39 exactly. The product needs a clearer executable model,
not just more tests that assert today's behavior. Global role/product allowlists would not solve these ambiguities.

## Behavior that met the tested expectations

C01 self/missing/duplicate edge handling; C02 cycle refusal; C03 excluded data links; S01 capacity rejection; S02 replica
failure behind a balancer; S09 cache-failure fallback and recovery; S11 autoscaling threshold/warm-up/max; S15 independent
source rates in scenario files; S17 product-independent, reproducible results; S18 deterministic narrated request; S23 CDN
hits during origin failure; S24 function scaling/cold start; S25 nested-region failure/recovery; S28 isolated blocks.

Each is verified for the specific scenario in the runner. These passes do not imply complete coverage of every related
topology, timing, parameter combination or external product behavior.

## Additional expectations from the initial review

The follow-ups above record what has since shipped. This section preserves the initial review's scope.

- **Latency and SLOs:** current p95 is twice the modeled source-chain latency, followed by a percentile over ticks. It is
  not a request latency distribution. Serial calls, parallel fan-out, timeout budgets, tail amplification and network
  jitter need explicit treatment. Rename the current metric as an estimate; do not imply measured production p95.
- **Observed capacity:** allow users to supply assumptions from their application's tests. AWS/PostgreSQL/custom labels
  deliberately do not change capacity. Hardware, indexes, query mixes, payload bytes and product guarantees are not modeled.
- **Retries and degradation:** timeout, retry/backoff, circuit breaker, rate limiting, fallback, idempotency and retry storms
  need distinct semantics. A 10% `share` is not a retry policy or an optional dependency.
- **Persistence and replication:** consistency, write durability, replication lag, transactions, RPO/RTO and replica
  promotion are not modeled. Data edges carry no simulated replication traffic.
- **Streams and scheduled jobs:** offsets, partitions, ordering, replay and cron-driven workloads are absent. New work
  enters only through client-category sources; jobs cannot independently inject load today.
- **Security and networking:** protocol labels, subnets, WAF, identity, NAT and secrets are illustrative capacity/dependency
  roles, not packet routing, access policies or authentication decisions.
- **Comparison and sharing:** users need baseline/proposal comparisons, saved named experiment sets, annotated results,
  a diagram+scenario+engine-version bundle and accessible explanations. Existing separate diagram/scenario files and SVG
  exports help, but a complete experiment report and independent read-only share-link service are absent.
- **Limits and failure UX:** maximum 200 blocks/400 edges, 3,600-second scenarios, huge load, disconnected cycles, cancellation,
  invalid imports and worker errors merit additional boundary/soak tests. This audit does not claim full limit coverage.
- **Human validation:** recruit actual application developers/architects/SREs for think-aloud tasks. Persona simulation
  cannot establish usability, demand or whether people correctly interpret the model's limits.

For a live session, have an app developer isolate Checkout and Search, then run them together and explain why
the shared database or gateway becomes a bottleneck. Have an SRE shorten a timeout, compare zero and two retries
under a fault, and identify the additional load and remaining recovery work. Have an architect compare an EC2
baseline against burst credits and tiered transfer, then explain which assumptions must be measured before making
a sizing or purchasing decision. Record any task where the participant needed help and the estimate they inferred.

### Local workload measurement (2026-11-22)

Two separate Docker rehearsals each issued 1,600 authenticated reads of a saved-diagram list across 24 synthetic test
accounts. The service used one Docker CPU and a 256 MiB memory limit. Both runs served about 200 req/s without HTTP
errors. Observed p95 was 3.4 ms in the first run and 22.0 ms in the second. The model used measured CPU time minus idle,
sampled process RSS, measured p95 as the request holding time, and an assumed 64 KiB of memory per request. At a 70% CPU
target, the estimated CPU-bound capacity ranged from 264 to 507 req/s. Both model runs accepted the full observed rate.
These measurements exercise a real Archboard API path at one offered load. Peak capacity, multi-endpoint workloads,
and professional-user usability remain open. See [the second run's calibration report](../artifacts/verification/application-workload-calibration.json).

For the architecture review pilot, ask a participant to open and present a Checkout run with the Search workload still
active. Have them explain the difference between the selected flow's throughput and shared block load, locate the
backlog and first ready replica, and open their exported review offline. Record unaided completion, required hints and
the assumptions the participant thinks the export supports.

## Recommended next work, in order

1. **Correctness and honest results:** resolve P0 findings; label assumptions, numerical approximations and unsupported
   behavior before Run; distinguish successful requests, acknowledged jobs, completed jobs and inconclusive experiments.
2. **Explicit application journeys:** named entry point, source rate, route probabilities, mandatory/optional/parallel calls,
   cache bindings and trace semantics. Explain checkout separately from browsing/search/login.
3. **Distinct message/failover models:** queue versus pubsub versus stream, job completion/retry/DLQ, primary/replica
   selection, failover and health checks. Ship only semantics with clear accounting and repeatable tests.
4. **Explain and compare:** baseline versus alternative, saved scenarios, annotated timeline and portable experiment report.
5. **Calibrate and validate:** user-supplied measured assumptions, sensitivity sweeps, explicit uncertainty, real-user sessions.
6. **Optional education/labsite work last**, preserving the existing user-directed priority.

Suggested acceptance walkthrough: “I model browse (70%), checkout (20%) and login (10%); select checkout; explain every
call; run baseline; fail a zone; show errors and recovery; compare a second design; export the diagram, assumptions,
scenario and results together.” This is the professional product goal, not a claim of current support.
