# Code layout

nixie is one Bun workspace. Every package is private and takes the name `@heynixie/<folder>`. Every
package but a testbed is consumed as source through an `exports` map whose `.` points at
`src/index.ts`. Nothing imports a testbed, so it has no `exports`.

## Folders

| Folder           | Holds                                                                            |
| ---------------- | -------------------------------------------------------------------------------- |
| `packages/`      | core packages, adapters, features and pure libraries, one package each           |
| `distributions/` | programs that wire plain packages together; `nixie` is the standard distribution |
| `migration/`     | the offline import from v1; deleting this folder leaves a working build          |
| `testbeds/`      | tests that run one package on a real SQLite store; nothing depends on a testbed  |
| `scripts/`       | repo tooling, such as the boundary checks, outside the workspace                 |

## Packages

Find what each tag may depend on under [Tags](#tags).

| Package                  | Tag          | Holds                                                                       | Subpaths beside `.`        |
| ------------------------ | ------------ | --------------------------------------------------------------------------- | -------------------------- |
| `packages/storage`       | core         | the SQL port that every store implements, and the schema migration runner   | `./test-utils`             |
| `packages/store-sqlite`  | adapter      | the SQLite store, the only runtime code that opens `bun:sqlite`             | `./test-utils`             |
| `packages/events`        | core         | the encrypted event log, its keys and erasure, and the projections it feeds | `./import`, `./test-utils` |
| `packages/core`          | core         | typed operations, policy, holds, workers and the lifecycle of a start       | `./import`, `./test-utils` |
| `packages/conversation`  | feature      | the local conversation and its delivered messages                           |                            |
| `packages/scheduling`    | feature      | timers that call a feature back when they come due                          |                            |
| `packages/reminders`     | feature      | reminders, which use a timer and deliver to a conversation                  |                            |
| `packages/notebook`      | feature      | the assistant's notebook: notes, versions, links, privacy and forgetting    |                            |
| `distributions/nixie`    | distribution | the standard distribution, which wires every feature, and the `nixie` bin   |                            |
| `migration/v1-import`    | migration    | the offline reader of a stopped v1 store, and the import into a new store   | `./extension`              |
| `migration/v1-reminders` | migration    | the import extension for v1 reminders                                       |                            |
| `migration/v1-notebook`  | migration    | the import extension for the v1 notebook                                    |                            |
| `migration/v1-cli`       | migration    | the `nixie-v1-import` bin                                                   |                            |
| `testbeds/<package>`     | testbed      | the real-SQLite tests of core, events and each feature                      |                            |

## Tags

Each package names one tag in its `turbo.json`. `turbo boundaries` checks every dependency, dev
dependency and indirect dependency against the rules in the root `turbo.json`.

| Tag            | Folder                | May depend on                                        |
| -------------- | --------------------- | ---------------------------------------------------- |
| `lib`          | `packages/`, reserved | lib                                                  |
| `core`         | `packages/`, reserved | core, lib                                            |
| `adapter`      | `packages/`, reserved | core, lib                                            |
| `feature`      | `packages/`           | core, lib                                            |
| `distribution` | `distributions/`      | core, lib, adapter, feature                          |
| `migration`    | `migration/`          | core, lib, adapter, feature, distribution, migration |
| `testbed`      | `testbeds/`           | core, lib, adapter, feature                          |

Tag every package under `packages/` as a feature, except the packages that
[`reserved-tags.ts`](../../scripts/boundaries/reserved-tags.ts) names: storage, events and core take
`core`, and store-sqlite takes `adapter`. A new feature needs only its own `turbo.json`. A new lib,
core package or adapter needs an entry in that file too, and the user's agreement, so a package
can't tag itself out of the feature rules.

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
