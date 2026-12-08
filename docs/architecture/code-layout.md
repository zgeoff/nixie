# Code layout

nixie is one Bun workspace, and each folder kind holds one kind of package: deployable apps, domain
modules, adapters that each implement a module's interface, guest programs that run in a sandbox,
and shared libs. The one idea the layout follows is that a dependency points from the specific to
the general, so a core module never needs a feature module's or an adapter's code. The server is the
composition root: it chooses the provider behind each interface, and a module sees only the
interface it owns.

```mermaid
flowchart TD
  app[apps: server, model gateway] --> feature[feature modules]
  app --> adapter[adapters]
  app --> core[core modules]
  app --> lib
  adapter --> feature
  adapter --> core
  feature --> feature
  feature --> core
  core --> lib[libs]
  feature --> lib
  adapter --> lib
  client[web client] --> lib
  guest[guests] --> lib
  sidecar[backup job] --> lib
  sidecar -. tests .-> core
  app -. tests .-> client
  app -. tests .-> sidecar
  verify[verify CLI] --> app
  verify -. test utils .-> adapter
```

A tag is a word in a package's `turbo.json`, such as `core` or `adapter`. Each tag's entry in the
root `turbo.json` allows or denies tags, either for the packages a package with it depends on or for
the packages that depend on it. A core module is a module nixie can't run without, such as tasks or
policy. A feature module is one that a deployment turns on with a section of its config, such as
mail or the vault. An adapter implements an interface that a module owns, on one system the module
doesn't hold, such as imp, Fastmail, ONNX Runtime or nixie's own model gateway. A guest is a program
that runs inside a sandbox, such as the conversation guest that runs the Agent SDK.

[Feature switches](platform/feature-switches.md) owns what turns a feature on and what an off
feature leaves behind. [Deployment](platform/deployment.md) owns the server process and its config,
and [releases](platform/releases.md) owns what a release builds and publishes.
[Sandboxes](connectors/sandboxes.md) owns the guests and the wire they speak.

## Which package may depend on which

`turbo boundaries` checks each package's dependencies against the tags in the root `turbo.json`, and
it counts dev dependencies and dependencies alike. So a core module's test can't import a feature
module either. Put a test that needs packages from both sides beside the code that wires them, which
for most such tests is `apps/server/src/`. The check also refuses a relative import into another
package's folder, so a product package reaches another only through its name and its `exports` map.
A spike in `research/` is the one exception: it imports the product files it measures by path, with
an ignore comment on each import.

These rules hold through the tags:

- A lib depends only on libs, so a guest or the web client can take any lib that isn't `server-only`
  without pulling in domain code.
- A core module depends only on core modules and libs, so a deployment with every feature off still
  builds every core module.
- A feature module depends on core modules, libs and other feature modules. The tags can't say which
  features a feature may reach, so review holds the rule that it reaches only the features it
  requires, and the server's part plan refuses a part that needs another feature's part without
  requiring that feature, as [the composition root](#the-composition-root) says.
- An adapter may depend on any module, and on libs. Keep each adapter to the one module that owns
  its interface, because the tags allow more and only review catches a second one. The ONNX encoder
  adapter is the one exception: its tests take the log module as a dev dependency, beside the memory
  module it serves.
- A lib tagged `server-only`, such as the database lib, refuses a dependent tagged `client`, `guest`
  or plain `lib`. So the web client and the guests never bundle SQLite access or the secret rules.
- No tag allows a dependency on a guest, on the verify CLI or on the Kubernetes component, so no
  product package imports one.

The `leaking` tag is for a core module that reaches a feature module, directly or through another
`leaking` module. Two tests in `apps/server/src/leak/` read the dependencies and dev dependencies
that each module's manifest declares, whether or not its source imports them. One fails on a module
that isn't `feature` and declares a feature module, unless the exceptions file in that folder lists
it. The other fails on a `leaking` module that declares no feature module and no other `leaking`
module, so drop the tag when the module's manifest drops its last such dependency. Loosen a tag, add
a `leaking` tag or add an exception only when the user agrees, because each one changes the
architecture.

The memory module carries a second tag that refuses a dependency on the notebook, so memory never
imports the notebook. The server hands memory a reader of how many notes dispute or supersede each
item, so a turn's context can show those counts and never a note's text. [Memory](core/memory.md)
gives the reason.

Keep the modules free of a dependency cycle. The tags alone allow one between two core modules.

## Feature and service names in core code

`chex name-leaks` reads the git-tracked TypeScript production source of every module that is not a
feature, and of the API contract, and fails on a feature's ID or an outside service's name that
nothing approves there. Its config in `chex.config.ts` skips the contract's file of feature IDs and
a few platform identifiers. Tests and test utils may name either. The check takes each service's
name from the last word of an adapter's folder name, so an adapter named `<interface>-<system>` bans
`<system>` from core code. A folder whose last word names no service, such as `speech-gpt-live`,
needs an override in the server's test utils. A name that is an ordinary word, such as `code` or
`search`, counts only inside a longer identifier or a string.

The exceptions file in `apps/server/src/leak/` approves a match in 2 ways. An owned path marks code
that is the feature's own and still sits in a core package. An exception marks a place where the
word means something else, with the reason. The check also fails on an entry that matches nothing,
so remove the entry in the same change that removes the name. Add a feature's code to core only
through a list that the server fills, as [the composition root](#the-composition-root) says, and add
an exception only for a word that names no feature there.

## Packages

A package that others import exposes its source through an `exports` map, with a subpath for each
area it offers, as [decision 0058](../decisions/0058-a-shared-package-exposes-a-subpath-per-area.md)
records. The type check resolves imports the way a bundler does, so it refuses an import by package
name of a file the map doesn't list. In a package that offers several areas, each subpath points at
an entry file under `src/entries/<area>/` that re-exports that area alone, and a test utils subpath
points at `src/test-utils/`. Such a package has no `.`, so each import names the area it uses and a
feature reaches only that area's files. A package that is one area keeps `.`, pointing at
`src/index.ts`.

Some packages keep `.` or a file of their own beside a named subpath that serves another caller,
such as an adapter's `./mocks` for tests. Add an export to the area it belongs to, and add an entry
file only for a new area. A test in the server's test utils checks only a fixed set of split
packages and subpaths, so it lets through a new subpath that skips its entry file.

Keep each package that a release publishes to npm free of workspace dependencies, because the
published package would name a package that npm doesn't hold. The Kubernetes component's tag allows
no workspace dependency, and the release refuses a packed package that still names a workspace
version or imports a package it doesn't declare. [Releases](platform/releases.md) owns which
packages publish and how each is built. A deployment's own program supplies the Pulumi SDKs, so the
component declares them as peer dependencies with a range, the one exception to exact pins.

## Import zones

The `zgeoff/import-zones` lint rule in `.oxlintrc.json` names a few outside libraries that one
package alone may import, and gives the reason beside each. Each zone keeps a library with wide
reach behind one owner. The Agent SDK runs inside the conversation guest alone, because every model
loop runs in a sandbox, as [decision 0003](../decisions/0003-sdk-placement.md) records. The client
of each outside system, such as imp's or atc's, stays inside its adapter, so the rest of nixie sees
only the interface its module owns. `bun:sqlite` stays inside the database lib, so every other
package reaches the database through it. A library whose version bump would ripple, such as the CEL
library, stays in the one module that uses it.

A zone for a library also covers each subpath of it. The rule also refuses an import of a workspace
package's subpath that its `exports` map doesn't list, because it can't judge the import. The rule
has no zone for Kysely's SQLite dialect, so keep that dialect in the database lib by review.

## Guests and other programs

A guest runs in a sandbox, so no product package imports one. In a release, each guest ships as an
image built from its folder's Dockerfile. In a test build on the process sandbox adapter, nixie
starts a guest from its source path. A guest with a package depends only on libs, and it speaks to
the host through the wire lib. The code guest is an image with no package, because a code run needs
tools and no nixie code, so a code run returns the program's own output.

The web client depends only on libs, so it shares libs such as the API contract with the server and
no domain code. The backup job is a separate container. Its own code imports only libs, while its
tests seed real log data through modules. The tags can't tell the two apart, so keep the job's
runtime dependencies to libs by review, or its image takes on module code.

The verify CLI starts the server and the web client for a local check, and attaches to a running
preview or production, so it depends on apps, and nothing depends on it.

## The composition root

The server in `apps/server/` is the one package that depends on every adapter. It chooses the
production provider for each interface, builds it, and hands it to each module that uses the
interface, such as the encoder that both memory and the notebook take. A test can hand the server
another provider in its place. The verify CLI also imports an adapter's test utils, for a fake. So a
module names an interface, the server names the provider, and a module test passes a fake in its
place.

A core module can't import a feature, so a feature's contribution to a core module, such as its tool
groups in the prompt or its kinds of proposal, reaches the module through a list that the module
exposes and the server fills at start. The server fills each list before the first reader needs it:
most before any part starts, and some while it starts the part that contributes, such as a feature's
session hooks. Add a feature's contribution to a core module this way, and never by importing the
feature.

The server starts its long-lived pieces as parts. Each part declares the parts it needs, which start
before it, and the parts it uses, which it reads only if they are there. The start order ignores a
part's uses, so a used part may start after the part that uses it, and a lookup then finds nothing,
even when its feature is on. A part may declare its feature and the other features it requires. The
plan leaves out the parts of a feature that is off, and checks only a core part's needs before it
does. So a part of a feature that is off can break the rules below, name a part that doesn't exist
or close a cycle, unseen until the feature is turned on. The plan fails at start on each of these:

- a core part that needs a feature part;
- a part that requires a feature that is off;
- a feature part that needs another feature's part without requiring that feature.

So a core part reads a feature part only through its uses, looks it up when it needs it and not
while it starts, and handles the part being absent.

A part registers its stops while it starts, after the parts it needs have started, on one of 2
stacks, and the server runs one stack inside the other. Each stack runs its stops in reverse, so
within one stack a part stops before the parts it needed. The needs order a part's stops only within
one stack, so register a stop on the same stack as the stops it must run before. A stop registered
after its stack has run runs at once.
