# System design editor ("Archboard", working name)

A browser editor for designing the architecture of **any** system: 3D (isometric) blocks on a grid, a text ("diagram as
code") view kept in sync, and **per-block technologies** (AWS services, open-source products, generic blocks and custom names) over a vendor-neutral core,
plus a **simulator** that runs problem scenarios against the diagram (SPEC section 13). Free for anyone. Its first host is the Cloud Computing course's lab site, which adds an optional learning mode; the core
editor knows nothing about courses. Owner: Heng Rathpisey. Repository: https://github.com/RathpiseyAlpha/system-design-editor

## Status

**Start with [PROGRESS.md](PROGRESS.md)** for the maintained checklist, remaining work, source pointers and verification
dates. Update it after meaningful work. `SPEC.md` remains the authority for scope and decisions; previous check results
below are historical unless the progress ledger says they were rerun.

**M1/M2 and the M4 simulator are implemented.** Simulator Run, narrated Step, seeded request choices, recovery presets,
autoscaling settings and file replay are built. Home `/`, sign-in `/signin/`, editor `/app/` and embed `/embed/` are built
(decisions 42-44). Accounts/online saving work locally with test accounts; app accounts (username and password, linked
to GitHub/Google, decision 59) are on `main` and checked locally; real GitHub/Google OAuth and
production are still pending. M5 standalone simulation labs and server scoring are built. **All Labsite integration is scheduled last**.
Mixed technologies are built (decision 45): no global pack tabs; select a block to choose Technology, or search for a product in the palette. Legacy show/product fields remain fallback only.
See PROGRESS.md for current verification and remaining gates. Source map:

- `SPEC.md`: the product spec (users, scope by version, catalog and packs, file format, rule engine, embed and checker APIs,
  screen sizes, stack, milestones, decisions). It is the scope: change it first when the scope changes.
- `design/tokens.css`: the one source of colours, type, sizes, shadows and motion (the Drafting look, the base). `design/looks/`:
  the Stress lab (default, decision 62) and Transit map looks, the same token names switched with `data-look` on `<html>`
  (decision 46). To change the default: `DEFAULT_LOOK` in `state/store.ts`, `<html data-look>` and the inline script in the
  page shells, and `sim/reviewExport.ts`. A look with a new canvas font needs its file in `ui/exportFonts.ts` (tested).
- `design/design-system.html`: design system and key screens A to G (E is the simulator at 1280 × 720; F/G are the approved
  home/sign-in pages). Its script is a
  working prototype of the isometric renderer (rounded blocks, cylinders, plates, zone plates, stickers, grid-axis
  connections, fit to canvas, load fill, switched-off blocks and zones, traffic dots): port that geometry, do not redraw it.
  Screen E's numbers come from one table (`SIM`) with the arithmetic in a comment; keep every pill, label and tile reading from it.
- `tools/fetch_icons.py`: fetches, cleans and catalogs the icons into `design/icons/` (`manifest.json`, `catalog.js`, `oss/`,
  `aws/`). `design/icons/SOURCES.md` records sources, pins and terms.

The code: `packages/engine` (plain TypeScript, Vitest), `apps/editor` (React, Vite). Pure logic lives in `canvas/geometry.ts`,
`canvas/lines.ts` (connections, arrows and nameplates, decision 65) and `state/ops.ts`; the store (`state/store.ts`) adds history and autosave; the SVG parts are in `canvas/parts.tsx`.

## Decided by the instructor (2026-11-20; do not reopen without them)

- **Separate project** with its own CLAUDE.md and SPEC.md. Hosts (the lab site `../labsite`, a student portal, anyone) use it
  only through an API or plugin (SPEC section 8). Never import a host's code here, and never add marks or deadlines here.
  Accounts exist only in the cloud service (`apps/cloud`, decision 41, asked for by the instructor 2026-11-21), never in an embed.
- **Generic, not tied to AWS or to one course.** The core is vendor-neutral roles and zone kinds; technology catalogs are per-block choices (decision 45); courses
  are hosts that turn on learning mode. Never hard-code a vendor's or a course's name, product or rule in the core.
- **Plan and design first**, build after approval.
- **Look:** soft neo-brutalism combined with designed-to-scale.vercel.app, **3D (isometric)** blocks with **small rounded edges**.
  Use our tokens; do not copy that site's colour values, artwork or text. Since 2026-11-22 (decision 46) this is the
  **Drafting** look, one of three with **Stress lab** and **Transit map**, switched with the Look menu. **Stress lab is the
  default** since 2026-12-22 (decision 62). All three keep the isometric grid.
- **Real product icons** (AWS official icons, open-source project logos).
- **Eraser.io-like features** (diagram as code in sync with the canvas, auto-layout, notes, embed), with our own syntax and look.
- **Built for 16:9 laptops and monitors**: 15.6" laptops (1280 × 720 at 150% scaling up to 1536 × 864) and 22" and larger
  monitors (1920 × 1080 and up). SPEC section 9 has the layout per size.
- **Simulator** after M3 (SPEC section 13): scenarios (load, spike, block, zone and region failure, slow database, cache
  misses, queue backlog, link cut), step-through with narration, per-block capacity settings with role defaults, results
  on the canvas and in a panel, a plain verdict ("Handles it" / "Breaks") naming the bottleneck or single point of failure,
  versioned scenario files. A **teaching model with indicative numbers**: pure code over the diagram JSON in a Web Worker,
  never a cloud emulator, never deploys anything, reads roles not products, optional fields only, works at 1280 × 720.
- **Labs** after the simulator (SPEC section 14), as a host add-on like learning mode: brief, starting diagram, scenarios,
  behaviour checks; the host re-runs the simulation on its server through the checker API to score.

## Decided on the instructor's behalf (2026-11-20; reasons in SPEC section 12, reversible)

- **Stack (SPEC section 10):** npm workspaces with `packages/engine` (plain TypeScript: format, rules, simulation; no DOM,
  no framework), `apps/editor` (React 19, Vite static SPA, Tailwind 4 + tokens, shadcn/ui, Zustand, Comlink workers,
  CodeMirror 6, elkjs), `apps/checker` (Hono on Node 22, Docker, stateless). No Next.js, Three.js, React Flow, Python
  checker, NestJS or Express.
- **Canvas: our own SVG scene**, pan and zoom with `d3-zoom`. Hit testing, drag with snap, box select, connecting, routing
  and keyboard access are our code, the largest cost of M1. Fast paths stay out of React (drag moves the block directly,
  dots are SVG animations, the worker posts at most 10 updates a second).
- **The file stores ground grid cells and roles**, plus optional per-block/zone technology metadata (decision 45); never pixels or view state. Technology catalogs belong to the UI; simulation and rules read roles.
- **One TypeScript engine** (rules and simulation) in the browser's Web Worker and in the Node checker, so the browser and
  the judge never disagree. The Python `archboard-check` package is dropped; labsite calls the checker over HTTP.
- **Simulation engine: rate-based, fixed 1 s step**, deterministic (id order, seeded random only, no clock, rounded each
  tick, `engine` version on results). Routing, verdict and defaults: SPEC 13.3–13.4; defaults are tuned in M4.
- **Hosting:** the editor on GitHub Pages (no accounts); the checker in Docker next to labsite on the instructor's server,
  internal only; the cloud service (editor + accounts, one address, https) in Docker behind the server's proxy (decision 41).
- **Accounts (decision 41):** GitHub and Google OAuth written by hand (no library: `arctic` is deprecated); `node:sqlite`;
  sessions as hashed tokens in HttpOnly SameSite=Lax cookies; Origin checked on every change; versions with 409 conflicts
  the person settles; nothing left in the browser on sign-out.
- **App accounts (decision 59, decided by the instructor 2026-12-21, amends 41's "no passwords"):** a username and a
  password (Node's `crypto.scrypt`, no package), with GitHub and Google linked to the same account; no email kept; reset by
  the instructor's one-time code (`dist/reset-password.js`) or by a linked provider; sign-up needs `ARCHBOARD_SIGNUP_CODE`
  when it is set. On only with `ARCHBOARD_PASSWORDS=1`; the editor shows password fields only when `/api/me` says so.
- **AWS icon files are fetched at build time, never committed.**
- Labs lock per-instance capacity, latency and hit rate and give an instance budget, so checks cannot be passed by typing
  big numbers.
- Working name "Archboard", the draft text syntax, JetBrains Mono + IBM Plex Sans, the green highlighter accent; English only,
  with interface strings in one file.

**Release decisions:** source code uses MIT. Choose a public name after the preliminary name check in `docs/cloud-deploy.md`.

## Rules

- Read `SPEC.md` and `design/tokens.css` before writing UI. Colours, fonts, sizes and motion come only from the tokens; a new
  value goes into `tokens.css` first, for both themes, then into every look in `design/looks/` (`styles/looks.test.ts`
  fails if a look misses a colour token). Never write a hard offset shadow by hand: use `--pop-*` or `var(--pop-2)`,
  which a look can turn off. Code uses `--font-code`; `--font-mono` is the interface face (a monospace only in Drafting).
- Both themes always: light on bare `:root`, dark under `prefers-color-scheme` and `[data-theme="dark"]`.
- Layout rules are **container queries on the editor's own size** (it can be embedded); check every screen change at
  1280 × 720, 1366 × 768, 1536 × 864 and 1920 × 1080 (the size switcher on Screen A of the design page does this).
- **Icons:** only through `tools/fetch_icons.py` (pinned sources, allowlist cleaning, licence recorded). Show AWS icons and
  logos upright on the light sticker (`--sticker`): never redraw, recolour or skew them. AWS icons fill the sticker and are
  clipped to its rounded corners (instructor's decision, SPEC section 12); logos sit inset, uncropped. A product goes in the
  Open source pack only if its licence is OSI-approved, read from its own repository. `design/icons/aws/` is git-ignored:
  AWS icon files are fetched at build time and never committed (SPEC section 12, decision 6).
- **AWS services** live in `tools/aws_catalog.txt` (decision 63): add or change a line there, then run `fetch_icons.py`. Never
  rename an id that shipped (it is in people's files), and choose the role by what the service does: the role decides the
  simulation. State and file code imports pack names from `catalog/packIds.ts`, never `packs.ts` (it loads every icon file).
- The checker service treats every request as untrusted: zod schema and size limits, rules and simulations in a
  `worker_threads` worker with time and memory limits, an API key per host, a rate limit per key. It stores nothing.
- Status is word + icon + colour. One primary (highlighter) button per view. Sentence case; buttons are verb + object.
- No sideways page scroll at any width; the canvas pans inside itself. Touch targets 44 px on phones.
- Accessibility: every canvas action has a keyboard path; the code view is the canvas's text alternative; respect `prefers-reduced-motion`.
- Fonts and icons are bundled; no requests to Google or other third parties from the app.
- A diagram file from outside is untrusted: validate it with the schema and limits in SPEC section 6; render labels as text,
  never as HTML. The embed API accepts messages only from the declared host origin.
- The cloud service: every query names the owner, another person's diagram is 404; every diagram through `parseDiagram`;
  never log a body, a name, a username, a password, a code or a cookie; passwords only as scrypt hashes; the same answer for
  an unknown username and a wrong password; never unlink the last way to sign in; `ARCHBOARD_DEV_LOGIN` only with a localhost `PUBLIC_URL`. In the editor, the online
  sync (`cloud/store.ts`) must never send a diagram left by another person, and sign-out must clear the autosave, the
  `archboard:online` link and the undo history (`reset`, not `load`). Tested in `cloud/store.test.ts` and `check_cloud.py`.
- A server-side checker is the judge; a score or a simulation result computed in the browser is a hint only.
- Simulator: label every number as indicative ("Teaching model: indicative numbers"); never call it an emulator; never
  read from or write to a real cloud. Simulation reads roles and zones, never products. Node and edge `sim` fields are
  optional v1 fields; a diagram with none must simulate with the role defaults. Traffic dots respect `prefers-reduced-motion`
  (SMIL ignores the CSS query: check `matchMedia` and draw still dots). Run is the one primary button in Simulate mode.
- Learning mode and labs are add-ons a host turns on. Never put course wording, deadlines or marks in the core editor.
- Record each decision the instructor takes in `SPEC.md` section 12 in the same change.

## Commands

- `python -I tools/fetch_icons.py`: fetch and clean the icons, write `design/icons/` (downloads cached in the system temp folder).
- Look at the design page: open `design/design-system.html` in a browser (add `#light` or `#dark` to force a theme).
  Headless check: `chrome --headless=new --allow-file-access-from-files --window-size=1400,9200 --screenshot=out.png "file:///.../design/design-system.html#light"`.
- The path contains `&`, so `npm run` fails on this machine: run the tools directly. `npm install` works; use
  `--cache <a folder in the scratchpad>` if it reports EEXIST. On this machine `node` is 22 and `python` is 3.12.
- Type check: `node node_modules/typescript/bin/tsc -p tsconfig.json`. Tests: `node node_modules/vitest/vitest.mjs run`.
- Build (in `apps/editor`): `node ../../node_modules/vite/bin/vite.js build`; dev server: `... vite.js` without `build`.
- Browser check (real mouse and keyboard in headless Chrome): start `node ../../node_modules/vite/bin/vite.js preview --port 4319
  --strictPort` in `apps/editor`, then `python -I tools/check_editor.py http://localhost:4319/app/ out.png 1280 720`. Stop the
  preview afterwards. Add a check there for every new interaction.
- Layout check (sizes of SPEC section 9, light and dark, plus a contact sheet to look at):
  `python tools/check_layout.py http://localhost:4319/app/ sheet.png`. Rotating, routing and label placement are pure
  functions in `canvas/geometry.ts` (tested); membership of zones follows position (`state/ops.ts` `reassign`). It also covers
  the flat view, the notes panel and the Present bar.
- Embed check (a stand-in host page on a second origin, both frames, postMessage both ways):
  `python -I tools/check_embed.py` with the preview on 4319 (it serves `tools/` on port 8765 itself).
- Checker service (`apps/checker`, SPEC 8.2): build with `node build.mjs` in `apps/checker` (esbuild, to `dist/`), run with
  `ARCHBOARD_KEYS="labsite:<24+ character secret>" node dist/server.js` (port 8787), check over HTTP with
  `python -I tools/check_checker.py` (it starts the bundle itself; a pipe nobody reads blocks the server's log on Windows,
  so it logs to a file). Docker: `docker build -f apps/checker/Dockerfile -t archboard-checker .` from the repo root.
- Learning mode end to end (`python -I tools/check_learn.py`, preview on 4319 and the checker built): starts the checker
  and `tools/learn-host/server.py` (a stand-in host with a server), then checks the brief, Check, change, Hand in scored on
  the server (equal to the editor's own check), restore, readOnly, a hostile brief, and layout, axe, contrast and Tab at four
  sizes in both themes. Challenges live in `challenges/` with a `.solution.json` each (tested in `challenges.test.ts`).
  labsite's side is written up in `docs/labsite-host.md`.
- Simulate mode (`python -I tools/check_sim.py`, preview on 4319): presets, Run in the worker, the canvas at chosen
  seconds, Save and Open scenario, capacity settings, Space, and the same numbers from Node (`tools/sim_node.mjs` runs the
  engine source through esbuild), plus layout, axe, contrast and Tab at four sizes in both themes.
- Fit, Full screen and Present (`python -I tools/check_view.py`, preview on 4319, about 30 s): in Design, Simulate and a host's
  frame, with the browser's real full screen (headless Chrome grants it only after `Page.bringToFront`).
- Connections and nameplates (`python -I tools/check_lines.py`, preview on 4319, about 25 s): in the three looks, light and
  dark, 3D and flat, all four turns, no label, nameplate or traffic dot covers an arrow and the words fit their plates;
  blocks under a line can be pressed and dragged. Lines are painted over blocks, so only `.wire-hit` takes the pointer. A
  new canvas font needs its letter widths in `FACE` (`canvas/lines.ts`).
- Shared diagram page (`python -I tools/check_share.py`, about 15 s): the cloud service on 4320 with a new database. It checks
  the theme (saved choice, the computer's setting, the button), axe, contrast and fit at four sizes in both themes.
- Accounts and online saving (`python -I tools/check_cloud.py`): build the editor and `apps/cloud` (`node build.mjs`), start
  the service with test accounts, app accounts and an empty database: `PUBLIC_URL=http://localhost:4320/ PORT=4320 ARCHBOARD_DEV_LOGIN=1
  ARCHBOARD_PASSWORDS=1 ARCHBOARD_SIGNUP_CODE=check-code-2026 ARCHBOARD_DB=<new file> ARCHBOARD_STATIC=apps/editor/dist node
  --disable-warning=ExperimentalWarning apps/cloud/dist/server.js`, and run the check with the same `ARCHBOARD_SIGNUP_CODE`
  and `ARCHBOARD_DB` (the database lets it run the instructor's reset tool, `apps/cloud/dist/reset-password.js`).
  It checks sign-in, first upload, saving, reload, My diagrams, a conflict, New, offline, two tabs (`Page.tab`), sign-out on a shared computer, a
  second computer, delete account, axe in both themes and the top bar at four sizes; and app accounts (sign up, the code,
  sign in, a wrong password, the rate limit, link and unlink with test accounts, the last way in, the reset code, delete) in both themes
  at 1280 × 720 and 1920 × 1080. The service serves `dist/` live, but
  restart it with a new database before each run. Deploy steps for the instructor: `docs/cloud-deploy.md`.
- Quality check (SPEC section 9: first paint, 150 blocks panning, axe-core in both themes, Tab and focus rings, reduced
  motion, no third-party requests, offline): `python -I tools/check_quality.py` with the preview on 4319. Restart the preview
  after a build (it lists the files once). A new screen or panel gets an axe pass there. Small coloured text uses the
  `-text` tokens, never `--marker-strong` or `--port`.
- Anything a host or a file sends is untrusted: it goes through `readHostMessage` / `parseDiagramText`; notes are drawn from a
  parsed tree, never as HTML; links only for https.
