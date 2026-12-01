<div align="center">
  <h1>nixie</h1>

  <p>
    A personal assistant platform that its owner runs and controls: every rule readable and
    editable, every decision recorded, and personal data kept on the owner's own hosts.
  </p>

  <p>
    <a href="./docs/README.md">Documentation</a> •
    <a href="./docs/README.md#decisions">Decisions</a> •
    <a href="./AGENTS.md">Agent Guidelines</a>
  </p>
</div>

## Status

nixie is in Phase 2, Research, and has no product code. The work runs in 4 phases: brainstorm,
research, design, and decide. Decisions are recorded as research settles each question.

## Checks

```sh
bun install
RIG_ALLOW_WIDE_RUN=1 bun run check  # every check CI runs, the whole test suite among them
```

## Layout

- [docs/](docs/README.md) holds the overview, the principles, the scope, the decision records, and
  the designs for what is not built yet. Start with the [overview](docs/overview.md).
- [research/](research/README.md) holds the spikes: throwaway experiments that answer research
  questions.
