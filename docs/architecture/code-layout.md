# Code layout

nixie is one Bun workspace. Every package is private, takes the name `@heynixie/<folder>`, and is
consumed as source through an `exports` map whose `.` points at `src/index.ts`.

## Folders

| Folder           | Holds                                                                            |
| ---------------- | -------------------------------------------------------------------------------- |
| `packages/`      | core packages, adapters, features and pure libraries, one package each           |
| `distributions/` | programs that wire plain packages together; `nixie` is the standard distribution |
| `migration/`     | the offline import from v1; deleting this folder leaves a working build          |
| `testbeds/`      | tests that run one package on a real SQLite store; nothing depends on a testbed  |
| `scripts/`       | repo tooling, such as the boundary checks, outside the workspace                 |

## Tags

Each package names one tag in its `turbo.json`. `turbo boundaries` checks every dependency, dev
dependency and indirect dependency against the rules in the root `turbo.json`.

| Tag            | Folder           | May depend on                                        |
| -------------- | ---------------- | ---------------------------------------------------- |
| `lib`          | `packages/`      | lib                                                  |
| `core`         | `packages/`      | core, lib                                            |
| `adapter`      | `packages/`      | core, lib                                            |
| `feature`      | `packages/`      | core, lib                                            |
| `distribution` | `distributions/` | core, lib, adapter, feature                          |
| `migration`    | `migration/`     | core, lib, adapter, feature, distribution, migration |
| `testbed`      | `testbeds/`      | core, lib, adapter, feature                          |

No tag allows `migration` outside `migration/`, so the runtime never reaches the import. No tag
allows `testbed`, so nothing depends on a test package. A feature never depends on another feature
or an adapter, so a distribution can leave any feature out: a feature declares each port it needs,
and the distribution wires an implementation in.

## Checks

| Check                      | Refuses                                                                                                                                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run boundaries`       | a dependency that a tag rule bans, an import of a package the importer doesn't list, a relative import that leaves its package, a package with no tag or a tag its folder doesn't allow, a package named unlike its folder, and a wildcard export |
| `bun run typecheck`        | an import of a path that a package's `exports` map doesn't list                                                                                                                                                                                   |
| `bun run lint`             | `bun:sqlite` outside the SQLite store and the v1 reader; `node:crypto` and `crypto.subtle` outside the event log and the v1 cipher files; `@heynixie/store-sqlite` outside distributions, migration and testbeds                                  |
| `bun run check:name-leaks` | the folder name of a feature package in the `src/` of a core package                                                                                                                                                                              |

`bun run boundaries` also fails when `bun.lock` still names a workspace whose folder is gone, which
`bun install --frozen-lockfile` lets through.

## Removing a feature or the migration

1. Delete the folder, such as `migration/` or `packages/<feature>/` with `testbeds/<feature>/`.
2. Remove the feature from each distribution that wires it.
3. Run `bun install`, which drops the deleted workspaces from `bun.lock`, and commit `bun.lock`.
4. Run `bun run boundaries`: it fails while `bun.lock` names a deleted workspace.

[`turbo.heavy.test.ts`](../../turbo.heavy.test.ts) proves that each check refuses a real violation,
in a scratch copy of the workspace.
