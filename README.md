# System design editor

Design the architecture of any system as 3D blocks on a grid, or type it as text. Mix AWS services, open-source products, generic blocks and custom technology names in the same diagram.
Choose a technology for each block; roles keep the simulation and checker vendor-neutral. A simulator runs
traffic spikes, failures and slow parts against the design and says plainly whether it holds up (a teaching model with
indicative numbers, not a cloud emulator). Free for anyone;
built first for the Cloud Computing course at the Institute of Technology of Cambodia, which embeds it with an optional
learning mode.

**Status: the editor, learning/checker foundation, simulator (Run and narrated Step), and accounts/online-saving code are built.**
Home, sign-in and standalone simulation labs are implemented. Production activation and Labsite integration are pending.
See [PROGRESS.md](PROGRESS.md) for the checklist, source pointers and dated verification; agents start at [AGENTS.md](AGENTS.md).

- [`SPEC.md`](SPEC.md): what it does, the file format, icon packs, the embed and checker APIs, screen sizes, milestones.
- [`design/design-system.html`](design/design-system.html): design system and key screens (open it in a browser).
- [`design/tokens.css`](design/tokens.css): colours, type, sizes and motion.
- [`tools/fetch_icons.py`](tools/fetch_icons.py) and [`design/icons/SOURCES.md`](design/icons/SOURCES.md): product icons,
  their sources and terms. The AWS icons are fetched by the script, not stored in this repository.

Working name: Archboard. Logos and product names are trademarks of their owners.

Archboard's source code is available under the [MIT licence](LICENSE). [Third-party icon terms](design/icons/SOURCES.md).

Local preview: [start/restart instructions and routes](docs/local-preview.md).
