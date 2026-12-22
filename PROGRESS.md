# Archboard progress

Start here for project status. `SPEC.md` defines scope and decisions; this file records completion, remaining work and
verification. Read only the relevant spec section and source files when picking up a task.

**Connections in midair and nameplates on zones (2026-12-22, decision 65; not deployed).** Lines have a colour of their own,
run at half block height in 3D with a shadow on the floor, and end in an arrowhead nothing covers, or a round arrow where
there is no room. A zone's name is a coloured plate on the zone's own edge. The layout is in `canvas/lines.ts` (pure:
`lineShapes`, `platesFor`, `trafficRuns`) and `canvas/geometry.ts` (`routeLines`, `placeLabels`); the drawing is `LineGroup`,
`ZonePlate`, `BlockSigns` and `Ports` in `canvas/parts.tsx`. Labels, plates and traffic dots keep clear of arrowheads, and a
label stays by its own line. `check_lines` covers it; `check_quality` now also times dragging one of 150 blocks.
Seen, not changed: in Simulate at some sizes, Fit leaves the lowest part of the diagram under the Run bar.

**Fit, Full screen and Present (2026-12-22, decision 64; not deployed).** Fit has a new icon and its name, the corner brackets now
mean Full screen (new, `ui/fullscreen.tsx`), and Present is in the top bar in Simulate too, where it replays the run and runs
the scenario first if needed. Also fixed: on a phone the zoom bar overlapped the Run bar by 12 px. `tools/check_view.py`.

**Shared diagrams were stuck in dark mode (fixed 2026-12-22; not deployed).** `/share/<id>` is served from the embed's page
shell, which never applied the saved theme, and the shared page had no theme control, so a computer set to dark always
showed it dark, even after choosing Light in the editor. The shell now applies the saved theme before the first paint (for
`/share/` only), and the shared bar has the editor's own theme button (`ui/ThemeButton.tsx`, used by both).
`tools/check_share.py` covers it; it fails on the build before the fix. Also fixed: in a host's editable frame the first
click on the theme button did nothing when the theme saved in the editor differed from the page, because the store started
from the saved theme. It now starts from the theme on the page (`readTheme`), checked in `tools/check_view.py`.

**Every AWS service (2026-12-22, decision 63; on `main`, not deployed).** The palette and the
Technology setting now find all 307 AWS services and 187 parts of services by name, abbreviation or purpose, each with its
official icon (six services have none in AWS's package), and Enter adds the best match. The list is `tools/aws_catalog.txt`; one role,
`network-gateway`, was added. `check_technologies` covers search, Enter, logos, reload, text view and SVG export.
**Before a deploy, run `tools/fetch_icons.py` again on the server**, or the new services show line icons. See the
verification results in the table below.

**Stress lab is the default look (2026-12-22, decision 62, merged to `main`; not deployed).** New
visitors, embeds, share links and downloaded review files open in Stress lab; Drafting and Transit map stay in the Look
menu, and Drafting is now saved when chosen. Exported pictures embed the fonts of the look on screen. Also fixed, an older
bug in all three looks: the text in the home and sign-in pictures was black in dark mode, because the colour was set for
the editor's canvas only. `check_pages` now measures that text in every look and theme (axe cannot judge text in an SVG).

**Production accounts (2026-12-22, decision 59).** Username and password registration is open. GitHub and Google
are disabled. Verified sign-up, sign-out, sign-in and test account deletion in Chrome on the public site. Verified
signed-out SVG export, link creation, viewing in a second browser context, revocation and continued access to the
existing public example. The sign-in page explains guest sharing and only suggests linked accounts when available.
`npm run typecheck` and `npm run build` passed. Chrome checked sign-in, registration and reset on the local build
in both themes at five viewport sizes. OAuth remains unconfigured.

**Read-only sharing (2026-12-22, decision 61).** Share or File → Share diagram creates a snapshot. The public viewer
supports zoom, projection, rotation and presentation. Guest management uses a private cookie on the creating browser.
Account links belong to the account. The server stores snapshots separately from private diagrams in schema 3.

Last reviewed: **2026-12-18 (Asia/Phnom_Penh)**. Baseline: **`f5cad57` on `main`**, plus Decision 58 UI redesign:
bundled `Instrument Sans Variable` editorial landing page (`/`, `/signin/`) built on Archboard's existing 3-Look design
tokens (leaving the isometric SVG renderer and Drafting / Stress Lab / Transit Map looks untouched) and a two-tier
traditional desktop editor menu bar (`File`, `Edit`, `View`, `Arrange`, `Labs`, `Help` + focused tool strip with icon-only
`Theme`, `Undo`, `Redo`, `Rotate view`, `Fit to screen`, direct `Notes` tab, and unobstructed canvas).
TypeScript (`tsc`), all 250 Vitest unit tests (including `looks.test.ts` and `example.test.ts`), Vite production build,
and all 14 headless Chrome browser E2E suites (`check_pages` 24/24, `check_cloud` 52/52, `check_editor` 57/57,
`check_layout` 104/104, `check_quality` 54/54, `check_embed` 10/10, `check_learn` 53/53, `check_technologies` 41/41,
`check_sim` 69/69, `check_sim_flows` 48/48, `check_sim_policies` 16/16, `check_resources` 29/29, `check_scaling` 17/17,
`check_review` 36/36) passed.
Docker daemon was offline on this host during the 2026-12-18 audit (Docker images were last verified 2026-11-22). Real
provider OAuth, public deployment, release naming, and Labsite integration remain pending.

**App accounts (2026-12-21, decision 59, merged to `main`):** a student can create an
account with a username and a password (no GitHub or Google needed) and later link GitHub and Google to it from the
account menu (**Sign-in methods…**); any linked way signs in to the same account. Sign-up can need a code
(`ARCHBOARD_SIGNUP_CODE`); a forgotten password is reset with the instructor's one-time code (`dist/reset-password.js`)
or through a linked provider. Schema 2 moves existing sign-ins into `identities`. Verified locally: `tsc`, 271/271
Vitest tests, editor and cloud builds, `check_cloud` 180/180 and `check_pages` 24/24. Real OAuth linking is
unverified (no OAuth app yet).

**Latest saved simulation audit (2026-12-18):** `sim-10` meets all 42 existing executable application-team probes when
explicit flow settings are used where appropriate. The [saved report](artifacts/verification/simulation-audit.json)
records the results. See [the application-team audit](docs/simulation-product-audit.md) for the model's limits.

## At a glance

| Area | Status | Evidence / entry point |
|---|---|---|
| Mixed technology stacks | Built: per-block/zone choices, product search, custom names, legacy compatibility | `catalog/packs.ts`, `ui/TechnologyPicker.tsx`, engine `technology` metadata |
| M0: design and specification | Built; home/sign-in designs approved and implemented | `design/design-system.html`, `design/tokens.css`, SPEC sections 11-12 |
| M1: editor core | Built | `apps/editor/src/canvas/`, `state/`, `ui/`; `packages/engine/src/format.ts` |
| M2: text and presentation tools | Built. The latest local Chrome run met the 150-block budget for all three looks. | `code/`, `layout/`, `notes/`, `present/`, `embed/` under `apps/editor/src/` |
| M3 / v2: learning mode | Editor and checker built; real host/classroom work pending | `learn/`, `packages/engine/src/rules.ts`, `apps/checker/`, `challenges/` |
| M4 / v3: simulator | Built: concurrent named flows, request policies, narrated Step, scaling, mixed-provider calibration and resource costs | `packages/engine/src/sim.ts`, `apps/editor/src/sim/`; SPEC section 13 and decisions 47–55 |
| Architecture reviews | Built locally. Application-team review pending. | Present run, offline HTML review, Compose import. See decision 56. |
| M5 / v4: simulation labs | Standalone lab and authoritative checker built. Classroom gate deferred. | SPEC section 14, `packages/engine/src/lab.ts`, `challenges/labs/` |
| Accounts and online saving | Username and password live in production. GitHub and Google disabled. | `apps/cloud/`, `apps/editor/src/cloud/`, `docs/cloud-deploy.md` |
| Home and sign-in pages | Built | `/`, `/signin/`, `/app/`; `apps/editor/src/pages/` |
| Looks (decisions 46, 48 and 62) | Built: Stress Lab (default), Drafting and Transit Map, each with light/dark and switching in the editor | `design/looks/`, `design/design-system.html`, `ui/TopBar.tsx`, `canvas/parts.tsx` |
| Public release | Pending | Real provider login, hosting, licence and name decisions below |

“Built” means implemented in the local source. Historical browser results are described in `CLAUDE.md` and the spec;
only the checks in the verification table below were rerun for this review.

## Completed foundation

- [x] Isometric editor: blocks, zones, connections, inspector, pan/zoom, rotation, keyboard routes, undo/redo, autosave,
  templates, JSON files, PNG/SVG export, light/dark themes and laptop/monitor layouts.
- [x] Independent technology choices from Generic, AWS and Open source catalogs, plus custom names, over a vendor-neutral diagram. AWS assets are fetched, not committed.
- [x] Diagram as code with two-way sync, ELK auto-layout, flat view, Markdown notes and Present mode.
- [x] Read-only/edit/learning embed protocol, rule engine, authenticated checker service and one reference challenge
  (`shop-survives-a-zone`), exercised by a stand-in host.
- [x] Rate-based simulation engine, scenario files, presets, worker execution, Run/pause/scrub/speed controls, canvas load
  display, results/verdict and per-block capacity settings.
- [x] Cloud service and editor sync: provider integration code, online diagrams, conflicts, offline buffering, sign-out
  cleanup and account deletion. Real provider login is still unverified.
- [x] App accounts (decision 59): username and password (scrypt), sign-up code, rate limits per username and address,
  linking and unlinking providers (never the last way in), the instructor's reset code, a linked provider replacing a
  forgotten password, schema 2 migration. Checked with test accounts standing in for GitHub and Google.

## Remaining work

**Priority: complete the standalone app and release preparation before any labsite integration.** Labsite is the last work track, by the user's instruction on 2026-11-21.

### Completed in this implementation: M4 simulator and visitor pages

- [x] Request tracing at the paused second, narrated with each block's chosen technology, highlighted block/connection,
  Back/Next hop, next request and visited-hop history.
- [x] Seeded cache/share/overload choices, healthy-target rotation and matching Node/browser traces; the rate model is
  unchanged by seed. Current engine version is `sim-10` (decisions 47–55).
- [x] Recovery timing for spikes, failed blocks/zones/regions, slow databases, cache misses, queue backlog and cut links.
  Recovery restores the block's configured hit rate and normal consumer speed; queued work is retained.
- [x] Config edits invalidate a run; obsolete worker results are ignored. Autoscaling exposes threshold and warm-up.
- [x] Calibrate provisioned block capacity from hardware and workload. Choose EC2, DigitalOcean, Linode or custom
  hardware per block. Cost results track provisioned units across playback, apply monthly caps, and flag missing prices. See decisions 50–51 and
  [the local preview guide](docs/local-preview.md#resource-calibration-and-cost).
- [x] Estimate per-block storage and outbound transfer. Results separate usage from compute and surface incomplete
  assumptions. Included transfer, graduated outbound rates and AWS burst-credit estimates are available under
  decisions 52 and 54. Billing minimums and invoice-specific rules remain outside the projection.
- [x] Home and sign-in pages using the shared SVG renderer, working template links including the mixed-stack starter, themes, mobile layouts,
  signed-in landing state, retry state and root-relative API routing from nested pages.
- [x] Local test-account sign-in carries the current diagram to the editor and saves it online. Real provider login remains
  pending configuration, not claimed as tested.

Start: SPEC 13 and decisions 42-44; `apps/editor/src/sim/`, `packages/engine/src/sim.ts`, `apps/editor/src/pages/`.
Local routes and restart commands: [local preview](docs/local-preview.md).

### SVG that carries its diagram (decision 60, 2026-12-21)

- [x] Export SVG picture embeds the diagram file in `<metadata id="archboard-diagram">`; File, Open a file (JSON or SVG)
  reads it back. Engine: `packages/engine/src/svgfile.ts` (`embedDiagramInSvg`, `diagramTextFromSvg`, `parseDiagramFile`),
  9 tests with hostile labels, CDATA and size limits. Browser: `tools/check_editor.py` 13b2 (same file as the autosave,
  draws as a plain `<img>`, no outside references, reopens, picture-only SVG refused). 62/62 at 1280 × 720 on 2026-12-21.
- [ ] Not built: a PNG that carries the diagram (a PNG text chunk), and choosing the look or theme for an export.

### Mixed technologies (decision 45)

- [x] Remove the global Generic/AWS/Open source tabs/selects from the editor and landing page.
- [x] Choose a technology independently for each block, with source-grouped product options and custom names. Zones choose Generic/AWS independently.
- [x] Product-name search and palette drag/drop add the exact technology, not just its generic role.
- [x] Preserve technology metadata through JSON, diagram-as-code (`[tech: aws]`, `[tech: "oss:postgresql"]`), history, autosave, online storage, SVG export and simulator narration.
- [x] Existing `show` and `product` fields keep legacy files looking as before. Explicit technology choices override that fallback. The engine's technology source is a namespace identifier, not a vendor dependency.
- [x] Add a mixed-stack starter and update the landing/design reference; roles, simulation and grading remain unchanged by presentation choices.

Entry points: `apps/editor/src/catalog/packs.ts`, `ui/TechnologyPicker.tsx`, `ui/Palette.tsx`, engine `format.ts`/`text.ts`.
Browser coverage: `tools/check_technologies.py`; screenshots/report in `artifacts/verification/`.

### Looks as themes (decision 46)

- [x] Part 1: `design/looks/stress-lab.css` and `transit-map.css` set every colour token of `tokens.css` for light and
  dark (checked by `styles/looks.test.ts`), plus their own type, corners and shadow tokens. Drafting (v1) stayed the default until decision 62.
- [x] New shared tokens with no visible change in Drafting: `--font-code`, `--font-display`, `--r-button`, `--pop-k` /
  `--pop-2` / `--pop-3` / `--pop-xs`, `--drop-fill`, `--press`. Hand-written offset shadows in `app.css` and `pages.css`
  now use them; the code view and code in notes use `--font-code`.
- [x] Look menu (icon button with a real select over it, like the account menu) in the top bar; kept in
  `archboard:look`; applied before first paint in `/`, `/app/`, `/signin/` and by the store in `/embed/`.
- [x] Fonts: `src/styles/fonts.ts` imports every face (Barlow, Barlow Condensed, IBM Plex Mono, Overpass, Overpass Mono added at 5.3.0).
- [x] Fix: a primary link button on the home and sign-in pages now uses `--marker-ink` (it inherited the page text colour).
- [x] Check all three looks with `tools/check_layout.py`, `check_pages.py` and `check_cloud.py`. The signed-in bar
  fits in Design and Simulate at every supported desktop size in both themes, including 1280 × 720. Keep at least
  140 px for the title at those sizes regardless of the look's font metrics.
- [x] Show all three look palettes on `design/design-system.html` using its Look switch.
- [x] Stress Lab canvas gauges, overload marks, failed-zone outlines and a served-share timeline. Transit Map station
  signs, bevelled tracks, trains and line status. Both use the existing 3D and flat geometry.
- [ ] Embed API: let a host choose the look (SPEC section 8.1), if wanted.

### Simulation correctness and application-team readiness (before expanding labs)

- [x] Audit every role pair/edge kind (3,675), all nonblank starter fault/recovery scenarios (113 runs), and developer,
  architect, SRE/platform and presenter expectations (42 probes). Repeat with `node tools/audit_simulation.mjs`.
- [x] P0: conserve queued work with unequal or shared consumers and full downstream queues. Report failed work after acceptance separately from request acknowledgements.
- [x] P0: use identical cache hit estimates in aggregate and Step. Model repeated shared-dependency calls independently.
- [x] P0: reject imported events with incompatible targets, parameters or timing. Show inconclusive zero-load results, support zero tolerated errors, and surface short or stalled backlogs.
- [x] P1: preflight errors and model assumptions. Include connections, choose individual rates and name and save a flow.
- [x] P1: optional background calls, explicit cache binding and inline misses, weighted routes and primary/standby failover.
- [x] P1: separate queue, pub/sub and retained stream behavior with modeled retry, expiry and completion/handoff counts.
- [x] P1: report the first active load used for single-point-of-failure analysis and label p95 as a modeled estimate.
- [x] P2: baseline/proposal comparison and portable experiment reports.
- [x] Fix CDN origin handling. Misses without an origin fail, and fully cached targets remain eligible for explicit routes.
- [x] Add opt-in call ordering after a required terminal database operation, and a continuous total-outage limit.
- [x] Route to ready capacity and reconcile pending launches after sustained lower demand. A wholly cold pool can
  receive a scaling demand signal while its upstream requests fail.
- [x] Reconcile shared cache lookups on the same tick before forwarding misses to fallback targets.
- [x] Add vertical scaling and separate playback visuals. Horizontal animates replicas inside the original zone and
  vertical resizes the source block. The saved diagram preserves its topology.
- [x] Run up to eight named workloads against the same capacity and queues. Save their distinct paths and load
  schedules and trace a chosen flow.
- [x] Set per-block rate limits, serial or parallel waits, response timeouts, and bounded request retries with
  exponential backoff. Cancel an in-progress run. Decision 53 records attempt accounting and latency assumptions.
- [x] Wake horizontal worker pools from zero when their broker has pending work. Preserve the backlog during warm-up.
  Plan delivery with available burst credits and narrate background admission failures. See decision 55.
- [x] Calibrate a measured local application workload. Both Docker rehearsals completed 1,600 authenticated
  diagram-list requests at about 200 req/s with zero errors. The latest p95 was 22.0 ms and the calibrated model
  projected 263.6 req/s with a 70% CPU target. Earlier measurements projected 506.8 req/s. Both model runs
  served the observed rate. Saturation was outside these measurements.
- [ ] Real professional-user sessions. The executable personas cover modeled scenarios.
- [ ] Full protocol/network behavior, provider replication semantics and detailed stream replay are beyond the
  standalone planning model documented in the audit.

Details and reproduction IDs: `docs/simulation-product-audit.md`. Latest executable evidence:
`artifacts/verification/simulation-audit.json`. Scenario format is still v1. Decisions 47–55 describe the simulator
changes and the validation rules. The user narrowed this pass to the simulator and look switching.

### Architecture review workflow

**Goal:** An application developer or SRE can show how a request moves through their system, explain what changes
during a spike or outage, and give reviewers enough information to repeat the walkthrough. Start locally with one
Checkout flow. Keep Labsite integration in the final track below.

- [x] **1. Play a named simulation in Present.** Use **Present run** in the results of a completed simulation. Open on an
  overview, let the presenter choose a named flow, and focus the relevant nodes and edges as they step or scrub.
  Show the simulation time, active load or fault, and an explanation drawn from the recorded outcome. Use the
  existing zone views for drill-down and add a way back to the overview. Start in the existing Present controls and
  reuse `apps/editor/src/sim/store.ts`, `apps/editor/src/sim/trace.ts` and the current scaling playback. Keep the run's
  diagram and scenario paired with its result so later edits cannot change what the presenter sees.
  **Done when:** On Checkout with concurrent Search traffic, a presenter can replay normal service, queue buildup
  under a spike, replica warm-up and recovery. The timeline, highlights and narrated outcomes agree with Simulate,
  including after scrubbing backward. Keyboard and reduced-motion behavior work in both themes. The diagram remains
  editable on return with its original topology.
- [x] **2. Export a read-only review.** The comparison area in `apps/editor/src/sim/Experiment.tsx` offers a
  self-contained HTML export. Keep the existing JSON report available. Capture the diagram, selected flow, scenario
  inputs and assumptions, engine version, recorded playback and any pinned baseline. The current v1 JSON timeline
  stores aggregate metrics, so capture the per-flow and per-node playback data explicitly for the review. Keep the
  initial viewer focused on the selected flow, the timeline and the comparison. Identify estimates and partial price
  coverage, and preview which fields go into the export. Omit private notes by default and render user text safely.
  **Done when:** A reviewer opens the file directly in a fresh browser with networking off, replays the same run,
  and sees the same comparison values as the editor. Verify exports with and without a baseline, different price
  coverage, and diagrams whose labels contain markup. The file opens without an account or local server.
- [x] **3. Draft a diagram from a local Compose file.** Open **New → Import Docker Compose…** to preview a single
  `compose.yaml` or `compose.yml`. The preview maps
  services, image names and network memberships. Import explicit CPU and memory limits as editable resource hints
  when present. Present `depends_on` as a startup dependency in the preview and ask the user to confirm traffic paths
  separately before generating simulation edges. Let the user review the draft and open it as a new diagram using
  existing layout and validation. Parse locally and copy only supported fields into the draft. [Docker Compose services](https://docs.docker.com/reference/compose-file/services/) · [Startup dependency semantics](https://docs.docker.com/compose/how-tos/startup-order/)
  **Done when:** A Compose app with an API, PostgreSQL, Redis and a worker produces one editable block per service.
  Missing limits and unconfirmed paths are visible before the first run. Multi-network membership is represented
  without duplicating services; malformed or unsupported input gives actionable feedback. Environment values and
  secrets stay out of the diagram and export.

**Start here:** [Local review walkthrough](docs/local-preview.md#walk-through-an-application-review), decision 56 in
`SPEC.md`, and `tools/check_review.py`. The browser check uses one Checkout and Search fixture for playback and export.
See the dated ledger below for the 150-block measurements.

- [ ] Run a design review with an application developer or SRE and record which steps required help.

[Eraser’s example walkthrough](https://www.eraser.io/examples/c4-model-food-delivery) · [Eraser’s sharing workflow](https://docs.eraser.io/presenting-maps)

### M5: standalone simulation labs

- [x] Validate `archboard-lab` files, instance capacity and locked role defaults.
- [x] Evaluate `served`, `p95`, `errorRate` and `maxQueue`, and reuse the existing structural checks.
- [x] Score `POST /v1/check {diagram, lab}` using server-side runs of the trusted lab's scenarios.
- [x] Add the standalone lab UI, generic lab embed and reference outage lab with solution. The starter scores 1/6.
  The reference solution scores 6/6 with seven reserved instances.

The M5 completion gate remains one real server-scored lab used in class; host work is scheduled last below.

Start: SPEC section 14, `packages/engine/src/index.ts`, `apps/checker/src/app.ts` and `worker.ts`.

### Accounts, visitor pages and release

- [ ] Choose the HTTPS address and configure a real GitHub OAuth app; Google is optional. Verify real sign-in and return
  to the editor. Local test-account checks do not prove provider login works.
- [x] Merge app accounts into `main` (`4dcf7da`).
- [ ] Back up the live database (the first start moves it to schema 2), set
  `ARCHBOARD_PASSWORDS=1`, `ARCHBOARD_SIGNUP_CODE` and `ARCHBOARD_CLIENT_IP_HEADER=CF-Connecting-IP` in `.env`, rebuild
  and restart. Then verify sign-up on the live address and, once an OAuth app exists, linking GitHub to an app account.
- [x] Build both Docker images and verify cloud restart, SQLite backup and restore, and authenticated writes behind
  a localhost HTTPS reverse proxy, using disposable data.
- [x] Add the MIT licence for Archboard's source code and preserve third-party asset terms.
- [x] Run the preliminary name check. Two active architecture diagramming products use the same working name.
- [ ] Choose a release name and a public deployment address when moving beyond localhost. See the
  [name check and local OAuth callback](docs/cloud-deploy.md#name-check).
- [ ] Verify any intended static GitHub Pages publication; this checkout has no `.github` deployment workflow and this
  review did not inspect remote hosting.

Start: [cloud deployment](docs/cloud-deploy.md), SPEC sections 8.4 and 12, design Screens F/G.

### Later scope / remaining quality coverage

- [ ] Additional Google Cloud, Azure and Kubernetes packs, subject to icon terms (SPEC 4).
- [ ] Missing Open source logos: Varnish, ModSecurity and Grafana Loki (SPEC 5).
- [x] Meet the dense-diagram performance budget on the latest isolated local Chrome runs. P95 pan was 16.7–16.8 ms
  and zoom was 16.7–33.3 ms at 2× CPU throttling. First contentful paint was 576–700 ms at 4× CPU throttling and
  20 Mbit/s. The targets are 34 ms p95 and 1500 ms first paint. Earlier local samples varied and missed targets.
  Reproduce serially with `python -B -I tools/check_quality.py http://127.0.0.1:4320/app/ --perf-only` and set
  `ARCHBOARD_QA_LOOK` for each look. See `review-{baseline,final}-*.log` and historical `qa-perf-final-*.log`.
- [x] Run the lab workflow on Firefox and WebKit. Verify the mobile Lab, Canvas and Results controls using
  iPhone-sized WebKit touch emulation. Check the lab's accessibility tree and run axe.
- [ ] Verify the app in Safari on Apple hardware, on a physical touch device, and with a screen reader.

Deferred ideas, not current milestone requirements: Terraform export, AI drafts, real-time co-editing
and read-only share links (SPEC 4). Existing host-driven read-only embeds do not provide a share-link service.

### Last: labsite integration and classroom use (M3 and M5 host gates)

- [ ] Build the course/challenge page **in `../labsite`**, following that repository's instructions. Add draft persistence,
  host-owned Hand in, server-side checking, saved results and read-only/deadline handling.
- [ ] Build/run the checker Docker image and connect it to labsite internally. The handover says Docker execution is
  still unverified; do not confuse the local checker HTTP tests with a deployed service.
- [ ] Add the simulation-lab submission flow after the standalone M5 engine/checker/UI exist.
- [ ] Verify the real labsite flow and use one challenge in class (M3 gate), then one server-scored simulation lab (M5 gate).

Start: [host handover](docs/labsite-host.md), SPEC sections 8.1-8.3, `tools/learn-host/`, `tools/check_learn.py`.
This review found no Archboard integration in labsite's routes, web, templates or docs; recheck before editing that repo.

## Verification ledger

| Date | Check | Result / limitation |
|---|---|---|
| 2026-12-23 | Connections in midair and nameplates (decision 65) | PASS on the final build: `tsc` exit 0; 410/410 Vitest tests; editor build; new `check_lines` 30/30, `check_editor` 66/66, `check_layout` 104/104, `check_quality` 56/56 (first paint 708 ms; dragging one of 150 blocks at half CPU speed: 95 % of frames within 16.8 ms, as before the change), `check_sim` 69/69, `check_sim_flows` 48/48, `check_sim_policies` 16/16, `check_resources` 29/29, `check_scaling` 17/17, `check_review` 36/36, `check_view` 47/47, `check_embed` 10/10, `check_learn` 53/53, `check_share` 43/43, `check_technologies` 58/58, `check_pages` 44/44, `check_cloud` 194/194. Not checked: Firefox, Safari, a real phone. |
| 2026-12-22 | Theme button in a host's editable frame | PASS on the final build: `tsc` exit 0; 379/379 Vitest tests (3 new); editor build; `check_view` 47/47 (its 6 new checks: 2 fail on the build before the fix), `check_embed` 10/10, `check_share` 43/43, `check_editor` 66/66, `check_learn` 53/53, `check_layout` 104/104, `check_technologies` 58/58, `check_pages` 44/44, `check_sim` 69/69, `check_sim_flows` 48/48, `check_sim_policies` 16/16, `check_resources` 29/29, `check_scaling` 17/17, `check_review` 36/36, `check_cloud` 194/194, `check_quality` 54/54 (first paint 912 ms). Not checked: Firefox, Safari, Docker images |
| 2026-12-22 | Shared page theme; Fit, Full screen and Present (decision 64) | PASS on the final build: `tsc` exit 0; 376/376 Vitest tests; editor build; new `check_view` 41/41 in each of the three looks; `check_editor` 66/66, `check_layout` 104/104, `check_quality` 54/54 (first paint 936 ms), `check_pages` 44/44, `check_embed` 10/10, `check_learn` 53/53, `check_technologies` 58/58, `check_sim` 69/69, `check_sim_flows` 48/48, `check_sim_policies` 16/16, `check_resources` 29/29, `check_scaling` 17/17, `check_review` 36/36, `check_cloud` 194/194; new `check_share` 43/43 (the other two looks on the build before decision 64; 25/41 on the build before the fix). Not run: `check_lab_browser.mjs` (Firefox and WebKit; Playwright is not installed here), its button name was updated. Not checked: Firefox, Safari, a real phone, Docker images |
| 2026-12-22 | Every AWS service (decision 63) | PASS on the final code: `tsc` exit 0; 376/376 Vitest tests; editor build; `check_technologies` 58/58 (search and Enter, all 462 logo files load, reload, text view, SVG export, axe with both searches open), `check_editor` 66/66. PASS on builds before the last small catalog and search edits: `check_layout` 104/104, `check_quality` 54/54 (first paint 724 ms, offline), `check_pages` 44/44, `check_embed` 10/10, `check_learn` 53/53, `check_sim` 69/69, `check_sim_flows` 48/48, `check_sim_policies` 16/16, `check_resources` 29/29, `check_scaling` 17/17, `check_review` 36/36, `check_cloud` 194/194; a browser holding the old offline copy gets the new version on its first visit; simulator audit 3,888 block pairs. Every logo looked at on a contact sheet. Not checked: Firefox, Safari, Docker images |
| 2026-12-22 | The logo as the browser tab icon on every page (`ui/icon.svg`, `ui/icon.png`), branch `tab-icon` | PASS: `tsc` exit 0; 299/299 Vitest tests; editor build; on a local cloud service `check_pages` 44/44 (each page's icons load as pictures), `check_quality` 47/47 UI, `check_embed` 10/10; a share link names the same icons. |
| 2026-12-22 | Picture labels on the home and sign-in pages, branch `default-stress-lab` | PASS: `tsc` exit 0; 295/295 Vitest tests; editor build; `check_pages` 43/43 (its 12 new contrast checks: 6 of 12 before the fix, all dark ones failing), `check_quality` 47/47 UI, `check_sim` 69/69, `check_learn` 53/53 run alone (51/53 beside five other suites: the hand-in score had not arrived in time). |
| 2026-12-22 | Stress lab as the default look, branch `default-stress-lab` | PASS: `tsc` exit 0; 295/295 Vitest tests (30 files); editor, cloud and checker builds; in headless Chrome on local services: `check_pages` 31/31, `check_cloud` 194/194, `check_editor` 66/66, `check_layout` 104/104, `check_quality` 47/47 UI and 7/7 timing (150 blocks: pan 16.7 ms, zoom 16.8 ms at 95%), `check_embed` 10/10, `check_learn` 53/53, `check_technologies` 41/41, `check_sim_flows` 48/48, `check_sim_policies` 16/16, `check_resources` 29/29, `check_scaling` 17/17, `check_review` 36/36. `check_sim` 68/69 beside six other browsers (a run took 6.09 s against its speed limit); that part alone passed 29/29 (0.26 s). With Drafting chosen: `check_pages` 26/26 and `check_layout` 104/104. Not checked: the Docker image. |
| 2026-12-22 | No-scroll sign-in and sign-up layout, branch `signin-no-scroll` | PASS: `tsc` exit 0; 283/283 Vitest tests (29 files); editor Vite build; on a fresh local cloud service (port 4335, `ARCHBOARD_PASSWORDS=1`, `ARCHBOARD_SIGNUP_CODE=check-code-2026`): `check_pages.py` 26/26 (adds desktop vertical-fit checks), `check_cloud.py` 194/194 (adds vertical-fit checks on Sign in, Create account and Reset password at 1280×720 and 1920×1080 in both themes), and a 3-look × 2-theme matrix 58/58 (Drafting, Stress Lab and Transit Map at 1280×720 for Sign in, Create account, Reset password and error states; OAuth GitHub+Google across 1280×720, 1366×768, 1536×864 and 1920×1080; mobile 390×844 with WCAG 2.2 AA axe checks). Real OAuth login remains pending. |
| 2026-12-22 | Read-only sharing | TypeScript and both builds passed. Vitest passed 283/283. Chrome verified guest creation, copying, reload, viewing in another profile, zoom, rotation, 3D/flat, owner-only revocation and the unavailable state. Checked modal width at 390, 1280, 1366, 1536 and 1920 px. |
| 2026-12-22 | Merged `main` with app accounts and SVG round-trip | PASS: `tsc` exit 0 and 281/281 Vitest tests across 29 files. |
| 2026-12-21 | App accounts (decision 59), branch `app-accounts` | PASS: `tsc` exit 0; 271/271 Vitest tests (28 files; 21 new in `apps/cloud/src/accounts.test.ts`: scrypt, password rules, schema 1 to 2 migration, sign-up/sign-in/same answer for unknown user, sign-up code, limits per username and address, a locked sign-in still able to use the reset code, link/unlink/taken/other/last way, fresh provider reset, reset code, delete cascade, no secrets logged); editor and cloud builds. On a fresh local service (port 4331, `ARCHBOARD_PASSWORDS=1`, sign-up code): `check_cloud.py` 180/180 (app accounts in light and dark at 1280×720 and 1920×1080: sign up, wrong code, sign in, wrong password = unknown user, rate limit, link/unlink with test accounts, the return from a provider link, last way, taken, add a password, the instructor's reset code through `dist/reset-password.js`, delete; password fields hidden when off), `check_pages.py` 24/24. Not run: real GitHub/Google linking, the Docker image and `docker exec … reset-password.js` (Docker daemon offline), other browser suites (no editor canvas code changed). |
| 2026-12-18 | Full module & deployment readiness audit (after hardening fixes) | PASS: `tsc` exit 0; 250/250 Vitest unit tests (27 files); editor/cloud/checker production builds (33 AWS + 29 OSS icons bundled); `audit_simulation.mjs` (3,675 pairs, 0 invariant failures, 113 template runs, 42/42 probes); `check_checker.py` 10/10; `backup.mjs` live snapshot + `PRAGMA quick_check` + overwrite refusal (`EEXIST`); cloud route/header probe (`308` redirects + CSP). Headless Chrome E2E on isolated port 4321: `check_cloud.py` 52/52, `check_pages.py` 24/24, `check_editor.py` 53/53, `check_embed.py` 10/10, `check_learn.py` 53/53 (via `localhost`), `check_technologies.py` 41/41, `check_sim.py` 69/69, `check_sim_flows.py` 48/48, `check_sim_policies.py` 16/16, `check_resources.py` 29/29, `check_scaling.py` 17/17, `check_review.py` 36/36, `check_layout.py` 104/104, `check_quality.py` 54/54 (460 ms first paint, 301 ms draw, 16.7 ms p95 150-block pan/zoom, 0 WCAG 2.2 AA violations, offline pass). Post-fix regression rerun: `check_cloud.py` 52/52, `check_embed.py` 10/10, `check_quality.py --ui-only` 47/47. Limitations: Docker daemon offline during this run; Playwright Firefox/WebKit lab script, real GitHub/Google OAuth, public HTTPS deployment, release name, and Labsite integration not run. |
| 2026-11-22 | Standalone labs and local release rehearsal | PASS: 250 unit tests, editor typecheck and production build, 13 Firefox/WebKit workflow checks (including iPhone touch emulation), 69 simulator checks, 36 architecture-review checks and 10 embed checks. Both Docker images built. Runtime checks verified locked scoring, API authorization, authenticated diagram save, SQLite backup, restart, restore and locally trusted HTTPS. See `lab-*.log` and `release-*.log`. |
| 2026-11-22 | Architecture review and local Compose import (decision 56) | PASS: editor typecheck and production build, 245 unit tests, 36/36 review browser checks, and 69/69 simulator regression checks. The checkout review matches the original run and opens offline with no account. The importer validates a four-service draft and requires confirmed simulation connections. See `architecture-review-*.log` and the corresponding screenshots in `artifacts/verification/`. |
| 2026-11-22 | 150-block design canvas and first paint after architecture review | PASS: 7/7 per look, 21/21 total on localhost. Drafting p95 pan/zoom 16.7/16.8 ms, Stress Lab 16.8/33.3 ms, Transit Map 16.8/16.7 ms. See `review-final-*.log`. |
| 2026-11-22 | `python -B -I tools/check_quality.py http://127.0.0.1:4320/app/ --ui-only` | PASS: 47/47 each in Drafting, Stress Lab and Transit Map before architecture review was added. Includes both themes, axe and measured contrast, keyboard and focus, reduced-motion presentation, lazy-panel retry and offline reopen after the service worker finishes caching. See `qa-ui-final-*.log`. |
| 2026-11-22 | `sim-10` broker edge cases and look QA | PASS: 243 unit tests, 42 audit probes, 16/16 policy browser checks, 48/48 named-flow/look tests, 69/69 simulator regression checks, 29/29 resource calibration checks and 17/17 scaling checks. Drafting, Stress Lab and Transit Map passed 312 layout checks, 72 visitor-page checks and 156 account checks, including signed-in Design and Simulate in both themes at four sizes. See `sim-10-*-browser.log` and `qa-*.log` in `artifacts/verification/`. |
| 2026-11-22 | `sim-9` concurrent workloads, policies and billing | PASS: TypeScript, editor and cloud builds, 240 unit tests, 42 existing audit probes. Browser policies 14/14, resource calibration 29/29, named flows and looks 48/48, scaling 17/17, final simulator regression 69/69. Node stress run: 200 blocks, eight flows, 3,600 ticks, exactly 2.88M offered and 1.44M served in 19.5 s on the local host. See `sim-9-policies-browser-report.json`, `sim-9-limit-check.log` and the new screenshots in `artifacts/verification/`. |
| 2026-11-22 | `sim-8` storage and transfer costs | PASS: TypeScript, editor and cloud builds, 231 unit tests, 42 audit probes. Browser calibration and costs 29/29, named flows and looks 48/48, scaling 17/17. Mixed run projects $40.77 for configured items ($30 compute, $2 storage, $8.77 outbound transfer). Checked outage behavior, incomplete inputs, independent per-block save, and zero rates. See `sim-8-resource-browser-report.json` and `usage-cost-breakdown.png` in `artifacts/verification/`. |
| 2026-11-22 | `sim-7` mixed-provider calibration | PASS: TypeScript, editor and cloud builds, 229 unit tests, 42 audit probes. Browser resource calibration 25/25, named flows and looks 48/48, scaling 17/17. Mixed DigitalOcean and Linode run uses each block's capacity, hourly price and monthly cap. The cost projection applies caps per modeled unit. See `sim-7-resource-browser-report.json` and `mixed-vps-cost.png` in `artifacts/verification/`. |
| 2026-11-22 | `sim-6` resource calibration and cost | PASS: TypeScript, editor and cloud builds, 228 unit tests in 24 files. Six resource tests cover CPU and RAM bounds, manual fallback, warming and failed units, resize billing, simultaneous peak, and persistence. Cloud create/save/reopen preserves resource settings. Existing audit 42/42. Browser calibration and pricing 20/20, scaling 17/17, named flows and looks 48/48, simulator regression 69/69. See `artifacts/verification/summary.json` for logs and screenshots. |
| 2026-11-22 | `sim-5` correctness and scaling playback | PASS: TypeScript, editor and cloud builds, 222 unit tests in 23 files. Audit 42/42, 3,675 role/connection combinations and 113 starter runs. Simulator regression 69/69. Scaling playback 17/17, including zone placement, warm-up, resizing, rewind, reduced motion, theme changes and saved settings. Named-flow and look workflow 48/48, including ordered checkout. See `artifacts/verification/summary.json` and the scaling screenshots. |
| 2026-11-22 | `sim-4` simulator and look switching | PASS: TypeScript, editor build, local cloud bundle, 222 unit tests in 23 files. Audit 34/34, all 3,675 role/connection combinations and 113 starter runs. Simulator browser regression 69/69. Named-flow browser workflow 46/46, including report export, stored preferences, reduced motion, 3 looks × 2 themes × 4 desktop sizes and six axe scans on the signed-out workflow. Design reference look switch exercised in Chrome. Logs and screenshots in `artifacts/verification/`. |
| 2026-11-22 | Scheduled `sim-3` correctness follow-up | PASS: TypeScript, editor production build, 220/220 unit tests in 23 files, 69/69 simulator browser checks on 4320 and 29/29 final flow checks. Audit: 24/34 met (10 open), 3,675 role/edge combinations and 113 starter runs passed numeric and applicable queue accounting checks. Logs: `artifacts/verification/sim-3-*.log`. |
| 2026-11-22 | Looks, Part 1 (decision 46), in a clean copy of the source (Linux, Node 22) | PASS: `tsc`; 211/211 unit tests in 23 files; editor Vite build; headless Chromium: top bar fits and no sideways scroll at 1280×720, 1366×768, 1536×864, 1920×1080 in 3 looks × 2 themes (signed out); axe-core 4.10.3 (WCAG 2.2 AA) clean on `/app/`, `/`, `/signin/` in 3 looks × 2 themes; Look menu switches and remembers. The repo's own `tools/check_*.py` were not run. |
| 2026-11-21/22 | Professional simulation audit | 3,675 role/edge combinations accepted and numerically finite; 113 starter runs finite; 34 acceptance probes: 14 met, 20 gaps. Exit zero is not a readiness pass. `tools/audit_simulation.mjs` / `docs/simulation-product-audit.md` |
| 2026-11-21/22 | Full regression and simulator browser rerun | 202/202 unit tests in 21 files; 66/66 browser checks against 4320, including Node/worker parity and four sizes/both themes. Logs: `artifacts/verification/simulation-audit-{unit,browser}.log`. Does not resolve the new acceptance gaps. |
| 2026-11-22 | TypeScript and whitespace checks after audit | PASS: `tsc -p tsconfig.json`, `git diff --check`; no runtime code changed. Local preview remains on 4320. |
| 2026-11-21 | `node node_modules/typescript/bin/tsc -p tsconfig.json` | PASS, exit 0 |
| 2026-11-21 | `node node_modules/vitest/vitest.mjs run` | PASS: 202 tests, 21 files |
| 2026-11-21 | Editor production build, cloud and checker bundles | PASS: editor Vite build; `node build.mjs` in `apps/cloud` and `apps/checker` |
| 2026-11-21 | `python -I tools/check_cloud.py http://127.0.0.1:4321/app/` | Historical before mixed-technology change: 44/44; new metadata round-trip is covered by cloud unit/browser checks |
| 2026-11-21 | `python -I tools/check_sim.py http://127.0.0.1:4321/app/` | Historical before mixed-technology change: 66/66; mixed inspector/narration checked separately below |
| 2026-11-21 | `python -I tools/check_pages.py http://127.0.0.1:4321/` | PASS: 24/24; desktop/mobile, both themes, navigation and local sign-in; report/screenshots in `artifacts/verification/` |
| 2026-11-21 | Final simulator interaction recheck (`check_sim.py ... --flow-only`) | Historical before mixed-technology change: 26/26 |
| 2026-11-21 | `python -I tools/check_embed.py http://127.0.0.1:4321/embed/` | Historical before mixed-technology change: 10/10, host protocol, origin isolation and theme |
| 2026-11-21 | `python -I tools/check_quality.py http://127.0.0.1:4321/app/` | Historical before mixed-technology change: 55/56, zoom stress target missed; first paint 628 ms, drawing 407 ms, pan, accessibility, keyboard, retry and offline checks pass |
| 2026-11-21 | Mixed technology browser checks | PASS: 41/41; independent choices, history, custom names, click/drag, JSON, legacy import, code, SVG, cloud, narration, four sizes/both themes. See `artifacts/verification/technologies-report.json` |
| 2026-11-21 | Design reference | Inline script syntax and rendered per-block technology selection pass |
| Earlier, recorded in project docs | Other browser checks: full editor interactions, layout and learning | Historical; not rerun in this review |
| Not verified in this review | Docker runtime, remote hosting, real OAuth, real labsite flow and classroom use | Remain unverified; see outstanding work above |

Commands run from the repository root. Because this Windows path contains `&`, invoke tools directly instead of `npm run`.
For editor changes, build from `apps/editor` with `node ../../node_modules/vite/bin/vite.js build`, then use the relevant
`tools/check_*.py` procedure in `CLAUDE.md`. Test servers on 4319/4321 and the embed host are stopped. The user-requested
preview on 4320 serves the rebuilt editor with `sim-10` and the existing preview database.

## Keep this handoff current

1. At task start, read this file and `git status --short`; inspect the relevant source before trusting an older check.
2. After a meaningful change, update its checkbox/status, source pointers and verification row in the same change.
3. Record the date, command and actual result. Distinguish implemented, tested locally, deployed and used in class.
4. Update `SPEC.md` when scope/decisions change. Keep this file as the progress ledger; avoid duplicating a second backlog.
5. Do not mark a whole milestone complete while its integration/classroom gate remains open, or turn an unrun check into
   a pass.
