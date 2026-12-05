# Agent handoff

- **Start with [PROGRESS.md](PROGRESS.md)** for current status, remaining tasks, source pointers and dated verification.
- Check `git status --short` and preserve unrelated work. Validate progress against the relevant source, not old check results.
- Follow the project rules in [CLAUDE.md](CLAUDE.md). Read only the relevant sections of [SPEC.md](SPEC.md) for the task;
  read `design/tokens.css` before UI work. The spec owns scope and decisions; `PROGRESS.md` owns the progress ledger.
- Update `PROGRESS.md` after meaningful work in the same change: checkbox/status, verification command/result and any
  remaining integration or deployment gate. Never label historical checks as newly passed.
- Host integration belongs in `../labsite`, under that repository's own instructions. Keep this editor course-neutral.
