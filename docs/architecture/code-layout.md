# Code layout

nixie keeps the rules for the user's work in domain modules. When a module uses an adapter, the
module defines the interface and the adapter implements it for one system. The server chooses the
implementations and connects them, so a module can use an outside system without depending on its
client library. The web client and sandbox guests use shared contracts to cross process boundaries.

```mermaid
flowchart TD
    Server["Server · apps/server"] --> Modules["Domain modules · modules/"]
    Server --> Adapters["Adapters · adapters/"]
    Adapters -->|implement an interface| Modules
    Server --> Libraries["Shared libraries · libs/"]
    Modules --> Libraries
    Adapters --> Libraries
    Web["Web client · apps/web"] --> Libraries
    Guests["Sandbox guests · guests/"] --> Libraries
```

A guest is a program nixie starts inside a sandbox. The server is the composition root, where nixie
selects adapters, supplies them to modules, and decides when the resulting services start and stop.

See the [API](./channels/api.md) for the client boundary and [sandboxes](./connectors/sandboxes.md)
for the guest boundary. [Deployment](./platform/deployment.md) covers what runs together, and
[feature switches](./platform/feature-switches.md) covers the behavior of a feature turned off.

## Packages

In product packages, import another workspace package by a name in its `exports` map. Bun loads the
exported TypeScript source directly. Give a split package one small entry file per area and omit the
root export. An import such as `@heynixie/tools/registry` then reaches the registry and what it
depends on. A package with one area can keep `.`. The type checker refuses unlisted package
subpaths, and Turbo refuses relative imports that leave a checked workspace package. The tests for
selected split packages check the subpaths and their entry files.

The product packages are named `@heynixie/<folder>`. Use `workspace:*` for internal dependencies and
`catalog:` for external dependencies, so the workspace pins external versions in one place. The
Pulumi component declares the Pulumi SDKs as peers because the deployment supplies them. The API
contract in `libs/contract` and the component in `deploy/pulumi-k8s` ship to npm with built
JavaScript and type declarations. The other product packages are private.

Keep deployable programs in `apps/` and sandbox programs in `guests/`. Put types and schemas for
messages between the host and guests in `libs/wire` so neither side has to import the other's
implementation. The web client shares the API contract with the server through `libs/contract`.

The Compose recipe and Kubernetes manifests live under `deploy/`. The Pulumi component is the
workspace package there, and its `deploy` tag keeps it independent of other workspace packages.
`verify/` holds the CLI that starts the server and web client for local checks. `preview/` packages
a test deployment. Some spikes under `research/` join the workspace for type checking. Keep product
code independent of the spikes.

## Dependency boundaries

Keep an outside system's interface with the module that calls it. For example, `modules/sandbox`
owns the sandbox interface, `adapters/sandbox-imp` implements it, and `apps/server` supplies the
implementation. Keep an adapter's production dependencies on modules confined to the owner of its
interface. Put wiring tests beside the code that connects the packages, so they exercise the same
interfaces as the running service.

Run `bun run boundaries` to check the workspace dependency graph against the tags in the root
`turbo.json`. Keep module dependencies acyclic and keep adapters out of modules. A `core` module can
reach only core modules and libraries. A `feature` module can also reach other feature modules.
Turbo allows adapters to reach modules as a group, so check interface ownership in review.
Libraries, the web client, and guests can reach only libraries from the workspace. The `server-only`
tag restricts who can reach a library such as `libs/db`, which keeps it out of guests and the web
client. The backup job uses libraries in its service code and reaches modules in tests that seed
real data.

Keep feature and provider names out of core modules and the API contract. The name-leak check in
`chex.config.ts` uses the exceptions in `apps/server/src/leak/`. The tests there reject unlisted
direct dependencies from core to feature modules, including test dependencies, and reject stale
import exceptions. For a module tagged `leaking`, Turbo uses a deny list so the module can reach
feature modules. The tests reject that tag when the module depends on neither a feature nor another
leaking module. Turbo keeps the memory package from depending on the notebook package.

## Import zones

Keep module specifiers visible to Oxlint. In files Oxlint checks, the `zgeoff/import-zones` rule in
`.oxlintrc.json` rejects imports of these libraries outside their source zones and import
expressions whose module name it cannot determine. Call a restricted library from product code only
in the package listed below. Keep product calls to the Claude Agent SDK inside the conversation
guest so the loop that runs the assistant stays on the sandbox side.

| Library                        | Import zone             |
| ------------------------------ | ----------------------- |
| Claude Agent SDK               | `guests/conversation`   |
| imp client                     | `adapters/sandbox-imp`  |
| atc client                     | `adapters/coding-atc`   |
| `bun:sqlite`                   | `libs/db`               |
| ONNX Runtime and its tokenizer | `adapters/encoder-onnx` |
| CEL                            | `modules/policy`        |
| `web-push`                     | `adapters/push-webpush` |

The zones also block tests matching `libs/db/src/migrations/*.test.ts` from importing the migration
runner or its entry file. Use the migrated test database helper so the test starts from a copy of a
template. A separate lint rule directs reads of credential groups through `modules/credentials`,
which resolves credential references.

## The composition root

The server loads deployment inputs and starts the log writer before it builds the startup graph in
`apps/server/src/part/`. A part is a named unit of startup that returns a value other parts can use.
The server plans around enabled features, so an off feature's parts do not start or contribute their
image requirements. Declare a required dependency on another feature in `requires`. The planner
rejects a planned part's `requires` entry for an off feature and a core part's `needs` entry for a
feature part.

Use `needs` for a value that must exist during startup and `uses` for a dependency that need not
start first. The graph rejects dependency names without declarations and cycles in `needs`. A part
reader refuses undeclared reads, and `get` requires a started part. Use `find` when a part can be
absent or still waiting to start. The graph starts parts one at a time, so waiting inside a start
function for a later part blocks both. The sandbox adapter instead receives a callback that reads
the tool endpoint when the adapter needs it. The endpoint can then depend on services backed by the
adapter without a startup cycle.

Use the graph's completion signal when a caller needs startup to finish. The server can bind HTTP
while parts are still starting. If a part's start function throws or rejects, the graph rejects
pending waits and starts no further parts. Register cleanup as the server acquires resources so each
cleanup stack attempts every stop in reverse order.

Put test substitutes at the same wiring boundary as the real implementation so the module keeps
calling the same interface. The server can select the local-process sandbox in a test build. A
release build refuses that substitute.
