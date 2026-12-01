# Code layout

nixie's code is one Bun workspace of packages under the `@heynixie/` scope, and its product code
sits in 5 folders by trust zone and role. The server is one deployable that composes many module
packages, and the programs that run inside a sandbox live in their own folder, so a boundary check
stops sandbox code from importing the trusted core. Package boundaries are the module boundaries: a
package exposes only its entry points, and a tag rule decides which kinds of package may depend on
which. Every module shares the database, with no boundary between them: each one reads and writes it
through the one writer. [The server](deployment/server.md) covers how the composition root wires the
packages at start, and [the release pipeline](deployment/release-pipeline.md) covers the images
built from them.

## The folders

```text
apps/       deployables: the server, the web client, the model gateway and the backup job
modules/    domain modules, one package each
guests/     programs that run inside a sandbox and ship in a sandbox image
adapters/   providers that reach one outside system each
libs/       shared code that belongs to no domain
```

- **`apps/server`** is the composition root. It constructs each adapter, passes it to the module
  that owns the interface, and starts the runners. Modules never import adapters, so one place wires
  them.
- **`apps/web`** is the TanStack Start server and its client code. It reaches nixie only through the
  oRPC contract in `libs/contract`, as [the API](channels/api.md) describes.
- **`apps/model-gateway`** is [the model gateway](policy/model-gateway.md), a process of its own on
  the host that every model request of a deployment it guards passes through.
- **`apps/backup-job`** is [the backup job](deployment/backups.md#the-backup-job), which ships
  nixie's snapshot sets with restic from its own image and holds the backup credentials.
- **An adapter** is a provider that reaches one outside system, as a package named
  `<interface>-<system>`, such as `sandbox-imp`. [The ports doc](ports.md) holds the rules for
  ports, providers and adapters.
- **A guest** holds the code a sandbox image runs. It depends only on libs without `server-only`,
  such as `libs/wire` and `libs/egress`, and speaks to nixie through the wire formats of `libs/wire`
  over the sandbox's route back to nixie.

The workspace globs cover those 5 folders, the Pulumi component, the root `verify/` and `evals/`
packages, and each spike in `research/` except those the root `workspaces` list excludes. The spikes
join the workspace so that CI typechecks them, and they stand outside the package rules here: a
spike pins the exact versions it ran against, imports product files by path with a
`@boundaries-ignore` comment, and has no tests that CI runs. A spike whose pins conflict with the
workspace stays out of it and installs on its own.

`deploy/` holds the deployment artifacts nixie ships: the Compose recipe in `deploy/compose/`, the
[reference Kubernetes manifests](deployment/kubernetes.md) in `deploy/kubernetes/`, and the
[Pulumi component for Kubernetes](deployment/kubernetes.md#the-pulumi-component) in
`deploy/pulumi-k8s/`. The component is the one workspace package under `deploy/`, because it has
tests and a typecheck, and the rest of `deploy/` sits outside the workspace. `preview/` holds the
image recipe for the test build of one pull request.

## Packages

Every package name is `@heynixie/` plus its folder name, and every package is private except the
Pulumi component and the API contract, which each release
[publishes to npm](deployment/release-pipeline.md#build-settings-and-publishing). The Pulumi
component declares the Pulumi SDKs as peer dependencies with a range, because a deployment's own
Pulumi program supplies them. That is the one exception to the catalog rule below, and the catalog
pins the versions the component's tests run against. These rules don't cover the spikes in
`research/`.

A workspace package is consumed as source, and nothing builds it before use. Its `exports` map lists
a few subpaths, one per area, each pointing at a small entry file that re-exports only that area.
Those entry files sit in `src/entries/<area>/index.ts`: `@heynixie/tools/registry` is
`modules/tools/src/entries/registry/index.ts`. A package that is one area, such as `libs/retry`,
keeps `.`, pointing at `./src/index.ts`. A package with several areas has no `.`. These packages are
split: `@heynixie/log`, `@heynixie/wire`, `@heynixie/tasks`, `@heynixie/policy`,
`@heynixie/connectors`, `@heynixie/triggers`, `@heynixie/connections`, `@heynixie/db`,
`@heynixie/egress`, `@heynixie/tools` and `@heynixie/sessions` expose a subpath per area. A module
that adds record kinds augments `@heynixie/log/records`, which re-exports the registry.
[Decision 0058](../decisions/0058-a-shared-package-exposes-a-subpath-per-area.md) gives the reason.
A package whose helpers other packages' tests use exports them as a second entry, `./test-utils`. A
package that nothing imports, such as the fetch guest or the root suites, has no `exports` map. An
`exports` map refuses every subpath it does not list, and `turbo boundaries` refuses a relative path
into another package, so no package but a spike imports another package's internal files.

Every external version lives once, in the root `workspaces.catalog`. A package writes `"catalog:"`
for an external dependency and `"workspace:*"` for an internal one, and pins no version itself. The
root `package.json` declares only tooling, never a runtime dependency. `bunfig.toml` sets the
isolated linker, so a package resolves only what it or the root declares. It also saves exact
versions, and installs only versions past a minimum release age. The first-party `@zgeoff/` packages
are exempt from the age, so their bumps install at once.

TypeScript is version 7. `tsconfig.base.json` extends `@tsconfig/strictest` with `module: Preserve`
and `moduleResolution: bundler`, and sets no `baseUrl` and no path aliases, so every import is a
package name or a path relative to the importing file. Each package extends the base and has its own
`typecheck` script.

## Inside a package

The `zgeoff/feature-folders` lint rule checks the layout of each package's `src/`, with no package
exempt but the spikes, which lint skips.

- The `src/` root holds 8 modules at most. Not counted are `index`, `types` and `constants`,
  declaration files, tests, and every file that `package.json` names in `main`, `module`, `bin`,
  `exports` or a script. A file that a tool outside the package runs by its path, such as a
  Dockerfile, a workflow or a preload, also stays at the root.
- Each other module sits in a feature folder named for one thing the package does, such as
  `approvals/` or `index-build/`. A test sits beside the module it tests.
- Code that 2 or more feature folders use sits in `src/utils/`. A module in `utils/` never imports a
  file in a feature folder.
- `test-utils/` and `generated/` are exempt folders. A folder named `lib/`, `shared/`, `helpers/` or
  `common/` holds no module: use `utils/`.
- Importers name a file directly, so a feature folder has no `index.ts`. The entry files of a
  package's subpaths, in `src/entries/`, are the exception, because the `exports` map names them.

## Boundaries

Each package has a `turbo.json` that holds only its tags, and `turbo boundaries` checks every
dependency against the rules in the root `turbo.json`. The check fails on a dependency the rules
deny, an import of a workspace package that the importer does not declare, an import of a file
outside the importer's package, and a cycle between packages.

| Tag       | Packages                            | May depend on                                                         |
| --------- | ----------------------------------- | --------------------------------------------------------------------- |
| `app`     | `apps/server`, `apps/model-gateway` | the other apps, the client, the backup job, modules, adapters, libs   |
| `client`  | `apps/web`                          | libs without `server-only`                                            |
| `sidecar` | `apps/backup-job`                   | modules, libs                                                         |
| `core`    | the core modules                    | core modules, libs                                                    |
| `feature` | the feature modules                 | modules, libs                                                         |
| `leaking` | no module today                     | modules, libs                                                         |
| `adapter` | `adapters/*`                        | modules, libs                                                         |
| `guest`   | `guests/*`                          | libs without `server-only`                                            |
| `lib`     | `libs/*`                            | libs; a `server-only` lib only from a `server-only` lib               |
| `deploy`  | `deploy/pulumi-k8s`                 | no workspace package                                                  |
| `verify`  | `verify/`                           | the apps, the client, the backup job, modules, adapters, libs         |
| `eval`    | `evals/`                            | the apps, the client, the backup job, modules, adapters, guests, libs |

The backup job's own source imports libs alone, so it never reaches the modules that hold the
deployment key; its `e2e/` suites seed real log data, so its dev dependencies reach the modules. An
app may depend on the other deployables, so its `e2e/` suites can read their test helpers. Nothing
depends on the `verify` and `eval` packages, so their wide rules never let production code reach
them. A module tagged `core` never depends on a feature module. The `leaking` tag lets a module
depend on a feature module while its leak stays open, and no module holds it today, as
[feature switches](deployment/server.md#feature-switches) explains.

- **Libs depend only on libs.** A guest or a client therefore never reaches a module through a lib,
  because no lib can depend on one.
- **`server-only`** marks a lib that only server-side packages and the test suites may use:
  `libs/db` and `libs/secret-scan`. Its rule allows dependents tagged `app`, `sidecar`, `core`,
  `leaking`, `feature`, `adapter`, `server-only`, `verify` or `eval`, so a guest or a client that
  declares it fails the check.
- **An adapter depends only on the module that owns its interface.** Check this rule in review,
  because the tags allow any module.
- **Modules form no cycles.** `turbo boundaries` refuses a cycle, so a module that needs work from a
  module that depends on it takes that work through an interface the server passes in.

A few imports belong to one package each, and the Agent SDK to two:

| Import                         | The packages that may import it                                                                                          |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| The Agent SDK                  | `guests/conversation`, and in the `evals/` package the SDK contract suite and the memory checker and writer eval runners |
| imp's client                   | `adapters/sandbox-imp`                                                                                                   |
| atc's client                   | `adapters/coding-atc`                                                                                                    |
| `bun:sqlite`                   | `libs/db`                                                                                                                |
| ONNX Runtime and its tokenizer | `adapters/encoder-onnx`                                                                                                  |
| The CEL library                | `modules/policy`                                                                                                         |
| `web-push`                     | `adapters/push-webpush`                                                                                                  |

The `zgeoff/import-zones` lint rule refuses each of these imports outside the packages the table
names. The Agent SDK belongs to two packages because the SDK contract suite and the memory checker
and writer evals in `evals/` drive the SDK itself, to check the behaviours nixie relies on. The rule
covers `bun:sqlite`, which Bun provides with no declared dependency. Check in review that the Kysely
dialect stays in `libs/db`, because the rule has no zone for it. Lint also refuses `require`,
`import.meta.require`, `node:module` and any `import()` whose specifier the rule cannot read, so no
import escapes the zones. The zones exist because product code runs the Agent SDK only inside a
sandbox ([0003](../decisions/0003-sdk-placement.md)) and one package owns each outside system. Tests
and evals run it outside one, as [tests and checks](#tests-and-checks) describes.

## Modules

Each module package covers one area of the architecture. Read the doc the table links for the
package.

| Package       | Area                                                                                                                                                                                   |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `log`         | [The event log](core/event-log.md), keys, projections and the [single writer](core/database.md)                                                                                        |
| `tasks`       | [Tasks](core/tasks.md), [leases](core/leases-and-restart-sweep.md), the inbox, waits and timers                                                                                        |
| `actions`     | [The action queue](core/actions.md), attempts, outcomes and retries                                                                                                                    |
| `models`      | [Model profiles](core/model-profiles.md), roles, cost, the harness definitions and the `model.*` session records                                                                       |
| `sessions`    | The [conversation's turns](core/conversation-turns.md), [session opening](core/session-opening.md) and each system task's own session                                                  |
| `compaction`  | The [compactor](core/compaction.md) and its summary records                                                                                                                            |
| `triggers`    | [Triggers](core/triggers.md): the trigger core, the arming hook, the watermark and the fire times                                                                                      |
| `mail`        | [The assistant's mailbox](core/mailbox.md): the mail host interface, the stored mail, the mail tools and the send                                                                      |
| `definitions` | [The definitions](core/definitions.md) and the path source                                                                                                                             |
| `prompts`     | The built-in [prompts](core/prompts.md), their parts and templates, and the render that applies the overrides                                                                          |
| `policy`      | [The decision point](policy/decision-point.md) and its fixed rules                                                                                                                     |
| `api`         | [The API](channels/api.md): the oRPC router, device sessions and the live stream                                                                                                       |
| `devices`     | [Devices](channels/devices.md): the device record, the screen state, the layouts, the pages and their events, the open streams and the device tools                                    |
| `calls`       | [Voice calls](channels/calls.md): the call state, its records, its price and budget, and the speech layer interface                                                                    |
| `sandbox`     | The [sandbox adapter](connectors/sandboxes.md) interface, sandboxes by kind and the sandbox double                                                                                     |
| `tools`       | The [tool endpoint](connectors/tool-calls.md) per task run                                                                                                                             |
| `credentials` | The [credential store](connectors/credentials.md): the reference resolver, the fetcher, the model grant and the own-value set                                                          |
| `connections` | The [credential database](connectors/credential-database.md): the database backend for OAuth tokens and the forget of a connection                                                     |
| `connectors`  | The [web fetch](connectors/web-fetch.md), [time](connectors/time.md) and [search](connectors/search.md), [listen](connectors/listen.md) and [image](connectors/images.md) tools        |
| `google`      | [Google](connectors/google-connections.md): the connector, the Gmail, Calendar and Drive tools, the Gmail arrival source and the provider interface                                    |
| `coding`      | [Coding tasks](core/coding-tasks.md): the runner, its tools, the trigger source on a session's events and the release of a session                                                     |
| `memory`      | The [memory store](memory/store.md) and its context                                                                                                                                    |
| `notebook`    | The [notebook](memory/notebook.md): notes, their links, the tools and the forget                                                                                                       |
| `backup`      | The snapshot sets and receipts of [backups](deployment/backups.md) and their schedule                                                                                                  |
| `ops`         | The health checks behind [the server's](deployment/server.md) health endpoint                                                                                                          |
| `skills`      | [Skills](core/skills.md): the pins, the catalog, the skill tools and the skill proposals                                                                                               |
| `proposals`   | The review lifecycle that [skill proposals](core/skills.md#skills-that-nixie-writes) run on: its moves, its lapse time and the lapse sweep                                             |
| `turn-inputs` | The [turn-input log](policy/turn-input-log.md): the capture of a step, the intake, the removals and the reading                                                                        |
| `budgets`     | [Budgets](policy/budgets.md): the ledger, the limits, the periods and the charges                                                                                                      |
| `spend`       | [The spending stop](policy/spending-stop.md): the gate, the route limits, the raises, the plan logins and the display currency, and the records, projections and gate hold of the stop |
| `mcp`         | [The MCP proxy](connectors/mcp-proxy.md): the servers, their tool listings, the pins, the sign-in and the calls                                                                        |
| `phone`       | [The assistant's phone](connectors/phone.md): the stored texts, the phone tools, the arrival source and the provider interface                                                         |
| `reminders`   | [Reminders](core/reminders.md): the reminder records, their tools and their moves                                                                                                      |

The other packages each hold one piece the modules and apps share:

- `guests/conversation` runs the conversation's turns through the Agent SDK.
- `guests/codex` runs the turns of a `codex` profile through the Codex CLI's app server. The
  `guests/code` folder holds no package, only the Dockerfile of the code tool's image.
- `guests/fetch` runs the web fetch inside the fetch sandbox.
- `guests/render` runs headless Chromium inside the render sandbox, to draw the device preview.
- `guests/computer` runs the assistant's virtual desktop, with its browser and its shell, inside the
  computer sandbox.
- `adapters/definitions-repo-github` is the definitions repo on GitHub's API.
- `adapters/sandbox-imp` is the sandbox adapter on imp.
- `adapters/skill-source-github` is the skills module's source of vendored skills on GitHub's API:
  it reads a skill's folder at one commit, through a page reader that the server passes in from the
  web fetch.
- `adapters/search-kagi` is the search tool's provider on Kagi's search API.
- `adapters/audio-gemini` is the listen tool's listener on the Gemini API.
- `adapters/connector-google` is the google module's provider on Google: its hosts, its OAuth
  consent, its setup steps and its scope check.
- `adapters/coding-atc` is the coding module's adapter on atc's typed fleet API, and the one package
  that imports atc's client. [The atc adapter](connectors/coding-atc.md) covers its calls.
- `adapters/image-openai` and `adapters/image-gemini` are the image provider on OpenAI's images API
  and on the Gemini API.
- `adapters/speech-gpt-live` is the calls module's speech layer on OpenAI's GPT-Live.
- `adapters/phone-twilio` is the phone module's provider on Twilio.
- `adapters/mailhost-fastmail` is the mail module's host on Fastmail's JMAP API.
  [The mailbox](core/mailbox.md#the-fastmail-host) covers its calls.
- `adapters/spend-model-gateway` gives the models module its spend reads and limits through the
  model gateway's [control listener](policy/model-gateway.md#the-control-listener). The gateway runs
  as its own process, outside the server, so the server reaches it as an outside system.
- `adapters/rates-frankfurter` is the spend module's source of the
  [display currency's](policy/metering.md#the-display-currency) rate, on the Frankfurter API.
- `adapters/encoder-onnx` is the memory module's text encoder, which runs a pinned embedding model
  on ONNX Runtime.
- `libs/contract` holds the oRPC contracts of the API and the host commands, with the client code
  that the web client uses.
- `libs/db` is nixie's Kysely dialect for `bun:sqlite` off the main thread, the migration runner and
  the schema version from [the database](core/database.md#migrations), tagged `server-only`.
- `libs/secret-scan` scans a URL for a key or a token, with the pinned public rules and nixie's own
  values, tagged `server-only`. [The secret scan](connectors/secret-scan.md) covers its rules.
- `libs/wire` holds the message formats that cross a sandbox boundary, and the frame and bridge of a
  [device page](channels/devices.md#page-regions), which the server serves and the preview's files
  and the web client's browser tests share.
- `libs/egress` holds the address checks and the checking proxy that the guests with public egress
  share.
- `libs/clock` is the one clock that every time and every wait reads. A test build replaces it with
  a clock the test steps. It also holds `startSweep`, the loop that every periodic sweep runs on. A
  sweep's next pass starts one interval after the last pass ends, so passes never overlap. A wake
  starts a pass early. A failed pass goes to the sweep's `onError` while the loop goes on.
- `libs/periods` holds `periodOf`, which works out when a day, a week or a month starts in a zone.
  The server and the model gateway both import it, so [every counter](policy/metering.md#periods)
  resets at the same instant.
- `libs/retry` is the backoff that sets the wait before each retry, so every part that retries backs
  off the same way.
- `libs/task-control` holds the transition table of the task controls, so the tasks module and the
  web client's mock API allow and refuse the same controls.
- `libs/async` holds the promise helpers, such as the wait for work to settle that a caller uses
  when another part reads the work's failure, and the file lock that the writer and the backup job
  each take.
- `libs/logger` is the logger, so a module that logs needs none of the health code.
- `libs/testing` holds the test helpers and the [crash test harness](core/crash-tests.md).
- `libs/mock-server` builds the one MSW test network that every package's tests share.

## Tests and checks

Tests run on `bun test`, and each unit test sits beside the source file it tests, as `x.test.ts`
beside `x.ts`. A lint rule refuses a test file outside `e2e/` with no source file of its name beside
it. A test that runs one flow across several packages sits beside the source file that wires those
packages, most often in the server's `apps/server/src/`. The only test folder at the root is
`evals/`, which checks committed evaluation reports against the code. Each app that a test starts as
a program holds its whole-program suites in its own `e2e/` folder, such as the
[crash tests](core/crash-tests.md) in `apps/server/e2e/`. Their helpers live in packages: the
spawned-nixie harness in the server's test utilities, the helpers that build the web client and the
backup job in those apps' test utilities, and the eval helpers in the memory module and the
conversation guest.

The product tests that run the Agent SDK's `query()` live in `guests/conversation`, the one product
package that imports the SDK. They run against the guest's own stub model, so none of them needs an
imp or a real model. Each probe of the [SDK contract suite](core/sdk-contract-suite.md) is a
function in the guest's `sdk-contract` folder. The suite in `evals/` runs each probe against a real
model, to check the SDK behaviours nixie relies on, and the guest's tests run each probe but those
that only the real model can check against the stub model. The suite's doc lists those probes. The
suite's probes run only with `NIXIE_SDK_CONTRACT=1` and a model credential, and skip otherwise, so a
plain `bun test` never calls a model. Whole-program suites in an app's `e2e/` folder run nixie with
the sandbox double, which starts the conversation guest as a local process, so the SDK still loads
only from its own package. A module's tests of a system task that runs its own session, such as the
checker, run the conversation guest in the sandbox double too, which the sessions module's test
helpers start beside a log outside the server. An eval run that calls a real model is a script a
contributor runs by hand, and its suite checks only the committed report.

### Test seeders

A test outside a module seeds that module's records through the module, so a schema change breaks
only the module and its tests. The actions, tasks, memory, connectors, backup, prompts and log
modules publish a seeder from their `test-utils` export, and the API module publishes the identity
seeder. The db lib keeps row seeds for its own storage tests, because it sits below every module.
The API module, the sessions module, the server app and the backup job each have a `buildSeeder`,
and a test of those reaches the seeds through `ctx.seed`. The lint rules `zgeoff/seed-only` and
`zgeoff/test-beside-seed` run as errors. The `testing` skill's "Seeding" reference holds the rules
for writing a seed.

### Test builds

The fault points, the controllable clock, the test rule, the test connector and the sandbox double
exist only in a test build. Each sits behind the global constant `NIXIE_TEST_BUILD`. The release
build defines it as `false`, so the bundler drops every branch behind it with its imports, and the
test runner's preload defines it as `true`. The composition root wires the test pieces in a test
build and the production pieces otherwise. The release bundle therefore holds no fault point, clock
control or test rule, rather than holding them switched off. The release build fails when the bundle
contains a fault point ID, the test rule's ID or the test sandbox.

The checks are oxfmt, oxlint with type-aware rules on `@zgeoff/oxlint-config`, typecheck, knip for
dead code, `turbo boundaries`, the prose check and the tests. lefthook fixes formatting and plain
lint on the staged files before a commit. Before a push it lints, typechecks and tests what each
pushed commit changes from main, whatever the working tree holds, and it runs the whole-tree format,
boundary and prose checks. CI runs the shared Bun pull-request workflow from the tools repo with
nixie's script list, which adds the dependency audit, the type-aware lint, dead code and the whole
test suite.
