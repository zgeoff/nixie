# Code layout

nixie keeps the rules for the user's work in domain modules. Define an adapter's interface in the
module that uses it. The server chooses the implementations and connects them, so a module can use
an outside system without depending on its client library. The web client and sandbox guests use
shared contracts to cross process boundaries.

Before you move code between packages, add a dependency, or change how the server starts a service,
find which package owns the code. Check the imports and startup dependencies the change needs.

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

A guest is a program nixie starts inside a sandbox. Use the server, the composition root, to select
adapters, supply them to modules, and set when the services start and stop.

See the [API](./channels/api.md) for the client boundary and [sandboxes](./connectors/sandboxes.md)
for the guest boundary. See what runs together in [deployment](./platform/deployment.md) and what
happens when you turn off a feature in [feature switches](./platform/feature-switches.md).

## Packages

In product packages, import another workspace package by a name in its `exports` map. Bun loads the
exported TypeScript source directly. Import the registry and its dependencies through
`@heynixie/tools/registry`. If the package covers one area, you can keep `.`. The type checker
refuses subpaths excluded by the package's `exports` map, and Turbo refuses string-literal relative
`import`s that leave a checked workspace package. Tests check the subpaths and entry files of
selected packages with several areas.

Name product packages `@heynixie/<folder>`. Use `workspace:*` for internal dependencies and
`catalog:` for external dependencies. Pin external versions in the workspace catalog. In the Pulumi
component, declare the Pulumi SDKs as peers because the deployment supplies them. The API contract
in `libs/contract` and the component in `deploy/pulumi-k8s` ship to npm with built JavaScript and
type declarations. The other product packages are private.

Keep deployable programs in `apps/` and sandbox programs in `guests/`. Put types and schemas for
messages between the host and guests in `libs/wire` so neither side has to import the other's
implementation. The web client shares the API contract with the server through `libs/contract`.

The Compose recipe and Kubernetes manifests live under `deploy/`. The Pulumi component is the
workspace package there, and its `deploy` tag keeps it independent of other workspace packages. Use
the CLI in `verify/` to start the server and web client for local checks. Package a test deployment
with `preview/`. Keep product code independent of the spikes under `research/`, even when you
include a spike in the workspace for type checking.

## Dependency boundaries

Keep an outside system's interface with the module that calls it. For example, `modules/sandbox`
owns the sandbox interface, `adapters/sandbox-imp` implements it, and `apps/server` supplies the
implementation. In an adapter's production code, limit module dependencies to the module that owns
the adapter's interface. Put wiring tests beside the code that connects the packages, so they
exercise the same interfaces as the running service.

Run `bun run boundaries` to check the workspace graph against the tags in Turbo's root
configuration. Keep module dependencies acyclic and keep adapters out of modules. In a `core`
module, depend only on core modules and libraries. In a `feature` module, you can also depend on
other feature modules. In review, check which module owns the adapter's interface. Turbo allows
adapters to depend on any module. In libraries, the web client, and guests, depend only on libraries
from the workspace. Keep libraries tagged `server-only`, such as `libs/db`, out of guests and the
web client. Turbo enforces that restriction. The backup job uses libraries in its service code and
reaches modules in tests that seed real data.

Keep feature and provider names out of core module and API contract code covered by the name-leak
check. List exceptions to the name-leak check in the server. The server's name-leak tests reject
feature modules in a core module's dependencies or dev dependencies. Turbo permits feature
dependencies for modules tagged `leaking`, subject to a deny list. Use the tag only if the module
depends on a feature module or another module with the tag. The tests reject the tag otherwise.
Turbo keeps the memory package from depending on the notebook package.

## Import zones

Keep module specifiers visible to Oxlint. In files Oxlint checks, the `zgeoff/import-zones` rule
rejects imports of the listed libraries outside their zones and import expressions whose module name
it cannot determine. Call a restricted library from product code only in the package listed below.
Import `@earendil-works/pi-ai` only in the loop guest. The guest sends one request and parses the
provider response inside the sandbox.

| Library                        | Import zone             |
| ------------------------------ | ----------------------- |
| imp client                     | `adapters/sandbox-imp`  |
| atc client                     | `adapters/coding-atc`   |
| `bun:sqlite`                   | `libs/db`               |
| ONNX Runtime and its tokenizer | `adapters/encoder-onnx` |
| CEL                            | `modules/policy`        |
| `web-push`                     | `adapters/push-webpush` |
| `@earendil-works/pi-ai`        | `guests/loop`           |

In tests alongside database migrations, Oxlint blocks imports of the migration runner or its entry
file. Use the migrated test database helper so the test starts from a copy of a template. Read
credential groups through `modules/credentials` to resolve credential references and pass the
separate lint check.

## The composition root

The server loads deployment inputs and starts the log writer before it builds the startup graph. A
part is a named unit of startup that returns a value other parts can use. The server skips startup
parts for features that are off and the image requirements those parts declare. Declare a required
dependency on another feature in `requires`. For parts that will start, the planner rejects a
`requires` entry for a disabled feature and a core part's `needs` entry for a feature part.

When you add an [optional feature](platform/feature-switches.md), separate its history, installation
and live services. Keep readers for past records available before startup. Register migrations as
core parts when they must finish even with the feature off. Start live services only when the
feature is on.

Use `needs` for a value that must exist during startup. Use `needsIfEnabled` when you need the value
at startup only if the feature is on. For example, when reminders are on, the tool endpoint waits
for them so it includes the reminder tools. Use `uses` when you can read the value later. The server
rejects cycles in `needs` and `needsIfEnabled` among the parts it plans to start.

Declare each part you read. The part reader rejects undeclared reads and synchronous required reads
before the requested parts finish starting. Use an optional read when the requested part can be
absent or still waiting to start. During startup, wait only for earlier parts because the server
starts parts one at a time and waiting for a later part blocks both. Give the sandbox adapter a
callback to read the tool endpoint on demand so the endpoint can depend on services backed by the
adapter without a startup cycle.

Use the graph's completion signal when a caller needs startup to finish. The server can bind HTTP
while parts are still starting. If a part throws or rejects during startup, the graph rejects
pending waits and starts no further parts. Register cleanup as the server acquires resources so each
cleanup stack attempts queued stops in reverse order.

Put test substitutes at the same wiring boundary as the real implementation so the module keeps
calling the same interface. The server can select the local-process sandbox in a test build. A
release build refuses that substitute.
