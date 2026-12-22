# Archboard — product spec

**Current technology model (decision 45, 2026-11-21):** one diagram can mix technologies. Each block chooses Generic,
an AWS service, an open-source product or a custom technology name independently; zones can choose Generic or AWS.
The global Generic / AWS / Open source tabs are removed. Role-based simulation and rules stay vendor-neutral.
`technology` is optional presentation metadata in format v1; old `show`/`product` fields remain a legacy fallback.
Node text uses `[tech: aws]` (the role's own AWS product), `[tech: "aws:cognito"]` (any AWS service, decision 63), `[tech: "oss:postgresql"]` or `[tech: "custom:My technology"]`; zones may use `[tech: aws]`.
This supersedes references below to switching the entire diagram between packs.

**Progress and verification:** [PROGRESS.md](PROGRESS.md) is the maintained implementation checklist and dated check ledger.
Consult the ledger for current check results, pending work and local preview instructions.

Status: **M1/M2 built; M4 simulator complete locally**, including narrated Step, seed and recovery controls. Home and
sign-in pages are approved and built (decision 42). M3's editor/checker side is built; all real labsite integration and
classroom gates are scheduled last (decision 44). M5 standalone labs and server scoring are built. Accounts, online
saving, both Docker images and backup restore were verified locally. Real provider OAuth and production activation
remain unverified. "Archboard" is a working name.

## 1. What it is

A web editor for designing the architecture of **any** system: web apps, microservices, data pipelines, IoT, internal
platforms, cloud deployments. Services are 3D (isometric) blocks on a grid, zones are raised floor plates, and the same
diagram can be edited as text. The editor itself is **vendor-neutral**: a diagram is written in generic roles (service,
database, queue, cache...) and generic zones (region, network, subnet...). **Icon packs** only rename and re-icon it:
Generic, AWS and Open source first, others (Google Cloud, Azure, Kubernetes) later.

It is a separate product with its own folder, build and release. Anyone can use it free in the browser. Other sites use
it through an embed API and a checker API (section 8); one of them is the Cloud Computing course's lab site (`../labsite`),
which adds an optional **learning mode** (challenges with checks). The core editor knows nothing about courses.

Feature model: the kind of tool Eraser (eraser.io) is for diagrams (a canvas and a "diagram as code" text view kept in
sync, auto-layout, notes, export, embed), with a 3D look and generic roles. Text syntax, look and names are our own.

It also has a **simulator** (section 13): run problem scenarios (traffic spikes, failures, slow databases, cut links)
against the diagram and see whether the design copes with its resources and their capacity, ending in a plain verdict.
It is a teaching model with indicative numbers, never a cloud emulator. **Labs** (section 14) build on it as a host add-on.

Look: soft neo-brutalism after designed-to-scale.vercel.app (warm paper, ink outlines, hard offset shadows, mono type,
isometric blocks on a faint diagonal grid). Tokens, components and screens: `design/` (open `design/design-system.html`).

## 2. Users and what they need

**Application-team review, 2026-11-21/22:** the user requested a non-student perspective: developers, architects,
platform engineers/SREs and technical presenters explaining and exploring their own applications. Their proposed
expectations, current limits, executable audit and prioritized work are in
[the simulation product audit](docs/simulation-product-audit.md). The current M4 teaching-model implementation does not
yet meet all of these expectations. The audit's proposed journeys, routing, queue/failover semantics and comparison
features are not implemented or replacements for decision 39 yet. Optional host education/labsite integration remains last.

| User | Context | Main jobs | Success looks like |
|---|---|---|---|
| Engineer or team | Designing or documenting a system, any stack | Sketch fast, keep the file in git, export a clean picture, show it in AWS or open-source terms | A 15-block diagram drawn and exported in 10 minutes |
| Student | Any course with system design; first host: Cloud Computing at ITC | Draw an architecture for a scenario; see equivalent products across vendors; hand in for checks (learning mode) | Draws a 3-tier app from blank without reading help |
| Teacher | Writes scenarios and checks (learning mode, through a host) | Write a challenge (scenario + rules); see which rules each student met | Writes a challenge in 20 minutes; never grades the rule-checkable parts by eye |

Research before M1 (5 people, think-aloud, 20 minutes each, on the clickable mock): can they find a service without
knowing a vendor's name? do they read zones as containers? do they find and use "Show as"?

## 3. Principles

1. **Neutral core, swappable packs.** The file stores roles and zone kinds; a pack decides names and icons. Changing the
   pack never moves or loses anything. A role with no product in a pack shows its generic name and line icon.
2. **Role first, product second.** A block reads as its name, then its product (`orders-db` over `RDS` or `PostgreSQL`).
   Checks read roles, so any product is a correct answer.
3. **3D that explains.** Shape is the kind (a rack server is a virtual machine or an autoscaling group of them, a box runs
   other code, a cylinder keeps data, a low box stores files, a plate is people or devices outside the system); colour is the category; the sticker on top is the product. A flat view is one click away.
4. **Real icons, shown as they are.** Official AWS icons and project logos sit upright on a light sticker, never redrawn,
   recoloured or skewed. AWS icons fill their sticker and take its rounded corners (instructor's decision, section 12).
5. **Never stuck.** No blocking dialogs; everything can be undone; the diagram autosaves.
6. **The diagram is the document.** One small, readable JSON format (section 6) that people, checkers and git can read.
7. **Fits the screen people have.** Designed at 1280 × 720 first and grows to large monitors (section 9).

## 4. Scope

### v1 (M1) — the editor
- **3D canvas** (isometric) with pan, zoom, fit, minimap. Blocks snap to grid cells; arrow keys move one cell along a grid
  axis; **Rotate view** turns the camera in 90° steps (the file does not change). The flat view (the file from above) comes in M2.
- Blocks drawn back to front; outer edges rounded (5 px); connections along the grid axes with right-angle turns at half
  block height, in midair and in a colour of their own (decision 65); labels as pills on the longest straight part.
- **Palette** by category; search reads every pack ("postgres", "rds", "sql" all find Relational database). Drag onto the
  canvas, or select and press Enter to add at the centre. A **custom block** takes any name and a line icon.
- **Zones**: region, network, failure zone, subnet (public or private), group. Drop a block inside to put it there; zones nest.
- **Connections**: request (solid), async message (dashed), data (dotted), optional label.
- **Inspector**: name, role, what each pack shows (and a product choice where a pack has several), zone, connections, notes.
- **Show as** (icon pack): Generic, AWS, Open source. Per-block product override within a pack.
- Undo / redo (100 steps), duplicate, delete, multi-select, align. Keyboard map in the design page.
- Files: autosave in the browser; Open / Save as `.archboard.json`; Export PNG and SVG.
- Templates: Blank, Static website, 3-tier web app, Microservices, Serverless API, Event pipeline.
- Light and dark themes; English UI.

### v1.5 (M2) — the Eraser-like layer
- **Diagram as code** in a text panel (Split view) or full width (Code view); text and canvas are two views of one diagram.
  Typing updates the canvas after a short pause; canvas edits rewrite the text. An error is underlined on its line with a
  plain message; the canvas keeps the last valid diagram. New blocks from text are placed by **auto-layout** (ELK).
  Syntax (ours, draft):

  ```text
  title "Online shop"
  show aws                       // pack: generic | aws | oss

  Customers: client
  media: object-storage

  network shop-net {
    subnet public-a public {
      web-lb: load-balancer
    }
    subnet private-a private {
      app-1, app-2: vm
      orders-db: relational-db [product: postgresql]
    }
  }

  Customers > web-lb "HTTPS"     // request
  web-lb > app-1, app-2
  app-1 ~> jobs                  // async message
  orders-db .> media "backups"   // data
  ```
- **Auto-layout** for the whole diagram or one zone. **Notes**: a Markdown document inside the file. **Present** mode.
- **Share and embed** (when hosted): read-only link and `<iframe>` embed.

### v2 (M3) — learning mode and packs
- **Learning mode** (an add-on a host turns on): hints from the rule engine, a challenge brief, "Check" with a result per rule.
- More packs: Google Cloud, Azure, Kubernetes, if their icons' terms allow (section 5).

### v3 (M4) — simulator (section 13)
Simulate mode: scenario picker, run and step controls, blocks filling with load, moving traffic dots, failed blocks and zones
switched off, results panel with a verdict, capacity settings per block, scenario files. Pack-independent; works at 1280 × 720.

### v4 (M5) — labs (section 14)
A host add-on: a brief, a starting diagram, scenarios to survive and behaviour checks, scored by the host through the checker API.

### Accounts (section 8.4)
Sign in with GitHub or Google, or with an app account (a username and a password, decision 59) that GitHub and Google
can be linked to, where the editor is served by the cloud service; each person's diagrams online, saved as they change,
with conflicts settled by the person. The editor without the service (GitHub Pages, a fresh clone) and every
embed work as before, with no sign-in.

### Later
Cost estimate, Terraform export, AI first draft, real-time co-editing.

### Not doing
Deploying anything. Reading anyone's cloud account. Free drawing not tied to blocks (use a whiteboard for that).

## 5. Catalog and icon packs

The neutral catalog (roles, categories, block shapes) and the packs are generated by `tools/fetch_icons.py` into
`design/icons/manifest.json` (and `catalog.js`). Sources, pins and licences: `design/icons/SOURCES.md`.

**Roles (35, plus the custom block):** users, mobile app, device, external system, web front end, service, batch job, DNS, CDN, load balancer,
API gateway, web firewall, NAT, network gateway, virtual machine, autoscaling group, containers, Kubernetes cluster, function, image
registry, object / block / file storage, relational / NoSQL database, cache, search index, data warehouse, queue, pub/sub
topic, event stream, monitoring, logs, identity, secrets.

**Packs:**

| Pack | Shows | Source and terms |
|---|---|---|
| Generic | Role name and our line icon | Ours |
| AWS | Every AWS service (307) and 187 parts of services (Application Load Balancer, S3 storage classes, IAM role...) with the official icon, and 5 zone icons; decision 63 | AWS Architecture Icons, release 2026-07-31. AWS: "We allow customers and partners to use these toolkits and assets to create architecture diagrams." Shown upright and uncoloured; corners rounded to match the stickers (section 12). |
| Open source | Projects under OSI-approved licences, with their logos (29 logos) | Logos from gilbarbara/logos (CC0, pinned commit), Simple Icons 16.38.0 (CC0) and cncf/artwork (CoreDNS, Linux Foundation trademark policy). Project licences read from each repository on 2026-11-20. |

Left out of the Open source pack (licence not OSI-approved, read 2026-11-20): HashiCorp Nomad and Vault (BSL 1.1),
ScyllaDB (source-available agreement, April 2026), MongoDB (SSPL), OpenFaaS CE (EULA, commercial use needs a licence).
Redis is listed under its AGPLv3 option; Valkey is the default cache. Without a logo yet: Varnish, ModSecurity, Grafana Loki.

Logos and product names are trademarks of their owners and are used only to name the products.

**The AWS catalog** is `tools/aws_catalog.txt`: one line per service or part, with its icon, name, short name, role, a few
words on what it is, and search words. `fetch_icons.py` stops when the icon package holds a service that has no line, so a
newer package cannot leave one out unnoticed. Each role keeps one product of its own (`{ "pack": "aws" }`, for example RDS for
a relational database); every other service is named (`{ "pack": "aws", "product": "aurora" }`). An id this version does not
know shows its own text and the role's line icon, never another service.

**Search** (`apps/editor/src/catalog/search.ts`) covers neutral blocks, zones, AWS and open source together, in the palette
and, for a block with many choices, in its Technology setting. Every word typed has to match a name, abbreviation, search word
or description. The best match comes first and Enter adds it; before anything is typed the palette lists the neutral blocks.

## 6. Diagram format v1

```json
{
  "format": "archboard",
  "version": 1,
  "title": "Online shop",
  "show": "aws",
  "zones": [
    { "id": "z1", "kind": "network", "label": "shop-net", "x": 3, "y": -0.5, "w": 13.5, "h": 11 },
    { "id": "z2", "kind": "subnet", "access": "public",  "label": "public-a",  "parent": "z1", "x": 3.8, "y": 0.5, "w": 3.8, "h": 9.2 },
    { "id": "z3", "kind": "subnet", "access": "private", "label": "private-a", "parent": "z1", "x": 8.6, "y": 0.5, "w": 7.2, "h": 9.2 }
  ],
  "nodes": [
    { "id": "n1", "role": "client", "label": "Customers", "x": 0, "y": 6 },
    { "id": "n2", "role": "load-balancer", "label": "web-lb", "zone": "z2", "x": 5.7, "y": 6 },
    { "id": "n3", "role": "vm", "label": "app-1", "zone": "z3", "x": 10.2, "y": 3 },
    { "id": "n4", "role": "relational-db", "label": "orders-db", "zone": "z3", "x": 14, "y": 3, "product": { "oss": "postgresql" } }
  ],
  "edges": [
    { "id": "e1", "from": "n1", "to": "n2", "kind": "request", "label": "HTTPS" },
    { "id": "e2", "from": "n2", "to": "n3", "kind": "request" },
    { "id": "e3", "from": "n3", "to": "n4", "kind": "request", "label": "SQL" }
  ]
}
```

- `show` is the pack the diagram opens in; it changes names and icons only.
- Connections store no route. The editor routes each one along the grid axes, trying an L-shaped and a Z-shaped path
  and keeping one that crosses no other block; a hand-drawn bend is not part of v1.
- Zone kinds: `region`, `network`, `zone` (failure zone), `subnet` (with `access`), `group`. Packs name them (AWS: VPC, Availability Zone).
- Positions are **ground grid cells**, not pixels: a node's `x, y` is the centre of its footprint, a zone's `x, y, w, h` its
  rectangle on the ground (halves allowed). The 3D view projects them (one cell = 34.64 px across, 20 px down at 100%); the
  flat view draws them from above. The file does not depend on the view, zoom or rotation.
- `technology` names the product of one block: `{ "pack": "aws", "product": "cognito" }`, `{ "pack": "oss", "product": "mysql" }`,
  `{ "pack": "aws" }` for the role's own AWS product, or `{ "pack": "custom", "product": "any name" }` (decisions 45 and 63).
- `product` (older files) optionally picks a product per pack for one node (`{ "oss": "mysql" }`); it must be one the pack lists for that role.
- A custom block is `{ "role": "custom", "icon": "<line icon name>", "label": "..." }`.
- `sim` (optional) on a node holds its capacity settings, and `sim` (optional) on an edge a traffic share or link latency
  (section 13.2). Both are **known v1 fields**, so a v1 reader keeps them; a file without them opens and simulates with the
  role defaults (section 13.3).
- **An exported SVG carries the file** (decision 60): Export SVG picture writes the diagram's file text, escaped, into
  `<metadata id="archboard-diagram" data-format="archboard">` right after the root `<svg>` tag, and File, Open accepts
  such an SVG as well as JSON (`parseDiagramFile` in `packages/engine/src/svgfile.ts`). The picture shows wherever an
  image shows (a README, a Markdown preview); the file inside goes through the same schema and limits as any file, and
  the picture is scanned only up to 8 MB. A drawing program that rewrites the text as CDATA keeps it readable.
- Never store view state (selection, measured sizes). Limits checked on open and on servers: 200 nodes, 400 edges, 40 zones,
  labels ≤ 60 characters, notes ≤ 500, file ≤ 256 KB. Unknown fields are dropped; an unknown role or a dangling edge makes
  the file invalid with a message that names it. Later versions only add fields; v1 files must always open.

## 7. Rule engine (learning mode, v2; built in M3, `packages/engine/src/rules.ts`)

A challenge is a scenario plus rules over roles, zones and edges, never over positions, labels or packs:

```json
{ "id": "r1", "points": 2, "text": "Users reach the app through a load balancer",
  "rule": { "path": ["client", "load-balancer", ["vm", "service", "containers", "kubernetes"]] } }
{ "id": "r2", "points": 2, "text": "The database is not in a public subnet",
  "rule": { "placement": { "role": "relational-db", "notIn": { "kind": "subnet", "access": "public" } } } }
{ "id": "r3", "points": 1, "text": "The app runs in at least two failure zones",
  "rule": { "spread": { "roles": ["vm", "service"], "zoneKind": "zone", "min": 2 } } }
{ "id": "r4", "points": 1, "text": "Users never talk to the database directly",
  "rule": { "noEdge": { "from": "client", "to": "relational-db" } } }
```

Rule kinds: `count`, `path`, `placement`, `spread`, `noEdge`, `edgeKind`. One TypeScript implementation runs in the browser (live hints)
and in the checker service (the judge), so the two can never disagree (section 12, decision 9).

A ruleset file is `{"format": "archboard-rules", "version": 1, "title"?, "rules": [{id, points, text, hint?, rule}]}` (at most
100 rules, 0 to 100 points each, ids unique). Wherever a rule names a role it takes one role id or a list (at most 20); a zone
is matched by `{kind?, access?}` (access only for subnets). What each kind means (decision 35):

| Rule | Shape | Passes when |
|---|---|---|
| `count` | `{role, min?, max?, in?}` | the number of blocks of the role (inside a matching zone, if `in`) is within min and max |
| `path` | `{path: [roles, ...], kinds?}` | a chain of blocks of those roles exists, each step one direct connection **in its direction**, no block twice; `kinds` limits the connection kinds. It does not forbid a shortcut: pair it with `noEdge`. |
| `placement` | `{role, in?, notIn?}` | at least one block of the role exists, every one is inside a zone matching `in` and none inside one matching `notIn` |
| `spread` | `{roles, zoneKind, min}` | the blocks of those roles stand in at least `min` different zones of that kind |
| `noEdge` | `{from, to, oneWay?}` | blocks of both roles exist and none is directly connected to the other, **in either direction** unless `oneWay` |
| `edgeKind` | `{from, to, kind}` | at least one connection from the first role to the second exists, and every one is of that kind |

"Inside" follows the file's zone and parent chain, and any enclosing zone counts (a database in a subnet is in the network that
holds the subnet). A rule that only forbids something fails while there is nothing to check, so **a blank diagram scores 0**.
Messages say what was found, naming blocks by label in id order; the path search remembers dead ends and stops after a fixed
number of steps, so a diagram built to make it explode is answered fast and the same in the browser and the checker.
`checkDiagram(diagram, ruleset)` is the checker's whole job for untrusted input and answers in the shape of section 8.2.
Behaviour checks that need the simulator are part of labs (section 14).

## 8. Integration: embed API and checker API

The editor owns the editor, the format, the packs, the rules and the checker. A host owns people, deadlines and marks.
They meet through two small, versioned APIs; neither imports the other's code.

```
 Host page                                            Archboard (own origin)
 ┌──────────────────────────────────┐   postMessage   ┌──────────────────────────────┐
 │ brief, deadline, "Hand in"        │ ─────────────▶ │ <iframe> editor              │
 │                                  │ ◀───────────── │  ready / change / submit      │
 └───────────────┬──────────────────┘                └──────────────────────────────┘
                 │ server to server: POST /v1/check {diagram, ruleset} → {results, score}
                 ▼
          Archboard checker service (stateless), or the same checker as a Python package
```

### 8.1 Embed API
- `https://<editor>/embed/?mode=edit|view|learn&origin=<host origin>` (with the slash: the page loads `../assets/`, so `/embed`
  works only where the server redirects it). Messages are JSON `{type, v: 1, ...}`, sent only to the
  declared host origin and accepted only from it.
  - host → editor: `load {diagram, readOnly, show?, packs?, brief?, rules?}`, `setTheme`, `requestSave`.
  - editor → host: `ready`, `change {diagram, dirty}` (debounced), `save {diagram}`, `submit {diagram}`, `hints {results}`.
- Built in M2 (decision 32): `mode=view` only, at `/embed/` (a second page of the same app). The origin must be https, or
  http on localhost for development. host → editor: `load {diagram, show?}` (the diagram as an object or its text; same
  size limit and schema as an opened file), `setTheme {theme}`. editor → host: `ready {mode}`, `loaded {title, nodes, edges,
  zones}`, `error {errors}` (a refused message; what is shown stays). `tools/embed-host.html` is a stand-in host.
- Built in M3 (decision 38): `mode=edit` and `mode=learn` as well. host → editor adds `hello` (answered with `ready`, for
  a host that listens late), `requestSave` (answered with `save {diagram}`), and in `load`: `readOnly` (the host locks the
  work, for example after a deadline), `brief {label?, title, text}` (Markdown, at most 5,000 characters, drawn as a tree,
  never HTML) and `rules` (a ruleset, read by the rule engine's schema). editor → host adds `change {diagram, dirty}` 0.8 s
  after the last edit (the embed has no autosave: the host keeps the work), `save {diagram}` and, in learn mode, `hints
  {results, score, max, indicative: true}` after each Check. `submit` is not built: the host's own Hand in sends
  `requestSave` and scores the `save` on its server. **Rules sent into the embed are visible to the student**: a check that
  must stay secret lives only in the server's copy, and the server scores with its own copy, never one from the browser.
  `tools/learn-host/` is a stand-in host with a server, and `challenges/` holds challenge files (`archboard-challenge`).
- A host may limit the packs offered (`packs: ["generic", "oss"]`).
- Optional JS mount for same-origin hosts: `Archboard.mount(element, {diagram, mode, onChange, onSubmit})`.
- The editor never calls a host's server, and in an embed never sees a person's identity (no sign-in, no cloud calls: the
  host keeps the work). Accounts exist only in the editor served by the cloud service (section 8.4).

### 8.2 Checker API
- `POST /v1/check` `{diagram, ruleset}` → `{valid, results: [{id, pass, points, message}], score, max}`; stateless.
- `POST /v1/check` `{diagram, lab}` (labs, section 14) also validates the diagram against the lab's budget and locks and
  re-runs every lab scenario with the simulation engine and the lab's seeds; results carry the `engine` version.
- The checker service is a small Node service around the **same TypeScript packages** (rules and simulation) the
  browser uses; hosts in any language (labsite is Flask) call it over HTTP. This replaces the earlier idea of a Python
  `archboard-check` package, because a port would drift from the browser and students would dispute marks (decision 9).
- **The host's server is the judge**; a score or a simulation result sent from a browser is never trusted.
- Built in M3 (decision 37): `apps/checker`, `POST /v1/check {diagram, ruleset}` and `GET /v1/health`. The answer is the
  rule engine's `{valid, results, score, max, errors?}` plus `engine` (the engine's version). 200 is a result (a diagram that
  is not valid scores 0 with its errors); 400 a request or definition that is not right; 401 no or unknown key;
  413 over 448 KiB for rulesets or 769 KiB for lab requests;
  415 not `application/json`; 429 over the host's rate (with `Retry-After`); 503 busy or stopped at its time limit, never a
  score. Lab responses identify the simulation engine version and report reserved or peak instance use when available.

### 8.3 First host: the course lab site (work done in labsite, not here)
A course page embeds the editor in learning mode, stores drafts and hand-ins, calls the checker, and sends the score
through its own rules (deadlines, late work, marks), following labsite's CLAUDE.md.

### 8.4 Accounts and online saving (`apps/cloud`, decisions 41 and 59)
A second service, separate from the checker: it serves the editor's build and its own API from **one address**, so the
session cookie is first-party and there is no CORS. Sign-in is **GitHub or Google by OAuth 2** (authorization code with
state; PKCE for Google), and, when the instructor turns them on, **app accounts**: a username and a password (decision
59). A person has any number of ways to sign in, all to the same account: at most one username and password, and at most
one linked account of each provider. The service keeps a display name; for each linked provider, the provider and its id
for the person; for an app account, the username and a scrypt hash of the password. No email, no picture. A provider is on
when its client id and secret are set; app accounts are on with `ARCHBOARD_PASSWORDS=1`.

- `GET /api/me` → `{user: {id, name, username, linked, fresh} | null, providers, dev, accounts: {passwords, signUp}}`;
  `POST /api/sign-out`; `DELETE /api/me` deletes the person, every way they sign in, their sessions and every diagram.
  `GET /auth/:provider` and `/auth/:provider/callback`.
- **App accounts** (decision 59): `POST /auth/password/sign-up {username, password, code?}`,
  `POST /auth/password/sign-in {username, password}`, `POST /auth/password/reset {username, code, password}`,
  `PUT /api/me/password {password, current?, username?}`. A username is 3 to 32 of a–z, 0–9, `.`, `_`, `-`, starting with
  a letter or digit, not case-sensitive; it is also the display name. A password is 10 to 200 characters with no
  character-class rules, not the username and not one of the most common passwords. Passwords are hashed with Node's own
  `crypto.scrypt` (async, 16-byte random salt, N = 2^15, r = 8, p = 3, settings stored with the hash and raised at the next
  sign-in when they change; at most four hashes at once), compared in constant time; an unknown username is checked
  against a dummy hash, and it gets the same answer as a wrong password ("Wrong username or password."). A new password
  needs the current one, except in the ten minutes after signing in with a linked provider (`fresh`: the way to replace a
  forgotten password yourself); it ends the person's other sessions. **Reset**: there is no email; the instructor runs
  `dist/reset-password.js <username>` on the server, which prints a one-time code (one hour, only its hash kept); the code,
  the username and a new password on the sign-in page set the password and end every session of that person.
- **Who may create an account** (`accounts.signUp`): `open`, or `code` when `ARCHBOARD_SIGNUP_CODE` is set: a password
  sign-up needs the code, and a first sign-in with a provider no one has linked is refused (`signin/?signin=no-account`:
  create an account, then link the provider). Test accounts always make an account. `off` when app accounts are off
  (then a first provider sign-in makes an account, as before).
- **Linking**: `POST /api/me/links/:provider` (Origin checked) answers the provider's address and sets the OAuth cookie
  with "link" and the person's id; the callback links only if that same person is still signed in in that browser, and
  comes back to `app/?link=ok`, `taken` (that provider account already signs in someone else; nothing changes), `other`
  (this account already has another one of that provider; unlink it first) or `failed`. `DELETE /api/me/links/:provider`
  unlinks, except the last way to sign in (409). With `ARCHBOARD_DEV_LOGIN`, `POST /api/me/links/dev {name}` links a test
  account the same way, for the checks.
- **Limits on signing in and up** (429 with `Retry-After`): sign-in and reset per username 10 tries, then 1 a minute;
  per client address 60, then 30 a minute (generous: a classroom shares one NAT address); sign-up per address 30, then 10
  a minute. Each can be changed (`ARCHBOARD_RATE_SIGNIN_USER`, `_SIGNIN_IP`, `_SIGNUP_IP`, as `burst/per minute`). The
  client address is the socket's, or the header named by `ARCHBOARD_CLIENT_IP_HEADER` (`CF-Connecting-IP` behind
  Cloudflare), which is only trusted when named. These forms take JSON only, at most 4 KB.
- `GET /api/diagrams` (id, title, version, updated, bytes; at most 500 a person), `POST /api/diagrams {diagram}`,
  `GET|DELETE /api/diagrams/:id`, `PUT /api/diagrams/:id {diagram, base}` → the new version, or **409 with the current copy**
  when someone saved since `base`. Every diagram goes through the file format's schema and limits and is stored as its
  canonical text. Another person's diagram is 404, never 403.
- Sessions: a 32-byte random token in an HttpOnly, SameSite=Lax cookie (`__Host-` and Secure on https); the database keeps
  only its SHA-256; 30 days from the last visit, renewed when under 15 are left. A request that changes anything must carry
  the editor's own `Origin`. 120 requests a minute a person. The log has time, path, status, duration and the person's id,
  never a body, a name or a cookie.
- The editor asks `/api/me` at start; anything but the service's JSON (GitHub Pages, the dev server) means no service, and
  nothing changes. Signed in, the diagram on screen is one of the person's online diagrams: a change is sent a second after
  the last one with the version it was made to; New and Open start a new online diagram; Open lists the online diagrams
  (with "Open a file" inside). The browser's autosave stays underneath, so a lost connection loses nothing (Offline, then
  sent when it returns, or on the next visit). A conflict stops saving until the person chooses: keep this one, use the
  other one (this one stays in Undo) or keep both (this one becomes a copy).
- **Shared computers**: signing out removes the autosave, the link to the online diagram and the undo history, and shows the
  template. On the first sign-in in a browser, work already there becomes a new online diagram; work left by another
  person is never put into this account. Work not yet online when a session ends stays until the same person signs in.
  Signing out in one tab signs out every tab of that browser (a `storage` event), so another open tab cannot write the
  diagram back.
- `ARCHBOARD_DEV_LOGIN=1` offers test accounts with no provider, only when the address is localhost, and the service then
  listens on 127.0.0.1 only (for the checks and for trying it). `tools/check_cloud.py` checks all of the above in a browser against the real service.
- The editor shows the username and password forms (Sign in, Create account, Forgot your password?) only when `/api/me`
  says `accounts.passwords`; the account menu's **Sign-in methods…** dialog changes or adds the password and links and
  unlinks each provider (Unlink is off for the last way to sign in). The log never holds a username, a password or a code.

## 9. Screens and quality bar

Designed for 16:9 laptops and monitors. The editor's layout answers its own size (container queries), so it works the same
embedded in a narrower host page.

| Screen | Size the editor gets | Layout |
|---|---|---|
| 15.6" Full HD laptop at 150% scaling | 1280 × 720 (smallest supported for editing) | Palette as a 64 px icon rail, inspector 288 px, icon-only view switch, "Show as" as a select, 48 px bars, no minimap |
| 15.6" HD laptop | 1366 × 768 | Palette 240 px, inspector 296 px, icon-only view switch, compact bars |
| 15.6" Full HD laptop at 125% | 1536 × 864 | Palette 240 px, inspector 296 px, "Show as" select, minimap |
| 22"–24" Full HD monitor (e.g. Dell 22") | 1920 × 1080 | Full layout: palette 264 px, inspector 320 px |
| 27" QHD monitor | 2560 × 1440 | Full layout; extra space goes to the canvas |
| Below 1024 px wide | tablet, phone | Canvas full screen; palette and inspector as bottom sheets |

- First paint < 1.5 s on a classroom laptop; 150 blocks pan and zoom smoothly at 1280 × 720.
- WCAG 2.2 AA contrast in both themes; every action reachable by keyboard; visible focus; `prefers-reduced-motion` respected.
- No sideways page scroll at any width (the canvas pans inside itself).
- Works offline once loaded; no third-party requests (fonts and icons bundled).

## 10. Stack (decided 2026-11-20)

One repository, npm workspaces, TypeScript everywhere, Node 22 LTS.

```
packages/engine   file format + zod schema, rules, simulation engine, scenario and lab formats.
                  Plain TypeScript: no DOM, no framework, no clock, no Math.random. Fully unit-tested.
apps/editor       the editor: a static single-page app (Vite build), embeddable by iframe.
apps/checker      the checker service: a small HTTP service around packages/engine, one Docker container.
tools/            fetch_icons.py and other scripts.   design/   tokens, icons, design page.
```

**Editor (`apps/editor`)**
- React 19, TypeScript, Vite (a static SPA, no server rendering: no Next.js).
- Tailwind CSS 4 with our `design/tokens.css`; shadcn/ui (Radix) for panels, menus, dialogs, inputs.
- State: Zustand. The diagram store holds the file; a separate simulation store holds the latest tick. Components subscribe
  to their own slice (one block reads only its own numbers), so a tick or a drag re-renders only what changed.
- **Canvas renderer: our own SVG scene. No Three.js, no WebGL, no React Flow.** An isometric view is a fixed 2D projection,
  so SVG draws it exactly, and React Flow assumes rectangular nodes in screen space. Pan and zoom: `d3-zoom`. Hit testing in
  ground cells, drag with snap, box select, connecting, grid routing and keyboard access are our code (the largest cost of
  M1). The design page's script is the reference geometry.
- Fast paths stay out of React: dragging moves the block directly and writes the store once on drop; traffic dots are SVG
  animations (still dots under reduced motion); the simulation worker posts at most 10 updates a second.
- Web Workers for the simulation and for auto-layout (elkjs), talked to through Comlink.
- Code view: CodeMirror 6 with a small grammar for our syntax.
- Export: SVG directly, PNG by drawing that SVG to a canvas.
- Fonts bundled with `@fontsource` (JetBrains Mono, IBM Plex Sans); icons from `tools/fetch_icons.py`. No third-party requests.
- Interface strings in one file per language, English only for now, so a translation needs no code change.

**Checker service (`apps/checker`)**
- Hono on Node 22, TypeScript, running the same `packages/engine` the browser uses, so a score always matches what the
  student saw. Endpoints: `POST /v1/check`, `GET /v1/health`.
- Stateless: no database, no accounts, no student data. Every request body is untrusted: zod schema and the size limits of
  section 6, then rules and simulations in a `worker_threads` worker with a time limit and a memory limit (`resourceLimits`).
- One API key per host (`Authorization: Bearer`), a rate limit per key, results stamped with the `engine` version.
- One Docker container. First deployment: next to labsite on the instructor's server, on the same Docker network, so labsite
  (Flask) calls it at an internal address and it is not exposed to the internet.
- Not Python (the engine would exist twice and drift), not NestJS (boilerplate for two endpoints), not Express (older,
  untyped), not free serverless or edge plans (CPU-time limits can cut a simulation short).

**Cloud service (`apps/cloud`, decisions 41 and 59)**: Hono on Node 22 with Node's own SQLite (`node:sqlite`, no native package),
bundled by esbuild into one file; it serves the editor's build and the API of section 8.4 from one address. Sign-in is
written against the providers' OAuth endpoints directly (three requests each), not with a library: the one in use for this,
`arctic`, is marked deprecated on npm. App-account passwords use Node's own `crypto.scrypt`, no package. Postgres only if it
outgrows one server.

**Later, only when wanted:** real-time co-editing with
Yjs and a Hocuspocus server in the same service.

**Quality tools:** Vitest (engine, stores, components), Playwright (editor at 1280 × 720, 1366 × 768, 1536 × 864 and
1920 × 1080, light and dark), a determinism test that runs the same scenario in Node and in a browser worker and compares
the results exactly. GitHub Actions: typecheck, test, build on every push; the editor deploys to GitHub Pages from `main`.

## 11. Milestones

| | What | Done when |
|---|---|---|
| M0 | Spec, design system, key screens, icon packs (this) | The instructor approves the look and the scope |
| M1 | Editor core: 3D canvas, palette, zones, connections, inspector, packs, undo, files, templates, themes, responsive layout | Someone draws the 3-tier template from blank at 1280 × 720; the JSON round-trips; pack switching loses nothing |
| M2 | Diagram as code with two-way sync, auto-layout, notes, flat view, export, accessibility pass | Text → canvas → text keeps the same diagram; section 9 passes |
| M3 | Learning mode, rule engine, embed API, checker API; first host (labsite course page, work done in labsite) | A host page embeds the editor and gets a server-side score; one real challenge used in class |
| M4 | **Simulator** (section 13): Simulate mode, scenarios, engine in a Web Worker, results and verdict, capacity settings, scenario files | The design page's Screen E works on a real diagram at 1280 × 720; the same scenario gives the same numbers in the browser and in Node |
| M5 | **Labs** (section 14): lab files, budget and locks, behaviour checks, server re-run through the checker API; labsite runs a lab | One real lab used in class, scored on the server |

## 12. Decisions

### Decided by the instructor (2026-11-20)

Separate project; plan and design first; soft neo-brutalism with the reference site's look and 3D blocks; Eraser-like
features; integration only through an API or plugin; small rounded edges on blocks; real product icons; **generic for any
system architecture, not tied to AWS or one course**; built for 16:9 laptops (15.6") and monitors (22" and up).

Simulator and labs: add a **simulator** after M3 that runs problem scenarios (load, block, zone and region failures, slow
database, cache misses, queue backlog, link cut) with a step-through and narration, per-block capacity settings with role
defaults so a diagram works with no settings, results on the canvas and in a panel, a plain verdict naming the bottleneck or
single point of failure, and versioned scenario files. It is a **teaching model with indicative numbers**, pure code over the
diagram JSON in a Web Worker, never a cloud emulator, never deploys anything, reads roles not products, adds only optional
fields (v1 files still open), and works at 1280 × 720 with our tokens and both themes. **Labs** come after the simulator as a
host add-on: brief, starting diagram, scenarios, behaviour checks; the host re-runs the simulation on its server through the
checker API to score. Learning mode and labs stay add-ons; the core stays course-neutral.

### Decided on the instructor's behalf (2026-11-20, "decide for me and go with the best practice")

Each can be reversed; the reason is given so a later change knows what it trades.

| # | Decision | Reason |
|---|---|---|
| 1 | **M0 design approved**; M1 may start. | The design page and this spec cover every M1 screen. |
| 2 | **Canvas: our own SVG renderer** (no Three.js, no React Flow). | The only way to get the chosen isometric blocks with grid routing; costs the most in M1. |
| 3 | **File stores ground grid cells and roles**, never pixels or product names. | Packs, the flat view, the simulator and checks all rely on it. |
| 4 | **Stack as in section 10**: React 19 + Vite + Zustand + shadcn editor; one TypeScript engine package; Hono checker service. | Fewest mistakes for AI-assisted building, shadcn is React-first, labsite's portal is React; one engine means marks never disagree with the browser. |
| 5 | **Name "Archboard" stays the working name.** | Renaming is cheap until a public launch. A trademark search comes before any public launch (still open, below). |
| 6 | **AWS icon files are fetched at build time, not committed.** | AWS's wording covers making diagrams; redistributing the files in a public repository is a separate question, so the cautious choice. The deployed editor does serve them to its users, inside the diagram tool, as other diagram tools do; without them (a fresh clone, CI) the editor shows the generic line icons. |
| 7 | **Draft text syntax (section 4) approved**, refined while building M2. | Good enough to build against; small changes are cheap before M2 ships. |
| 8 | **Hosting**: the editor on GitHub Pages; the checker service in Docker next to labsite on the instructor's server, internal only. Since decision 41, the editor with accounts is served by the cloud service (public, https); GitHub Pages stays as the version without accounts. | Free, already where the repository is; the checker needs no public address. |
| 9 | **One TypeScript engine** in the browser's Web Worker and in the Node checker; the Python `archboard-check` package is dropped. | A port would drift and students would dispute marks. labsite calls the checker over HTTP. |
| 10 | **Engine: rate-based, fixed 1 s step**, deterministic (section 13.4). Discrete-event is not planned. | Fast, simple, identical in browser and server; per-request detail is not needed for a teaching model. |
| 11 | **Behaviour table (13.3) adopted as the starting defaults**, tuned during M4 testing with real diagrams. | Indicative by design; tuning needs a working engine. |
| 12 | **Scenario files**: saved with a reference to the diagram (title and hash); "Export with diagram" embeds it for sharing. | Small files by default, one-file sharing when wanted. |
| 13 | **Step-through narration** uses the active pack's product names; the logic uses roles. | Reads naturally ("RDS"), stays pack-independent underneath. |
| 14 | **Lab budget**: a total instance count in M5; a cost model only if wanted later. | Simple to explain and to check. |
| 15 | **Next pack**: Kubernetes, after its icon terms are read; Google Cloud and Azure later. | Clearest open terms; useful for any stack. |
| 16 | **No AI first draft** for now. | Needs an API key, a budget and a privacy decision. |
| 17 | **English only**, with strings kept in one file so translation needs no code change. | Cheapest now, open later. |
| 18 | **Connections are routed automatically**; the file stores no bends. | Keeps the file clean and the text view simple; hand-drawn bends can be added later as an optional field. |
| 19 | **Roles and zone kinds have one source**, `packages/engine/src/roles.json`; `tools/fetch_icons.py` reads it, and a test fails if the manifest differs. | One list, so the engine, the packs and the editor cannot disagree. |
| 20 | **The flat view moves to M2**; M1 is the 3D view only. | M1 is already the largest milestone. |
| 21 | **Zone membership follows position**: after any change, a zone's parent is the smallest zone holding its whole rectangle and a block's zone the innermost zone it stands in. Moving a zone (by its name tab) moves everything inside it. | One rule, so the file never disagrees with the canvas, whatever was dragged where. |
| 22 | **Positions and zone corners snap to half cells** as they are dropped (as seen in the current view). | Tidy diagrams and stable text in the code view. |
| 23 | **Labels are placed automatically**: zone tabs first, then connection labels, each at the first candidate place that covers no block and no other label. Decision 65 replaces the tabs with nameplates. | Readable diagrams without hand-placing labels; no extra fields in the file. |
| 24 | **Exported pictures** are standalone (embedded fonts and icons), without the grid, selection or handles; PNG at twice the screen resolution. | They look the same in slides, documents and chats. |
| 25 | **The text format** (`packages/engine/src/text.ts`): names are unquoted when they are letters, digits, `-`, `_` and `.`, otherwise "quoted" (keywords too); two blocks with the same name get `[id: n3]` and are reached with `@n3`; attributes are `product` (the open-source product), `icon` (custom blocks) and `id`; `//` starts a comment. Zone names are not unique and are not referenced. | Readable text that round-trips every diagram, including duplicate names. |
| 26 | **Text merges into the file by name.** Blocks the text still names keep their id, position, notes, capacity settings and other packs' products; new names are new blocks; missing names are removed. A rename in the text is a rename: when a name disappears and a new one appears with the same role in the same zone (for zones: same kind, same parent), it is the same block or zone, keeping its id, place, notes and connections. Within one such group the k-th old item pairs with the k-th new one, and only when the counts are equal; otherwise (a rename and a removal in the same place, or a rename that also changes the role) it stays a removal plus an addition, which Undo reverses. A connection still using the old name offers the new one as a fix. Connections match by their two ends. The text decides what is inside what: blocks and zones are moved into the zone the text puts them in, and zones grow to hold their contents, so the canvas and the nesting agree. | The text never loses what it cannot say, and the canvas never contradicts the text. |
| 27 | **The canvas rewrites the text**, so comments in the text are lost when something is changed on the canvas. Notes and capacity settings live only in the file and the panels, not in the text. | Two-way sync with a simple printer; comments are rare in short diagrams. |
| 28 | **New blocks from text are placed by a fixed rule** (inside their zone at the first free spot, else next to a block they connect to), not by ELK; ELK runs only when Auto-layout is pressed. | Typing must not rearrange the user's diagram; the rule is instant and deterministic. |
| 29 | **The flat view is a look, not a layout**: a 3D / Flat switch on the canvas (it works in Split too), view-only like Rotate view. Seen from above a cell is 44 px; blocks are cards the size of their footprint with a hard shadow (discs for stores, dark servers with three status lights), names under the card; zones are rounded areas with their nameplate on the border (decision 65). A connection that enters or leaves a card vertically stops below the name. The top bar's "3D" became "Canvas". | One file, two looks; Split keeps whichever look was chosen. |
| 30 | **Notes sit beside the text**: the side panel in Split and Code has two tabs, Text and Notes. Notes are Markdown (headings, lists, quotes, fenced code, inline code, bold, italic, https links only), drawn from a parsed tree as React elements; nothing in a note is ever read as HTML. Typing is one undo step. | A wide place to write; files from anyone are safe to open. |
| 31 | **Present mode** shows only the canvas (full screen when the browser allows): the whole diagram first, then each zone in reading order (outer zones first). Arrows, Space, Page Up/Down, Home, End step; Esc exits. The view glides 0.42 s (instantly with reduced motion), zooms to at most 160 % and keeps room for the bar. Nothing can be changed while presenting. | Teaching from the diagram without the editor's chrome; zones are the natural chapters. |
| 32 | **The embed's first version is view-only** (`/embed/?mode=view&origin=…`). It listens only to its parent window at the declared origin and posts only there, never reads or writes the editor's autosave, does not save the host's theme, and answers `loaded` and `error` (added to section 8.1). Edit and learning modes come with M3. Hosting it (for example on GitHub Pages) is left to the instructor. | Hosts can show diagrams now; nothing a host sends can change the user's own work. |
| 33 | **Offline by a service worker** written at build time (`apps/editor/offline.ts`): it keeps a copy of every file of the build, pages network first, hashed files from the copy, one cache per build. Section 9's "works offline once loaded" is checked by going offline after load (text view, notes, auto-layout) and reopening the page offline. | Before it, a dropped network made the text view and notes fail to load and took the whole editor down; preloading parts would not cover icons, the layout worker or a reload. |
| 34 | **How section 9 is measured** (`tools/check_quality.py`): "classroom laptop" is Chrome with the CPU slowed 4x and a 20 Mbit/s, 20 ms network, cache empty (median of 3 loads); "smooth" for 150 blocks is real drags and wheel turns with the CPU slowed 2x, median frame at most 20 ms and 95 % at most 34 ms, with no more frames counted than 60 a second (one timer only); contrast and names by axe-core 4.10.3 (WCAG 2.2 AA tags) on every screen in both themes, plus two passes of our own where axe cannot decide: every text and tspan on the canvas (blocks, zone tabs, connection labels; 3D, flat and the AWS pack) against the shapes under it, and page text axe leaves undecided against its composited background (a block's product name is 88 % ink on its face colour for this); every visible control reached with Tab (members of a toolbar or group through its tab stop) and a ring on every stop; every canvas action has a keyboard route, checked in `check_editor.py` (decision 36). Small text in a colour (code highlighting) uses the `-text` tokens (`--marker-text`, `--port-text`), which reach 4.5:1 on every surface. | A target that is not measured is not met; these numbers are written down so a later change can be held to them. |
| 35 | **What each rule means** is fixed in section 7: zone chain not geometry, forbidding rules fail on an empty diagram, `path` directed and simple, `noEdge` both ways by default, `edgeKind` needs at least one connection. `points` in a result is what the rule is worth; `score` adds up the rules that pass. | A student's mark must not depend on where blocks stand, which pack is shown or what they are called, and handing in nothing must not earn points. |
| 36 | **Every canvas action by keyboard.** Blocks, zone tabs and connections are tab stops with their ring drawn on the shape. Block: Enter selects (or ends Connect to), arrows move one cell, Delete removes. Zone tab: Enter selects, arrows move the zone with its contents, Shift and arrows resize it by a cell, Delete removes it. Connection: Enter selects it (the inspector edits kind and label), Delete removes it. Adding is the palette (or A); connecting is the inspector's Connect to, then Enter on the other block. A side panel that cannot load shows Retry in its place; the canvas keeps working. | Section 9 asks for every action, not every control; before this, zones and connections could only be changed with a mouse. |
| 37 | **The checker service as built**: Hono 4.13 on Node 22, bundled by esbuild into two files (`server.js`, `worker.js`) so the image holds Node and nothing else. Each check runs in a fresh worker thread with a 2 s time limit and a 96 MB heap; 4 at once and 200 waiting, then 503. Host keys come only from `ARCHBOARD_KEYS` (`name:secret`, secrets of 24+ characters, compared by SHA-256 in constant time); 120 checks a minute per key with a burst of 120 (a class handing in at once). No CORS, no storage, and the log holds time, path, status, duration and host name, never a body or a key. | A body is untrusted, so the worst it can do is fail its own check; nothing of one request stays for the next; a browser can never call the judge. |
| 38 | **Learning mode as built** follows the design page's Screen C: the brief, the score, Check and a result per rule in a column left of the editor; the editing area beside it keeps the top bar (without New and Open: the host owns the diagram, and there is no Saved chip), the palette and the inspector, and answers its own width. Check runs the rules in the browser and is labelled indicative; the last result stays until the next Check and says when the diagram changed since. `readOnly` keeps the brief and the checks beside a locked canvas. `submit` is dropped for `requestSave` (above). | The student needs the editing tools to solve a challenge; the score that counts is always the host's, from its server. |
| 39 | **What the simulation engine computes** (M4, `packages/engine/src/sim.ts`), fixing what section 13.4 leaves open. Each 1 s tick: (1) apply the events due; (2) offered load at each source is the last `rps` point at or before t (a step, so a spike is sudden); (3) blocks are visited in **flow order** (request and async connections, plus a queue's outgoing connections, sorted topologically, id order breaking ties; a cycle is an error naming its blocks); (4) a block accepts `min(arrival, instances × capacity)` (0 when failed) and only what it accepts calls onward; (5) a load balancer splits what it accepts across healthy targets (not failed, connection not cut), by `share` if set, else evenly; any other block calls every request dependency with the full rate (or `share` × rate); (6) **cache-aside**: when a block has request connections to a cache and to a database-category block, the database gets only the misses, `1 − hitRate × the cache's accept ratio`, the cache's ratio taken from the previous tick (one tick of lag, so the order stays simple and deterministic); a cache that rejects is a miss, not an error; (7) **queues** (messaging roles) drain first, then accept new messages up to their rate and free space; the blocks a queue connects to are its consumers and drain it at their full capacity × the `backlog` factor, split evenly; an async call succeeds when its message is accepted; (8) data connections carry no traffic; (9) **served** for a request accepted at a block is the product over its calls of (the callee's accept ratio × the callee's own served share), a load balancer's the split-weighted average over its targets, cache-aside's `hit + miss × database`; a source's served share is the product over its calls; a call with `share` s counts as `1 − s + s × its success` (the other requests do not make it), and adds s × its time to latency; load enters only at client-category blocks; (10) latency per call is `latency ÷ (1 − min(util, 0.95))`, a chain's is its own plus its calls in turn (load balancer: weighted average; cache-aside: cache plus miss × database; async: the queue's only), and a tick's p95 is twice the slowest served source chain; (11) autoscaling adds instances to bring utilisation to the threshold after 30 s above it, live after `warmup` (default 60 s), and removes them after 60 s under half the threshold; functions follow demand at once (0 to 1,000) with +300 ms on a tick that added instances; (12) a failed zone switches off every block in it and in zones nested in it; `recover` clears fail, cut and slow on its target. Run results: error rate over the whole run, p95 as the 95th percentile of the ticks' p95, the longest queue, and the verdict of 13.4; the **bottleneck** is the block with the highest peak utilisation at or over 100 %; a **single point of failure** is a block or zone whose failure alone drops served below 1 − the error threshold at the scenario's starting load, while the design without that failure meets it (one tick each, no autoscaling: failure, not overload). Values are rounded to 3 decimals each tick; no clock, no Math.random. | Every ambiguous case has one stated answer before code, so the browser, the checker and a teacher reading a result agree on what the numbers mean. |
| 40 | **Simulate mode as built** (Screen E): a Design / Simulate switch in the top bar (icons under 1,600 px); the scenario panel's presets build one scenario file (Steady load and Traffic spike are one or the other; the spike is a step); Run computes the whole run in a Web Worker at once, then the timeline plays it at ×1, ×10 or ×60 (Space plays and pauses, the range input scrubs); the canvas shows the current second: blocks fill with their load and say Busy or Over capacity in words, switched-off blocks and zones go grey with an Off or down label, connections show their rate and moving dots (still under reduced motion), and dead ones are dashed red; the results panel gives the verdict for the whole run, the tiles for the current second and what happened when; a selected block shows its capacity settings there (empty fields show the role default; undoable; kept in the file), and any edit marks the run out of date. Nothing on the canvas moves in Simulate. Save scenario and Open scenario read and write `archboard-scenario` files. In the dark theme the load fill is fainter so the block's own labels keep AA contrast. Step, recovery controls and seed were subsequently implemented in decision 43. | The run is fast (0.25 s for 300 s), so playing a finished run is simpler and smoother than streaming ticks, and scrubbing is free. |
| 41 | **Accounts and online saving** (2026-11-21, asked for by the instructor; section 8.4; **amended by decision 59**: app accounts with passwords, and GitHub and Google linked to them). This reverses "no accounts" (section 10) and widens decision 8. A separate public service, `apps/cloud`, not the checker (which stays stateless and internal); one address for the editor and the API; GitHub and Google sign-in, no passwords (no reset email to send, nothing to leak), GitHub first because it is the simplest to register and its localhost callback works; only a provider id and a name kept; optimistic versions with a 409 conflict the person settles; the browser autosave kept as the offline buffer; nothing left behind on sign-out; never in an embed. Turning it on needs the instructor's OAuth apps and an https address (`docs/cloud-deploy.md`); storing people's names and diagrams on the instructor's server is the instructor's call. | People asked to keep their work across computers; passwords would need email for resets and a breach would leak them; one address avoids third-party cookies and CORS; a conflict never overwrites anyone's work silently. |

Also decided by the instructor (2026-11-20): **AWS icons get rounded corners** to match the stickers (they fill the sticker and
are clipped to its corner radius, as are the AWS zone icons in tabs). AWS's icon guidelines ask that icons not be cropped;
this trims a few pixels of each icon's background square. Reverse it by drawing the icon inset in the sticker again.

### Implementation decisions (2026-11-21)

- **45 - Mixed technologies:** requested by the instructor. Replace diagram-wide pack controls with per-block technology
  selection and product-aware palette search. Preserve legacy diagram appearance. Technology metadata survives JSON,
  diagram-as-code, undo/redo, online saving, export, embeds and simulator narration; it never changes the structural role
  or the simulation result. Custom names use the generic icon without downloading third-party assets.

- **42 - Home and sign-in pages:** the instructor requested implementation of Screens F/G. Home is `/`, editor `/app/`,
  sign-in `/signin/`, embed `/embed/`. Use the same renderer, tokens and brand. Templates open real diagrams; visiting home
  does not initialize the editor's autosave. APIs resolve from the site root, including static subfolder hosting. OAuth
  success returns to `/app/?signin=ok`, failure to `/signin/?signin=failed`. Only configured providers appear; the local
  preview offers explicitly labelled test accounts. Preserve the diagram before leaving the editor.
- **43 - M4 completed:** Step traces one request at the paused second in the worker, reconstructing the same engine state.
  IDs and reasons come from the engine; active-pack product names come from the UI. Successive requests rotate healthy
  balancer targets; seeded cache, optional-share and capacity choices replay by seed/time/request number. Shared
  dependencies reuse their earlier trace result. Queues acknowledge enqueueing without tracing the asynchronous consumer.
  Presets expose optional recovery times (spikes return to their initial load); recovery restores configured hit rate and
  consumer speed as well as capacity/latency/availability. This changes simulation results, so the engine is `sim-2`.
  Scenario edits invalidate results and stale worker replies are ignored. Autoscaling exposes threshold and warm-up.
- **44 - Work order:** the instructor moved **all labsite integration to last**. Complete the standalone simulator,
  visitor pages and other app work first. M3/M5 classroom gates still apply; this does not mark host work complete.

### Decided by the instructor (2026-11-22)

- **46 - Looks as themes:** the instructor wants every design direction available. The editor offers three looks, each a
  full design system in light and dark, all on the same 30° isometric grid: **Drafting** (v1, the default until decision 62: warm paper,
  hard offset shadows, mono type, the green highlighter), **Stress lab** (cool graph paper, test yellow for the active
  thing, Barlow and Barlow Condensed, IBM Plex Mono for code, no offset shadows, square corners) and **Transit map**
  (signage black and white, blue for selection and focus, Overpass and Overpass Mono, capsule buttons, no offset shadows).
  A look is `data-look` on `<html>` (none means Drafting); each look sets the same token names in `design/looks/`, so
  components never ask which look is on. A Look menu in the top bar chooses it; the choice is kept in `archboard:look`
  and applied before the first paint on every page. Fonts are bundled (@fontsource), each downloaded only when shown.
  Part 1 (tokens, menu, fonts) is built. Part 2, each look's own canvas drawing (Stress lab: load gauges, cracks over
  capacity, hazard tape round a failed zone, strip-chart timeline, test report; Transit map: platforms with signs on
  posts, tracks with 45° turns, trains, line status board), is planned and needs approval of the design board first.
  Reason: v1 stays available as an archive and a choice while the project's own looks are tried in real use.

### Scheduled simulator follow-up (2026-11-22)

- **47 - Correctness in `sim-3`:** Queue dispatch is weighted by consumer capacity. Only accepted deliveries leave the
  queue. Rejected deliveries retain their original queue space before new work is admitted. The model records enqueue
  and delivery counts and separately counts failures of required dependencies after a worker accepted delivery. A
  delivery to a second queue is a handoff. Automatic retries after consumer acceptance and dead-letter policies are
  still open. Queue, pub/sub and stream currently all use this shared queue model.
- **Aggregate and Step:** Model replay shares event ordering and autoscaling state. Cache-aside uses the same estimated
  hit probability for downstream traffic, aggregate success and sampled traces. The estimate uses previous acceptance
  to reflect shared contention and caps it by current capacity and the caller's lookup demand. Connection share is the
  chance of making the lookup. Separate calls into a shared dependency sample separately. The first unweighted balancer
  still rotates targets, and subsequent balancer choices are independently sampled. Requests with excessive fan-out can
  run as aggregates but return an explanation in Step.
- **Scenario and verdict:** v1 scenario files still open if their events have supported targets, parameters and times.
  A fractional event takes effect on the next tick. An event whose first tick is outside the run is rejected. Positive
  request error limits are strict and a zero limit requires zero modeled errors. Error limits use unrounded counts.
  Queue growth or a nonempty queue with no deliveries during the final observation window causes a failed verdict,
  along with consumer-path failures. The window spans up to 30 seconds starting at or after the first active tick.
  No traffic or only one queue observation can produce an inconclusive result. The single-point-of-failure sweep
  uses the first active load against the starting diagram without scenario faults or autoscaling. p95 remains an estimate.

### Standalone simulator and looks (2026-11-22)

- **48 - Named flows and experiments:** An optional v1 scenario `flow` has a name, included connection IDs, and optional
  call shares, background async connections, explicit cache bindings, inline caches and routing policies. The scenario
  describes one named flow per run. Users can save each flow to a scenario file with its source rates and faults. Steady
  load supports individual rates in the editor. Imported scenarios support individual stepped series. The shared spike
  preset applies to every selected source. Step traces the executed flow. The canvas dims excluded connections.
- **Preflight and routing:** Validate flow references and reachability and block cyclic request/message graphs. Show
  assumptions before Run, including private placement, inferred cache-aside, required direct async calls and ignored
  data connections. Legacy whole-diagram runs retain inferred cache-aside and role defaults. Named flows require an
  explicit cache binding or inline behavior for database misses. A route can split by normalized weight (blank is 1,
  zero disables the target) or try the primary and then standbys in order. Explicit routes check modeled link, node,
  zone and required dependency failures. They do not promote actual databases or use runtime probes. Optional background
  failures are counted separately from the main request verdict. Weight on a primary/standby route has no effect.
- **Messaging:** Queue edges compete for a shared backlog. Each pub/sub outgoing edge has a separate subscription and
  per-subscription capacity. A new publish is rejected when it would overflow any included subscription. Each stream
  outgoing edge is an independent reader of a bounded retained log. Old unread work expires when a reader falls behind
  retention. `queueSize` is the stream retention count. Accepted jobs can retry on a later tick up to the configured
  `retries` limit (0 to 10). Reports distinguish pending copies, completed deliveries or downstream handoffs, retries,
  terminal failures, and expired work. A handoff to another queue does not establish end-to-end completion. This is a
  fluid-rate model with no individual message IDs, partitions, offset rewind, or dead-letter destination.
- **Comparison:** Pin one baseline for the current editor session and compare it with the active run. Export a portable
  JSON report with the diagram, scenario, engine version, preflight assumptions, summary and timeline for each run.
  Sign-out and account deletion clear the in-memory scenarios and comparison snapshots.
- **Looks:** Drafting, Stress Lab and Transit Map switch independently of light/dark mode. Stress Lab adds utilization
  gauges, overload marks, failure-zone outlines and a trace of served share on the timeline. Transit Map adds station
  signs, bevelled tracks, train markers and line status. Both apply to the 3D and flat views. The editor uses the same
  saved diagram and result across looks. The design board can preview all three token sets.

### Scaling and simulator correctness (2026-11-22)

- **49 - Horizontal and vertical scaling:** The existing autoscale fields use replica counts by default. With
  `autoscale.mode: "vertical"`, minimum and maximum are integer multipliers of capacity per instance. Instance count
  remains fixed. Both policies request more capacity after 30 consecutive ticks above the threshold. Capacity joins
  after warm-up. A zero-second warm-up still takes effect on the next tick. Scale-down waits for 60 ticks below half
  the threshold. Pending launches or upgrades are trimmed after 60 ticks if modeled demand needs less capacity than
  ready and pending capacity combined. Vertical upgrades keep the existing capacity available during warm-up.
- **Ready capacity:** Routes skip targets with zero usable capacity. A route with no ready destination can signal
  demand to eligible cold pools with autoscaling, while requests fail until capacity is ready. A fully cached CDN or
  inline cache remains eligible when its origin fails. Misses fail if there is no origin. Cache-aside lookups account
  for all callers in the same tick before forwarding misses. If the graph creates a circular cache ordering
  dependency, preflight explains which paths need to change.
- **Ordered calls:** An optional `flow.after` map associates a connection ID with a required terminal database call
  from the same block. A following call receives only work whose prerequisite was accepted. Aggregate calculations
  and Step share the condition. Routing, cache bindings, and chains of ordered prerequisites require separate
  modeling. Independent branches continue as usual.
- **Outages:** Results always report the longest continuous interval with offered traffic and zero successes.
  Optional `expect.maxOutage` is a maximum in seconds. A duration above that value fails the verdict even when
  average errors meet the rate target.
- **Playback:** Horizontal scaling animates small ready and warming replicas in free space near the original block,
  within its existing zone when assigned. Up to six replica markers are drawn. The count on the original block gives
  the total when space or the marker limit is reached. Vertical scaling animates the size of the original block,
  with its exact capacity multiplier shown as text. All visuals are driven by the paused tick. Timeline entries
  annotate requests, readiness, scale-down and cancellations. Diagram IDs, routes, and saved layout stay stable.

- **50 - Resource calibration and pricing:** Provisioned compute and database blocks can estimate per-instance
  throughput from vCPU, RAM and workload demand. The capacity is the lower of the CPU budget divided by CPU time
  per request and the number of requests that fit in available memory divided by time in flight. AWS burstable presets
  cap sustained CPU at their published baseline. Use workload measurements to replace the starter assumptions.
  The preset sets hardware and a dated Linux On-Demand USD reference rate for N. Virginia. Custom hardware and
  editable USD/hour rates are independent of the icon or technology. The diagram stores the resolved inputs.
  Instance-hour estimates cover configured prices across the diagram, including idle, unavailable and warming
  horizontal units. Vertical multipliers scale both capacity and the active hourly rate proportionally from the base
  configuration. Results report run cost, peak hourly rate, and 730-hour projections of the modeled average, with
  unpriced blocks listed. Provider billing minimums, burst credits, storage, traffic, usage charges and discounts
  require other inputs or models.
- **51 - Mixed VPS presets:** DigitalOcean bundled Droplets and Akamai Linode use the same per-block calibration
  as EC2 and custom hosts. Pricing and hardware snapshots are independent of the software technology. Shared CPU
  is an estimate based on the entered CPU budget. An optional monthly cap applies per modeled unit in the 730-hour
  projection. The estimate reuses lower-numbered capacity slots as the fleet scales. Simulated run cost and instant
  hourly rates use raw unit-hours.
- **52 - Storage and outbound transfer estimates:** Each non-client block can add fixed storage (GiB and USD per
  GiB-month) and outgoing transfer (KiB per accepted operation and USD per GiB). Storage accrues while allocated,
  including idle and failed periods. Transfer follows simulated accepted operations, using a user-supplied average
  for billable output. Configure charges where they are incurred to avoid counting the same bytes twice. Resource
  totals, selected-second estimates and 730-hour projections include the configured charges. Incomplete pairs are
  reported separately. Compute caps apply only to compute. Tiered rates, allowances and minimum charges require
  separate estimates.
- **53 - Concurrent flows and request policies:** A scenario can contain several named workloads with individual
  traffic schedules. Requests keep their own routing, caching, ordering and background settings while all flows
  contend for the same node capacity, autoscaling, queue storage and failure state. Shared messaging blocks use a
  common downstream consumer path. Non-client blocks accept an optional overall rate limit and can wait for
  independent calls serially or in parallel. Connections can enforce response timeouts. A scenario can retry failed
  requests with bounded exponential backoff. Retries re-enter their original flow at later seconds and consume capacity.
  Block admission is proportional to simultaneous offered load. The union of the active call paths and dependency
  ordering must admit a common topological order. A timeout affects the caller's outcome and wait time while the
  downstream attempt still consumes capacity. Serial calls sum their waits and parallel siblings use the longest
  modeled wait. Prerequisites, cache lookup and miss handling retain their order. New mixed-flow latency estimates
  weight each modeled path and second by served traffic. These are estimates over modeled delays. Retry results
  report original, recovered, exhausted and pending requests separately from the attempt-based throughput and targets.
- **54 - Transfer tiers and CPU credits:** Outbound transfer supports a monthly included allocation, up to six
  consecutive tiers and a base rate for the remainder. The projected bill uses modeled monthly volume, and the run
  uses its duration's share of that projection when tiers or allowances are set. Hourly playback uses the raw base
  rate. Burstable EC2 resource profiles optionally use a Standard or Unlimited pooled CPU-credit ledger. CPU credits
  are vCPU-minutes. The starting balance is per ready capacity unit, and the earned limit is 24 hours at baseline.
  Standard throttles on depletion. Unlimited tracks surplus debt, simulates charges over the earnings cap and on
  scale-in, and projects monthly net surplus while the same workload repeats. Credit accounting is per pool and
  uses the selected CPU calibration. Actual AWS billing depends on the individual instance's balance, lifetime and
  prior workload. Billing minimums, taxes and invoice-period boundaries remain outside the model.
- **55 - Broker wake-up and background traces:** An active backlog can wake a horizontal consumer pool from zero.
  A shared queue uses ready workers first. Pub/sub and stream readers can wake separately for their own pending
  copies. Work remains queued until a worker can accept it. Delivery planning uses the same available CPU budget
  and rate limit as worker admission. Step samples optional background outcomes using the flow's modeled acceptance
  and dependency result, independently of foreground success.

### Decided by the instructor (2026-12-21): app accounts

- **59 - App accounts with passwords, linked to GitHub and Google** (amends decision 41's "no passwords"). The instructor
  wants students in a course to sign up with the app itself, with no GitHub or Google needed, and later link their
  GitHub and Google sign-ins to the same account, so any of them signs in. The instructor chose, from the recommended
  options: **sign in by username only** (no email sign-in); **no email kept** (linking needs only the provider's id;
  Google's scope stays `openid profile`); **a forgotten password is reset by the instructor** (a one-time code from
  `reset-password.js`, one hour, hash only) **or by the person through a linked provider** (a new password with no current
  one in the ten minutes after a provider sign-in); **sign-up needs a code** when `ARCHBOARD_SIGNUP_CODE` is set, and then
  a first provider sign-in with no linked account is refused ("create an account first, then link it"). Built as section
  8.4: scrypt from Node's crypto, the same answer for an unknown username and a wrong password, limits per username and
  per address, the session cookie, Origin check and shared-computer rules unchanged, never unlinking the last way in,
  refusing a provider account already linked to someone else, deletion removing the password, the links and any reset
  code. Schema 2 moves every existing sign-in into `identities` (no one loses their account). Turning app accounts off
  later would lock out people who have only a password, so `docs/cloud-deploy.md` says to leave it on once used.
  Reason: a class can start on the first day without OAuth apps registered, and students keep one account whichever way
  they sign in; with no mail service, a reset by the instructor or a linked provider is the safe way back in.

### Still open (for the instructor)

- **Public name** before launch. The preliminary name check found active products using the same name. See
  [release notes](docs/cloud-deploy.md#name-check).

- **56 - Architecture reviews:** Present can replay a completed run using the recorded diagram, scenario and ticks.
  A named flow focuses its path while block state still reflects every concurrent workload. Zone views remain available.
  Export a portable, read-only HTML review with recorded playback and the comparison shown in the editor. Review files
  open offline and exclude diagram notes. Compose import runs locally and opens a new editable draft. Explicit startup
  dependencies become traffic connections only after the user assigns their meaning. Resource limits are inputs for
  calibration; workload costs and throughput remain model estimates.
- **57 - Standalone lab and source licence:** The editor can open a local lab or use the built-in zone-outage reference.
  The Docker checker verifies proposed diagrams with the authored budget, locked settings and fixed scenarios.
  The source code uses MIT. Third-party assets keep their existing terms.
- **58 - Landing monograph typography and traditional editor menu bar:** The landing page (`/`) uses bundled
  `Instrument Sans` (variable width/weight) for display headings, navigation and body copy while reserving
  `JetBrains Mono` for code, specs and telemetry; the isometric diagram renderer and all three Looks (`Drafting`,
  `Stress lab`, `Transit map`) remain intact. The editor top bar uses a two-tier desktop menu bar (`File`, `Edit`,
  `View`, `Arrange`, `Labs`, `Help`) plus a focused tool strip with icon-only universal actions (`Theme`, `Undo`,
  `Redo`, `Rotate view`, `Fit to screen`) and promotes `Notes` alongside `Canvas`, `Split` and `Code`.

- **60 - An SVG picture that carries its diagram** (the instructor asked, 2026-12-21, for diagrams students can embed in Markdown reports; this way of doing it was chosen on their behalf, reversible): people write reports in
  Markdown, and a Markdown page can show a picture but not run an embed. So Export SVG picture puts the diagram file
  inside the SVG (section 6), and File, Open reads it back: one file in a repository is both the picture a report shows
  and the diagram to edit next time (the pattern drawing tools use for editable SVGs). Every SVG export carries it, notes
  included, and the notice says so; PNG pictures carry nothing. The picture keeps the look and theme on screen, with its
  own background, so it reads on a light or a dark page. Hosts may read the file from the SVG to show a live view.

- **61 - Read-only diagram links.** Share diagram publishes a snapshot including notes at `/share/<random id>`.
  Anyone with the URL can explore it without signing in. Later edits stay private until the author creates another
  link. The author manages and revokes links through their account or, for guest links, the browser that created
  them. A public view is isolated from autosave, online editing and host messages. Schema 3 stores shares separately.
  Light or dark is the reader's: the computer's setting until they choose, on the shared page's own theme button or in the
  editor, and the choice is kept in that browser. A host's frame (`/embed/`) stays with the host's `setTheme`.

- **62 - Stress lab is the default look** (the instructor, 2026-12-22; amends 46). A browser with no saved choice opens
  every page in Stress lab: home, sign-in, editor, embeds and share links. Light or dark is unchanged (it follows the
  system). Drafting and Transit map stay in the Look menu. No `data-look` still means the Drafting tokens, so `tokens.css`
  stays the base; the page shells name the default on `<html>`, which also covers blocked storage. Every choice is now
  saved, Drafting included. Before this, choosing Drafting saved nothing, so those browsers move to Stress lab once.
  An exported picture embeds the fonts of the look on screen (before, only Drafting's), and the downloaded review file,
  which has no look menu, uses the default look. Pictures and review files made earlier do not change.
- **63 - Every AWS service, found by one search** (the instructor asked, 2026-12-22; Cognito and Aurora were missing). The
  pack held one AWS product per role, so a second service of the same role could not exist. A block can now name any AWS
  service or part (section 5). The format is unchanged: `technology.product` was already allowed for every pack, and a
  plain `aws` keeps its meaning, so older diagrams look the same. Each service is given an existing role by what it does,
  because the role decides the shape, the rules and the simulation; only services that queue, store or send traffic get a
  messaging, database or client role (tested). **One role was added, `network-gateway`** (internet gateway, transit gateway,
  VPN, private link): as a Service it would be the simulator's bottleneck at 1,000 requests per second, and as a NAT the
  text view would call an internet gateway a NAT. It passes 50,000 requests per second in 1 ms. An older editor or checker
  refuses a diagram with that role, so deploy them together. The list is the icon package plus what AWS's General Reference
  and product directory added on 2026-12-22, under the names AWS uses then (AWS Quick, AWS Ops Agent, AWS Transform MGN, AWS Continuum);
  former names are search words and retired services are left out. Four early services and two newer than the package
  (AWS Context, Kiro) have no official icon yet and show a line icon.
- **64 - Fit, Full screen and Present are three different things** (the instructor, 2026-12-22: the Fit icon looked like full
  screen, there was no full screen, and Simulate seemed to have no Present). **Fit** (`0`) shows the whole diagram; its icon is
  a frame with arrows inside, with the word Fit beside it. **Full screen** (`F`, the corner brackets) hides the browser's own
  bars and changes nothing else: every panel stays and the diagram can be edited. It fits the diagram again only while the
  fitted view is still on screen. It is in the zoom bar and the View menu, in Design, Simulate, shared pages and embeds, and is
  not offered where the browser or the host's frame does not allow it. **Present** (`P`) is in the same place in Design and
  Simulate. In Simulate it replays the run (decision 56) and runs the scenario first when there is no current run; it replaces
  the Present run button that was only in the results. Esc, which the browser takes in full screen, leaves Present too.
  The keys `R`, `0`, `F` and `P` now work in Design, Simulate and read-only views alike.
- **65 - Connections in midair and nameplates on zones** (the instructor, 2026-12-22, who chose this from a drawn proposal;
  amends 23, 29 and 36). Lines looked like block outlines and zone borders, arrowheads were hidden behind blocks and names,
  and in 3D it was hard to tell which zone a name belonged to. Now:
  - **A line has its own colour** (`--wire`, one per look: blue in Stress lab and Drafting, orange in Transit map, whose
    selection is blue), a thin edge in the paper's colour on both sides, and a solid arrowhead. Zone borders are thinner and
    tinted with their zone's colour.
  - **In 3D it runs in midair**, at half the height of a block, aimed at the block's centre, with its shadow on the floor. It
    stops beside the block's name on a front face, or at the block's outline when it arrives from behind. At a low block
    (users, devices) it slopes down to the top. A block that stands in front still covers the line.
  - **The arrow can always be seen.** When there is no room for a line, or the arrowhead is behind another block, a round
    arrow shows the direction. Connection labels, nameplates and traffic dots keep clear of arrowheads.
  - **Shared paths:** lines from one block leave as one and part where they turn; lines from different blocks run side by side.
  - **A zone's name is a plate on its own front edge** (in the flat view on its top or bottom edge, or just outside it), in the colour of its kind: VPC purple,
    region plum, failure zone and group grey, public subnet green, private subnet teal. It moves along its own edges to stay
    clear of blocks and lines, never to another zone's edge. On a short edge it leaves out the kind; a longer name is cut, and
    the full name is in its tooltip. It is still the zone's handle for the mouse and the keyboard.
  - The file does not change. Shared pages, embeds, exported pictures and Simulate use the same drawing; the downloaded
    review file keeps its own simple plan.

## 13. Simulation (v3, M4)

Let anyone test whether a design holds up: run problem scenarios against the diagram and see whether its blocks, with
their instances and capacity, cope. It is a **teaching model with indicative numbers**, never a cloud emulator: it never
deploys anything and never touches an account. It reads roles, zones and edges, never products, so every icon pack gives
the same result. Design page: Screen E.

### 13.1 What the user does

- **Simulate mode** (top bar switch: Design / Simulate). Left: the scenario panel. Right: results. Bottom of the canvas:
  run controls and a timeline. Run is the one primary button in this mode.
- **Scenarios**, picked from presets and combined on one timeline, each with a few fields:
  steady load (requests per second), traffic spike (from, to, at), block fails (which, at), zone goes down, region goes down,
  slow database (latency and capacity factors), cache misses (hit rate), queue backlog (producer burst or slower consumers),
  network link cut (which connection, at). Each can end with a recovery.
- **Run** plays the scenario (default 5 simulated minutes) at ×1, ×10 or ×60; pause, scrub and reset.
  **Step** sends one request through the system as it is at the paused moment, hop by hop, with a narration panel
  ("web-lb sends the request to app-1, because zone-b is down"), like the lessons on designed-to-scale.
- **On the canvas** (all from the same numbers as the results panel):
  - each block fills from the bottom with its utilisation: ok below 70%, warn from 70%, bad at 100% and over; warn and bad
    blocks get a status pill (word + icon + colour: "Busy 83%", "Over capacity 200%");
  - moving dots on the connections show traffic, more dots for more traffic (static dots when reduced motion is on);
    connection labels show the rate;
  - failed blocks and zones look switched off (grey, dashed outline); a failed zone's tab says "down";
  - connections into something switched off are drawn dashed in the error colour, with no dots.
- **Results panel**: throughput (served of offered requests per second), error rate, p95 latency, longest queue, users
  served (yes or no), what happened when, and a verdict: **Handles it** or **Breaks**, naming the bottleneck or single point
  of failure, with one hint. The panel says "Teaching model: indicative numbers".
- **Capacity settings** in the inspector (Simulate mode): optional per block; an empty field shows the role default in grey.
- **Scenario files** can be saved, shared and replayed.

### 13.2 Format additions

Node `sim` (optional; a known field of diagram format v1):

```json
{ "id": "n3", "role": "service", "label": "app-1", "zone": "z2", "x": 8, "y": 2.3,
  "sim": { "instances": 2, "capacity": 500, "latency": 25,
           "autoscale": { "min": 2, "max": 6, "threshold": 0.7, "warmup": 60 } } }
```

| Field | Meaning | Applies to |
|---|---|---|
| `instances` | number of copies (0 to 1,000) | all |
| `capacity` | requests per second one instance handles | all |
| `latency` | milliseconds per call at low load | all |
| `hitRate` | share answered without going further (0 to 1) | cache, CDN |
| `queueSize` | messages held before new ones are rejected | queue, pub/sub, stream |
| `autoscale` | `min`, `max` instances, `threshold` utilisation (0 to 1), `warmup` seconds | compute roles |

Edge `sim` (optional): `share` (fraction of the source's requests that take this connection, instead of every request calling
it) and `latency` (network milliseconds). Any missing value takes the role default (13.3).

Scenario file (its own format and version):

```json
{
  "format": "archboard-scenario", "version": 1,
  "title": "Spike, then zone-b goes down",
  "for": { "title": "Online shop", "hash": "sha256:…" },
  "duration": 300, "seed": 7,
  "load": [ { "from": "n1", "rps": [[0, 200], [60, 2000]] } ],
  "events": [
    { "at": 120, "type": "fail", "zone": "z3" },
    { "at": 150, "type": "slow", "role": "relational-db", "latency": 4, "capacity": 0.5 },
    { "at": 0,   "type": "hit-rate", "node": "n6", "value": 0.2 },
    { "at": 180, "type": "backlog", "node": "n8", "consumers": 0.3 },
    { "at": 200, "type": "cut", "edge": "e5" },
    { "at": 240, "type": "recover", "zone": "z3" }
  ],
  "expect": { "errorRate": 0.01, "p95": 500 }
}
```

- Event types: `fail`, `recover`, `slow`, `hit-rate`, `backlog`, `cut`; load changes live in `load`. A region going down is
  `fail` on a zone of kind `region`.
- A target is one `node`, `zone` or `edge` id, or a `role` (every block with that role). An unknown id makes the scenario
  invalid with a message that names it.
- A scenario either names the diagram it was written for (`for`) or embeds it (`diagram`) to be shared as one file.
- Limits: duration up to 3,600 s, 50 events, 20 load series.

### 13.3 Behaviour table (role defaults, indicative)

| Category, roles | Default per block | Behaviour |
|---|---|---|
| Client: users, mobile app, device, external system | none | Traffic sources: send the scenario's load along their request connections. A request counts as served when its whole chain of calls succeeds. |
| Network: load balancer | 1 × 20,000 req/s, 1 ms | Splits requests evenly across its healthy targets; stops sending to failed ones. |
| Network: DNS, CDN, API gateway, web firewall, NAT, network gateway | 1 × 10,000 to 50,000 req/s, 1 to 5 ms | Pass requests through. CDN answers `hitRate` (default 0.6) itself. |
| Compute: service, virtual machine, containers, Kubernetes, web front end, batch job | 2 × 500 req/s (VM: 1 × 300), 25 ms | Every request calls each request dependency once (fan-out), unless an edge has a `share`. Autoscaling if set. |
| Compute: function | scales 0 to 1,000 × 10 req/s, 30 ms, +300 ms on cold start | Autoscaling on by default. |
| Database: relational | 1 × 1,000 req/s, 5 ms | One instance unless set: the usual bottleneck and single point of failure. |
| Database: NoSQL, search index, data warehouse | 1 × 5,000 / 500 / 50 req/s, 3 / 20 / 500 ms | As above. |
| Database: cache | 1 × 20,000 req/s, 1 ms, hit rate 0.8 | Cache-aside: when a block calls a cache and a database, the database gets only the misses. |
| Storage: object; block, file | object 1 × 5,000 req/s, 20 ms; block and file 1 × 2,000 req/s, 2 ms | As above. |
| Messaging: queue, pub/sub, event stream | 10,000 req/s in, queue size 100,000, 5 ms | Async connections fill the queue; the consuming blocks drain it at their capacity; the backlog is the queue length; a full queue rejects. |
| Observability, security | 1 × 1,000 req/s, 5 ms | On the request path only where drawn there. |

### 13.4 Engine (`packages/engine/src/sim.ts`, `simulate(diagram, scenario)`)

Decisions 47–49 define the current `sim-5` behavior. They supersede the corresponding M4 details in decisions
39 and 43 and in the original design reference. Scenario files stay at v1.

- **Rate-based with a fixed 1 s step** over the scenario. Each tick: apply the events; push request rates from the sources
  along request connections, in id order; cap each block at instances × capacity, and the excess fails; fill and drain
  queues; run autoscaling (above the threshold for 30 s, then the warm-up); compute latency per call as
  latency ÷ (1 − min(utilisation, 0.95)) plus the connection latency. p95 is approximated as twice the mean latency of the
  slowest served chain, and the UI calls it indicative.
- **Routing:** clients are the sources. A load balancer splits across healthy targets; every other block fans out to each
  request dependency (or by `share`); cache-aside sends only misses to the database; async connections feed queues; data
  connections carry no user traffic. A failed block has capacity 0. A failed zone switches off every block inside it,
  nested zones included; blocks drawn outside it survive. A cycle of request connections is an error. A block no client
  reaches stays idle.
- **Verdict:** "Handles it" when active traffic meets the request error limit (default below 1%) and estimated p95 is
  below `expect.p95` (default 1,000 ms), with no growing or stalled queues or modeled background failures. See decision
  47 for "Inconclusive". The bottleneck is the busiest active block at 100% or more. Failure candidates are evaluated
  individually against the request error limit at the first active load.
- **Step-through** traces one request through the state at the paused tick: the load balancer picks the next healthy target
  in turn, a cache hit or miss comes from the seeded random generator, and the narration is built from roles (shown with the
  active pack's names).
- **Deterministic:** blocks and connections processed in id order, a seeded random generator only (no `Math.random`, no
  clock), values rounded each tick, and every result carries the `engine` version. The same TypeScript package runs in a
  Web Worker in the browser and in Node in the checker service; the server's result is the one that counts.
- Speed: a 50-block diagram and a 300 s scenario in under 1 s on a classroom laptop, off the main thread.

## 14. Labs (v4, M5, host add-on)

Students play in the simulator and learn from scenarios. Like learning mode, labs are an add-on a host turns on; the core
editor stays course-neutral. A lab is a brief, a starting diagram, scenarios to survive and checks.

```json
{
  "format": "archboard-lab", "version": 1, "id": "survive-a-zone",
  "title": "Survive a zone outage",
  "brief": "The shop must keep serving customers when one failure zone goes down…",
  "start": { "format": "archboard", "version": 1, "…": "the starting diagram" },
  "budget": { "instances": 12 },
  "locked": ["capacity", "latency", "hitRate"],
  "scenarios": [ { "id": "peak", "…": "scenario" }, { "id": "zone-down", "…": "scenario" } ],
  "checks": [
    { "id": "c1", "points": 3, "text": "Still serves users after one zone fails", "scenario": "zone-down", "expect": { "served": true } },
    { "id": "c2", "points": 2, "text": "p95 under 200 ms at 1,000 requests per second", "scenario": "peak", "expect": { "p95": 200 } },
    { "id": "c3", "points": 1, "text": "The database is not in a public subnet",
      "rule": { "placement": { "role": "relational-db", "notIn": { "kind": "subnet", "access": "public" } } } }
  ]
}
```

- **Behaviour checks** name a scenario and what must hold (`served`, `p95`, `errorRate`, `maxQueue`); structure checks reuse
  the rule engine (section 7).
- **No passing by typing big numbers:** per-instance capacity, latency and hit rate come from the role defaults and are
  locked in labs; students change the structure, instances and autoscaling, within a budget (total instances for M5).
- **Student view:** the brief, the scenarios with Run and Step, the checks with live (indicative) results. Hand in belongs
  to the host.
- **Scoring:** the host calls `POST /v1/check {diagram, lab}`. The checker service validates the diagram against the lab
  (budget, locks), re-runs every scenario with the same engine and seeds, and returns per-check results and a score. The
  host never trusts a result from the browser.

Standalone labs use the editor's **Run** and **Step** controls with the author's fixed scenarios. The local **Check all**
preview runs the same scoring code in a worker. A host can load a definition in embed mode `lab`. The supplied definition for
server scoring must come from the caller's trusted copy. The learner submits the diagram. The instance budget reserves
horizontal autoscaling maxima, counts provisioned instances once for vertical scaling, and includes peak serverless
instances across the fixed runs. Clients do not use the budget. A lab that locks capacity only permits horizontal scaling.
Existing simulation policy and resource overrides are
outside the lab's permitted settings. A `served` check uses the scenario's served-traffic target, p95 is strictly below
the limit, and error rate and queue depth may equal their limits. Behaviour checks require positive offered traffic.
