<div align="center">
  <h1>nixie</h1>

  <p>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="./docs/README.md">Documentation</a>
  </p>
</div>

**nixie** is a self-hosted personal assistant that can run tasks in the background.

## Quick start

For development, install the Bun version in `.bun-version` and run `bun install --frozen-lockfile`.

## Checks

CI runs `bun run` with `deadcode`, `format:check`, `lint:full`, `typecheck`, `boundaries`, `test`
and `test:heavy`. CI also checks for name leaks, secrets and breaking changes.

## Layout

- Find core packages, adapters, features and pure libraries in `packages/`.
- Find the programs that wire packages together in `distributions/`.
- Find the offline import from v1 in `migration/`, and tests on a real SQLite store in `testbeds/`.
- Find repo tooling in `scripts/` and documentation in `docs/`.

## Documentation

Find the architecture and the decisions in the [documentation index](./docs/README.md).
