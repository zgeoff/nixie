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

CI runs each package script listed in [`.github/ci.yml`](./.github/ci.yml), and checks for name
leaks, secrets and breaking changes.

## Layout

- Find core packages and features in `modules/`, pure libraries in `libs/`, and adapters in
  `adapters/`.
- Find the `nixie` distribution, which wires the packages together, and the web client in `apps/`.
- Find what runs inside a sandbox in `guests/`.
- Compare model transcripts with `bun run comparison` in the repo root.
- Find the recipe that builds a preview of one pull request in `preview/`.
- Find repo tooling in `scripts/`, verification tools in `verify/` and documentation in `docs/`.

## Documentation

Find the setup guides, the examples to copy, the architecture, the designs for what isn't built yet
and the decisions in the [documentation index](./docs/README.md).
