<div align="center">
  <h1>nixie</h1>

  <p>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="./docs/README.md">Documentation</a> •
    <a href="./docs/guides/compose.md">Install</a>
  </p>
</div>

**nixie** is a self-hosted personal assistant that can run tasks in the background.

## Packages

- Use [@heynixie/pulumi-k8s](./deploy/pulumi-k8s/README.md) to deploy nixie on Kubernetes.
- Use [@heynixie/contract](./libs/contract/README.md) for nixie API types.

## Quick start

To install nixie, follow the [Docker Compose guide](./docs/guides/compose.md) or adapt the
[Kubernetes reference manifests](./docs/guides/kubernetes.md).

For development, install the Bun version in `.bun-version` and run `bun install --frozen-lockfile`.

## Checks

CI runs `bun run` with `deadcode`, `format:check`, `lint:full`, `typecheck`, `boundaries`, `test`,
`ci:definitions:check-task-yaml-format` and `verify:lint`. CI also checks for name leaks, runs
integration tests and builds release artifacts.

## Layout

- Find deployable programs in `apps/` and sandbox programs in `guests/`.
- Find domain code in `modules/`, integrations in `adapters/` and shared code in `libs/`.
- Find deployment recipes in `deploy/` and preview recipes in `preview/`.
- Find build tools in `scripts/`, test-only packages in `testing/` and verification tools in
  `verify/`.
- Find documentation in `docs/` and spikes in `research/`.

## Documentation

Find the guides, runbooks, architecture, designs and decisions in the
[documentation index](./docs/README.md).
