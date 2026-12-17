# Code layout

nixie is one Bun workspace. Every package is private and takes the name `@heynixie/<folder>`. Every
package but a testbed is consumed as source through an `exports` map whose `.` points at
`src/index.ts`. Nothing imports a testbed, so it has no `exports`. To change the package and tag
tables below, edit a package's `package.json` and `turbo.json` or the root `turbo.json`, then run
`bun run package-map`, which writes the tables.

## Folders

| Folder       | Holds                                                                                 |
| ------------ | ------------------------------------------------------------------------------------- |
| `modules/`   | core packages and features, one domain area each, with no I/O                         |
| `libs/`      | code that belongs to no domain, such as the API contract                              |
| `adapters/`  | one outside system each, such as SQLite, a model API or the API server                |
| `apps/`      | what a person runs: the `nixie` distribution, which wires every feature, and the web  |
| `migration/` | the offline import from v1; removing it as the steps below say leaves a working build |
| `testbeds/`  | tests that run one package on a real SQLite store; nothing depends on a testbed       |
| `scripts/`   | repo tooling, such as the boundary checks, outside the workspace                      |

## Packages

Find what each tag may depend on under [Tags](#tags).

<!-- generated:packages -->

| Package                     | Tag          | Holds                                                                       | Subpaths beside `.`            |
| --------------------------- | ------------ | --------------------------------------------------------------------------- | ------------------------------ |
| `modules/core`              | core         | typed operations, policy, holds, workers and the lifecycle of a start       | `./import`, `./test-utils`     |
| `modules/events`            | core         | the encrypted event log, its keys and erasure, and the projections it feeds | `./import`, `./test-utils`     |
| `modules/storage`           | core         | the SQL port that every store implements, and the schema migration runner   | `./test-utils`                 |
| `modules/code`              | feature      | the code the model runs in a sandbox                                        |                                |
| `modules/conversation`      | feature      | the local conversation and its delivered messages                           |                                |
| `modules/devices`           | feature      | enrolled devices and their sessions                                         |                                |
| `modules/instructions`      | feature      | the user's definitions, and the prompts built from them                     |                                |
| `modules/memory`            | feature      | what the assistant remembers, and the context it reads from it              |                                |
| `modules/model-loop`        | feature      | the loop that runs the model on a conversation, with its holds and threads  | `./test-utils`                 |
| `modules/notebook`          | feature      | the assistant's notebook: notes, versions, links, privacy and forgetting    |                                |
| `modules/reminders`         | feature      | reminders, which use a timer and deliver to a conversation                  |                                |
| `modules/scheduling`        | feature      | timers that call a feature back when they come due                          |                                |
| `modules/skills`            | feature      | the skills the model can read                                               |                                |
| `modules/tasks`             | feature      | tasks and their scheduled jobs                                              |                                |
| `modules/time`              | feature      | the time tool                                                               |                                |
| `libs/contract`             | lib          | the oRPC contract of nixie's API, and the link every client calls it with   |                                |
| `libs/sandbox`              | lib          | the sandbox port, and running a command in a sandbox                        | `./test-utils`                 |
| `libs/wire`                 | lib          | the frames that carry a guest's requests                                    |                                |
| `adapters/api`              | adapter      | the server side of the contract, over the operations core runs              |                                |
| `adapters/encoder-onnx`     | adapter      | the text encoder on the ONNX runtime                                        |                                |
| `adapters/model-provider`   | adapter      | the model APIs, called from a guest through the host's broker               | `./test-utils`, `./guest-main` |
| `adapters/sandbox-imp`      | adapter      | sandboxes on impd                                                           | `./test-utils`                 |
| `adapters/store-sqlite`     | adapter      | the SQLite store, the only runtime code that opens `bun:sqlite`             | `./test-utils`                 |
| `apps/web`                  | client       | the web client, which speaks to nixie only through the contract             |                                |
| `apps/nixie`                | distribution | the standard distribution, which wires every feature, and the `nixie` bin   |                                |
| `migration/v1-cli`          | migration    | the `nixie-v1-import` bin                                                   |                                |
| `migration/v1-conversation` | migration    | the import extension for v1's conversation                                  |                                |
| `migration/v1-definitions`  | migration    | the import extension for v1's definitions                                   |                                |
| `migration/v1-import`       | migration    | the offline reader of a stopped v1 store, and the import into a new store   | `./extension`, `./test-utils`  |
| `migration/v1-loop`         | migration    | the import extension for v1's model loop                                    |                                |
| `migration/v1-memory`       | migration    | the import extension for v1's memory                                        |                                |
| `migration/v1-notebook`     | migration    | the import extension for v1's notebook                                      |                                |
| `migration/v1-reminders`    | migration    | the import extension for v1's reminders                                     |                                |
| `migration/v1-tasks`        | migration    | the import extension for v1's tasks                                         |                                |
| `testbeds/api`              | testbed      | the real-SQLite tests of `adapters/api`                                     |                                |
| `testbeds/code`             | testbed      | the real-SQLite tests of `modules/code`                                     |                                |
| `testbeds/conversation`     | testbed      | the real-SQLite tests of `modules/conversation`                             |                                |
| `testbeds/core`             | testbed      | the real-SQLite tests of `modules/core`                                     |                                |
| `testbeds/devices`          | testbed      | the real-SQLite tests of `modules/devices`                                  |                                |
| `testbeds/events`           | testbed      | the real-SQLite tests of `modules/events`                                   |                                |
| `testbeds/instructions`     | testbed      | the real-SQLite tests of `modules/instructions`                             |                                |
| `testbeds/memory`           | testbed      | the real-SQLite tests of `modules/memory`                                   |                                |
| `testbeds/model-loop`       | testbed      | the real-SQLite tests of `modules/model-loop`                               |                                |
| `testbeds/notebook`         | testbed      | the real-SQLite tests of `modules/notebook`                                 |                                |
| `testbeds/reminders`        | testbed      | the real-SQLite tests of `modules/reminders`                                |                                |
| `testbeds/scheduling`       | testbed      | the real-SQLite tests of `modules/scheduling`                               |                                |
| `testbeds/tasks`            | testbed      | the real-SQLite tests of `modules/tasks`                                    |                                |

<!-- end generated:packages -->

The target design moves the API server out of `adapters/` and into the service that runs it.

## Tags

Each package names one tag in its `turbo.json`. `turbo boundaries` checks every dependency, dev
dependency and indirect dependency against the rules in the root `turbo.json`.

<!-- generated:tags -->

| Tag            | Folder               | May depend on                                        |
| -------------- | -------------------- | ---------------------------------------------------- |
| `lib`          | `libs/`              | lib                                                  |
| `client`       | `apps/`, reserved    | lib                                                  |
| `core`         | `modules/`, reserved | core, lib                                            |
| `adapter`      | `adapters/`          | core, lib                                            |
| `feature`      | `modules/`           | core, lib                                            |
| `distribution` | `apps/`              | core, lib, adapter, feature                          |
| `migration`    | `migration/`         | core, lib, adapter, feature, distribution, migration |
| `testbed`      | `testbeds/`          | core, lib, adapter, feature, client                  |

<!-- end generated:tags -->

Each folder gives its packages one tag: a package under `libs/` is a lib, under `adapters/` an
adapter, under `modules/` a feature, and under `apps/` a distribution. A package takes another tag
only when [`reserved-tags.ts`](../../scripts/boundaries/reserved-tags.ts) names it: storage, events
and core take `core`, and web takes `client`. A new feature needs only its own `turbo.json`. A new
core package or client needs an entry in that file too, and the user's agreement, so a module can't
tag itself out of the feature rules.

No tag allows `migration` outside `migration/`, so the runtime never reaches the import. No tag
allows `testbed`, so nothing depends on a test package. A feature never depends on another feature
or an adapter, so a distribution can leave any feature out: a feature declares each port it needs,
and the distribution wires an implementation in.

## Checks

Run each check from the repo root. CI runs every one of them on each pull request.

`bun run boundaries` refuses:

- a dependency that a tag rule bans, or an import of a package the importer doesn't list;
- a relative import that leaves its package;
- a package with no tag, or with a tag its folder doesn't allow;
- a package named unlike its folder, a wildcard export, or a package with no `description`;
- a workspace in `bun.lock` whose folder is gone, which `bun install --frozen-lockfile` lets
  through.

`bun run typecheck` refuses an import of a path that a package's `exports` map doesn't list.

`bun run lint` refuses:

- `bun:sqlite` outside the SQLite store and the v1 reader;
- `node:crypto` and `crypto.subtle` outside the event log and the v1 cipher files;
- `@heynixie/store-sqlite` outside apps, migration and testbeds;
- the ONNX runtime and its tokenizer outside `adapters/encoder-onnx`, imp's client outside
  `adapters/sandbox-imp`, and the provider package outside `adapters/model-provider/src/guest/`;
- an import of a `test-utils` file, or of another package's `./test-utils` subpath, from any file
  but a test or another test helper;
- I/O, the clock and `process` in `modules/` and `libs/`, and the clock, `fetch` and a subprocess in
  `apps/` outside an entry point;
- a module-level `let`, `var`, `Map` or `Set`, or a `*-schema.ts` file, in a lib's product code;
- the word v1 in an identifier or a string of product code outside `migration/`.

Find each exception to a lint rule, with its reason and the change that removes it, in the lint
config for a whole file, or in a disable comment above a single line.

`bun run check:name-leaks` refuses the folder name of a feature package in the `src/` of a core
package.

`bun run test` refuses:

- a package map in this doc that differs from what `bun run package-map` writes;
- an API contract that differs from
  [`libs/contract/contract-snapshot.json`](../../libs/contract/contract-snapshot.json). Run
  `bun run contract:snapshot`, and review the diff for a break.

[`turbo.heavy.test.ts`](../../turbo.heavy.test.ts) proves that each boundary and lint rule above
refuses a real violation, in a scratch copy of the workspace.

## Removing a feature or the migration

1. Delete the folder, such as `migration/` or `modules/<feature>/` with `testbeds/<feature>/`.
2. Remove the feature from each distribution that wires it.
3. Run `bun install`, which drops the deleted workspaces from `bun.lock`, and commit `bun.lock`.
4. Run `bun run package-map`, and commit this doc.
5. Run `bun run boundaries`: it fails while `bun.lock` names a deleted workspace.
