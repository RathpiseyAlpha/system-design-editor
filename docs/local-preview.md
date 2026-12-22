# Local preview

The current user-requested preview runs at **http://127.0.0.1:4320/**. Leave that preview running for the user.

- Home: `/`
- Sign in: `/signin/`
- Editor: `/app/`
- Simulator: `/app/?simulate=1`
- Host-driven embed: `/embed/?mode=view&origin=<host origin>`

This preview uses **local test accounts**: sign in with a display name. Any name opens that test account, so use it only
on this computer. The server restricts test-account mode to loopback. Real GitHub/Google login requires configured OAuth
apps; see [cloud deployment](cloud-deploy.md). Do not enable test-account mode in production.

## Restart from PowerShell

Run from the repository root. The path contains `&`, so invoke the installed tools directly.

```powershell
Push-Location apps/editor
node ../../node_modules/vite/bin/vite.js build
Pop-Location
Push-Location apps/cloud
node build.mjs
Pop-Location
$env:PUBLIC_URL = 'http://127.0.0.1:4320/'
$env:PORT = '4320'
$env:ARCHBOARD_DEV_LOGIN = '1'
$env:ARCHBOARD_PASSWORDS = '1'   # app accounts (decision 59); add $env:ARCHBOARD_SIGNUP_CODE to need a code
$env:ARCHBOARD_DB = 'data/local-preview.db'
$env:ARCHBOARD_STATIC = 'apps/editor/dist'
node --disable-warning=ExperimentalWarning apps/cloud/dist/server.js
```

Stop that process with Ctrl+C. Keep `data/local-preview.db`: it holds the user's local preview accounts and diagrams.
The service serves the build from disk; rebuild to show code changes. Visit the page again to get the new build.

For Vite hot reload without the cloud service, run `node ../../node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4319
--strictPort` from `apps/editor`. It still shows the home/editor pages; sign-in explains that online accounts are unavailable.

## Checks

`tools/check_pages.py` covers visitor-page navigation, template selection, sign-in retry, diagram carryover, signed-in
home, mobile/desktop layout and axe checks in both themes. Screenshots/report: `artifacts/verification/`.
`tools/check_sim.py` covers simulation, narrated hops, Node/browser equality, recovery, seed, autoscaling settings,
reduced motion, keyboard, four desktop sizes and both themes. `tools/check_cloud.py` covers the full account lifecycle.

Run account/browser tests against a **separate local service and disposable database**, not `data/local-preview.db`:
use port 4321 with `PUBLIC_URL=http://127.0.0.1:4321/`, `ARCHBOARD_DEV_LOGIN=1`, `ARCHBOARD_PASSWORDS=1`,
`ARCHBOARD_SIGNUP_CODE=check-code-2026` and an unused database path. Give `check_cloud.py` the same
`ARCHBOARD_SIGNUP_CODE` and `ARCHBOARD_DB` (for the reset-code check). Then run:

```powershell
python -u -I tools/check_pages.py http://127.0.0.1:4321/
python -u -I tools/check_sim.py http://127.0.0.1:4321/app/
python -u -I tools/check_cloud.py http://127.0.0.1:4321/app/
```

The cloud lifecycle test expects fresh test-account state. Stop test services afterwards; preserve useful reports and
screenshots. Current results are in [PROGRESS.md](../PROGRESS.md).

The layout, page, account and quality scripts accept `ARCHBOARD_QA_LOOK` set to `drafting`, `stress-lab`, or
`transit-map`. Start each account lifecycle test with a fresh disposable database. Use `check_quality.py --perf-only`
for isolated frame timing and `--ui-only` for the accessibility, keyboard, motion and offline checks.

## Mixed technologies

Select a block and use **Technology** in its inspector. Pick any AWS service, an exact open-source product, Generic or a
custom name. Search for products such as PostgreSQL, MinIO or S3 to add them directly. Zone technology is independent too.
The old whole-diagram pack controls are removed. Existing files retain their old appearance until individual choices are edited.

Run `python -u -I tools/check_technologies.py http://127.0.0.1:4321/` against the isolated test service for selection, history,
custom text safety, product click/drag, reload, file save/open, SVG export, legacy import, code view, online persistence,
request narration and four desktop sizes in both themes.

## Named flows, comparison and looks

1. Open **Simulate**, expand **Flows and traffic**, and enable **Use a named flow**. Name it, include the connections
   the flow uses, and set its source rates. A steady preset supplies the default rate for each source.
2. Review **Preflight** for unreachable connections and modeling assumptions. In **Routing and cache bindings**,
   configure route split or primary/standby behavior and select the database calls that a cache covers. A direct
   async call can be marked **Background** if the main request should continue when that call fails.
3. **Run** and **Step**. Save the scenario to keep the flow and its test conditions. Pin the baseline under **Compare
   and export**, change the design or conditions, run again, and export both results in one JSON file.
4. The **Look** menu switches between Stress Lab (the default), Drafting and Transit Map. Use the separate **Theme** control for
   Light, Dark or System. Both preferences persist. The same active run is available in 3D and Flat.

Run `node tools/audit_simulation.mjs` for the simulator matrix and `python -B -u -I tools/check_sim_flows.py
http://127.0.0.1:4320/app/` to replay the checkout, fault comparison, report download and look-switch test.

## Scaling and outage playback

In Simulate, select a compute block, turn **Autoscaling** on in its capacity panel and choose **Horizontal · replicas**
or **Vertical · capacity**. Set the bounds, threshold and warm-up, then run a load that exceeds the threshold for at
least 30 seconds. Scrub the timeline across the scale-up markers. Horizontal shows ready and warming replica cubes
inside the block's subnet when space is available. Vertical shows the same block growing while its instance count stays fixed.
Set **Max continuous outage (seconds)** to include a complete outage limit in the run verdict. Use **Run after** under
**Call shares and background** to wait for a required database call before publishing.

Playback browser check: `python -B -u -I tools/check_scaling.py http://127.0.0.1:4320/app/`.

## Resource calibration and cost

1. Select a provisioned compute or database block in **Simulate**, then open **Resource calibration**. Pick an EC2,
   DigitalOcean Droplet or Akamai Linode preset, or enter a custom instance's vCPU and RAM. Mix providers in one
   diagram. Each choice is saved independently of the block's software technology and icon.
2. Start with a workload assumption or enter your measurements under **Edit workload inputs**. CPU milliseconds are
   CPU service time per request. Time in flight is how long each request holds memory. Reserved RAM covers the OS and
   application before traffic. The lower of CPU throughput and RAM-supported concurrency determines sustained req/s.
   Clear **Use estimate in this simulation** to keep comparing the estimate while using a manual capacity.
3. Enter or override the USD rate per unit-hour and optional monthly cap per unit. Hourly-only prices work on
   provisioned blocks without a hardware estimate. Empty hourly rates are reported as unpriced. An hourly rate
   of zero is counted as an explicitly free unit.
4. Run the scenario and open **Resource cost** for the rate at the selected second, run cost, peak hourly rate, and an
   itemized 730-hour projection at the run average. The projection assumes the simulated utilization and scaling pattern
   repeats. It applies the cap to each modeled unit, reusing lower-numbered slots as the fleet scales. Simulated run
   cost and instant hourly rates use raw unit-hours. Compare runs with the same priced blocks using **Compare and export**.
5. Open **Storage and outbound transfer** on any service block to add these charges. For storage, enter the total
   allocated GiB and USD per GiB-month. The allocation remains billable while the block is idle or down, and stays
   fixed when replicas change. For outgoing transfer, enter average billable KiB per accepted operation and USD per GiB.
   Enter the bytes where the provider bills them. Requests rejected at that block contribute zero. An accepted
   operation can still fail downstream, so use its typical billable bytes when choosing the average.
   Enter zero explicitly for a free rate. Incomplete price and quantity pairs are surfaced in **Resource cost**.

Example with the starter Typical API assumptions (4 CPU ms/request and a 70% CPU target): a custom 2 vCPU, 2 GiB VM
estimates 350 req/s. A `t3.small` with the same hardware dimensions estimates 100 sustained req/s at its 20% CPU
baseline. Its preset unit rate, $0.0209/hour, projects to $15.26 for 730 hours on one instance. This is a CPU/RAM
planning model. Actual demand per request varies by application and hardware, and I/O, network and contention can be
tighter limits. Cost totals cover the configured prices. Optional allowances, tiers and CPU credits are described below.
Vertical upgrades project the base rate times the active capacity multiplier.

The EC2 T2, T3 and T3a presets use Linux/Unix On-Demand product tables for N. Virginia (`us-east-1`), checked
2026-11-22. Rates and hardware are snapshots saved in each diagram. Replace a rate to model another region or quote.
[AWS T2 reference](https://aws.amazon.com/ec2/instance-types/t2/),
[AWS T3/T3a reference](https://aws.amazon.com/ec2/instance-types/t3/),
[AWS CPU-credit baselines](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html).

DigitalOcean examples use bundled Regular plans. Linode examples use the base API rate and cap. Edit both values to
model a regional rate or quote. Shared CPU presets use the supplied CPU budget and workload; benchmark the target VPS
to account for hardware and contention. Compute charges follow the projection above. Provider minimums, hourly rounding,
month-to-month billing resets, and short-lived instance replacement can change an invoice.
[DigitalOcean Droplet pricing](https://www.digitalocean.com/pricing/droplets),
[Akamai Linode plans](https://api.linode.com/v4/linode/types?page_size=100),
[Akamai Cloud billing](https://techdocs.akamai.com/cloud-computing/docs/understanding-how-billing-works).

Browser check: `python -B -u -I tools/check_resources.py http://127.0.0.1:4320/app/`.

## Concurrent traffic and request policies

1. In **Flows and traffic**, enable **Use a named flow** and configure its connections and rates. Select **Add flow**
   to edit a second path using the same diagram. A named mix saves all flow definitions and schedules in one scenario.
   The steady input can be overridden for each source in each flow. The spike preset applies to the included sources.
2. Run the mix. **Named flow results** shows throughput and errors per flow at the shared bottleneck. Use **Flow to
   trace** to select a flow and then **Step**. All flows use the same physical capacity and backlog. A queue uses a
   shared consumer path. The union of the paths must be acyclic, including cache and prerequisite ordering.
3. Select a block and open **Request policy** to set a rate limit or wait for independent calls in parallel.
   Select a connection in Simulate to set its link delay or response timeout. Timeouts affect the caller, while
   accepted work still contributes to downstream demand. Estimated p95 uses modeled path delays. Mixed traffic
   weights these estimates by served attempts across flows and seconds.
4. Under **Flows and traffic → Request retries**, set the extra attempts and initial backoff. A failed attempt returns
   to its source in the same flow after the delay, doubling each time. Use this for operations safe to repeat.
   Attempt-based throughput and outage targets include the retries. **Retry results** separately shows recovery,
   exhausted attempts and work pending beyond the scenario. **Cancel run** stops an in-flight worker calculation.

## Transfer tiers and CPU credits

- Under **Storage and outbound transfer → Allowance and price tiers**, enter the included monthly transfer, then
  add successive tier sizes and prices. The base transfer price covers the remainder. Run cost shares the projected
  allowance and tiers in proportion to scenario duration. The selected-second and peak hourly figures use the raw
  base transfer rate.
- On a burstable EC2 profile, open **CPU credits** and choose Standard or Unlimited. Enter the starting credits per
  ready unit. Standard uses the balance to burst and throttles after depletion. Unlimited can continue above the
  baseline, tracks outstanding surplus, and estimates the monthly net surplus cost. The estimate uses one credit
  ledger per pool. The run charges modeled surplus over the earnings cap or when capacity is retired.
  [AWS CPU credits](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html) ·
  [AWS Unlimited behavior](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances-unlimited-mode-concepts.html) ·
  [AWS surplus rates](https://aws.amazon.com/ec2/pricing/on-demand/)

Browser check: `python -B -u -I tools/check_sim_policies.py http://127.0.0.1:4320/app/`.

## Walk through an application review

1. Run a scenario. In **Named flow results**, pick the flow to trace, then select **Present run** in the results.
   The review opens at second zero. Use **Flow** to focus another named path or **View** to inspect a zone.
   Scrub the time slider to step through a spike, outage or recovery. Flow metrics follow the selected path.
   Block and connection loads include all concurrent workloads.
2. To compare proposals, pin a baseline under **Compare and export**, change the scenario or design and run again.
   Select **Export HTML review** and **Download HTML review**. The preview identifies which flow is included.
   The file contains a flat diagram, recorded playback, scenario assumptions and any pinned baseline comparison.
   Open it directly from disk in a browser. Document and block notes are omitted. Service names, scenario details,
   resource settings and results are included, so review them before sending the file.
3. To make a draft from an application, choose **New → Import Docker Compose…** and open a single YAML file.
   Archboard previews one block per service, with network membership and any supported explicit hardware limits.
   Pick **Request**, **Async message** or **Data flow** for each confirmed connection, then choose **Open draft**.
   Add a traffic source before running. Network memberships and partial limits appear in block notes. When both
   vCPU and RAM limits are present on a calibratable block, Archboard pre-fills them with capacity calibration off.
   Enter your workload measurements before enabling it. Archive files, environment values, credentials and linked
   Compose files are outside this importer. Signed-in users get the same diagram autosave as with other new drafts.

Browser check: `python -B -u -I tools/check_review.py http://127.0.0.1:4320/app/`.

## Run a standalone simulation lab

1. Choose **New → Try the outage lab**, or open `/app/?lab=survive-a-zone`. **New → Open a lab file…** accepts an
   authored `archboard-lab` JSON file.
2. Read the brief, choose a scenario and select **Run**. Use **Step** to trace a request. In Design, edit the
   topology. In Simulate, select a block to change its instance count and permitted autoscaling settings.
3. Select **Check all** for a practice score across the fixed scenarios. The browser compares the current diagram
   against the lab's instance budget, locked settings, behavior and structural checks.
4. Saving the diagram lets you keep a proposal as a regular diagram file. To resume against a lab, open the lab,
   switch to Design, open the saved proposal, then go back to Simulate. An authenticated server caller can score the
   proposal with `POST /v1/check` and its trusted lab definition.

The reference starter and solution are in [challenges/labs](../challenges/labs). The editor bundles the starter.
