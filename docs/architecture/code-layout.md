# Code layout

nixie is one Bun workspace. Every package is private and takes the name `@heynixie/<folder>`, and a
package under `testing/` takes `@heynixie/test-<folder>`. Every package is consumed as source
through an `exports` map whose `.` points at `src/index.ts`. To change the package and edge tables
below, edit a package's `package.json` or the edges in [`.oxlintrc.json`](../../.oxlintrc.json),
then run `bun run package-map`, which writes the tables.

## Folders

| Folder      | Holds                                                                                     |
| ----------- | ----------------------------------------------------------------------------------------- |
| `modules/`  | core packages and features, one domain area each, with no I/O                             |
| `libs/`     | code that belongs to no domain, such as the API contract                                  |
| `adapters/` | one outside system each, such as SQLite or a model API                                    |
| `apps/`     | what a person runs: the standard distribution, a smaller one, and the web client          |
| `guests/`   | what runs inside a sandbox, such as the image for the model's code, outside the workspace |
| `testing/`  | private packages that only tests import                                                   |
| `verify/`   | the verify CLI, which starts nixie and checks a change in it as the user would            |
| `preview/`  | the throwaway test build of one pull request, outside the workspace                       |
| `scripts/`  | repo tooling, such as the boundary checks, outside the workspace                          |

## Packages

Find what each package may import under [Edges](#edges).

A subpath beside `.` is an entry other packages import for one purpose. `./test-utils` holds test
helpers, which only tests and other test helpers may import. `./guest-main` is the entry that runs
inside a sandbox.

<!-- generated:packages -->

| Package                      | Kind         | Holds                                                                                                                                                                  | Subpaths beside `.`                            |
| ---------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `modules/agent`              | core         | the agent: the model loop that runs each thread, the tool sets a model works through with the words of their results, and the contracts that a distribution implements | `./test-utils`                                 |
| `modules/devices`            | core         | the devices service: signed-in devices, their sessions, the codes that sign one in, and the passkeys whose tap proves that you are there                               | `./test-utils`                                 |
| `modules/events`             | core         | the event log: sealed events, erasure, projections, short IDs and derived attachments                                                                                  | `./test-utils`                                 |
| `modules/files`              | core         | the files service: files that features save, uploads and hand to threads, sealed wherever their bytes are stored                                                       | `./test-utils`                                 |
| `modules/http-surface`       | core         | the web server: answers each request on the capability of the session that sent it, and feeds its pages what happens live                                              |                                                |
| `modules/kernel`             | core         | runs operations under the user's policy: actions, keyed repeats, questions, sends and the feature kit                                                                  | `./test-utils`                                 |
| `modules/sandboxes`          | core         | the sandboxes service: sandboxes that features open, persistent or disposable, and the clean-up of what nobody holds                                                   | `./test-utils`                                 |
| `modules/search`             | core         | the search service: keyword and vector search over the event kinds that features declare, held in memory and fed by the event log                                      | `./test-utils`                                 |
| `modules/secrets`            | core         | the secrets service: keeps each feature's secret values, hands out sealed secrets, renews sign-ins, and scrubs every known value                                       | `./test-utils`                                 |
| `modules/settings`           | core         | a feature's own settings with a schema, defaults and an audit line per change                                                                                          |                                                |
| `modules/storage`            | core         | the one writer over SQLite through Kysely: transactions, savepoints, commit hooks, per-owner tables and migrations                                                     | `./test-utils`                                 |
| `modules/threads`            | core         | the threads service: threads that features deliver typed messages to, and the steps of whatever runs them                                                              | `./test-utils`                                 |
| `modules/timers`             | core         | the timers service: times that call a feature back when they come due, once or on a schedule                                                                           | `./test-utils`                                 |
| `modules/tool-surface`       | core         | the regular tools: the tool set that gives a model each operation as a tool, with a search for the ones that wait                                                      |                                                |
| `modules/versions`           | core         | versioned items inside one feature's own tables: write, edit, retire, restore, flags, undo and history                                                                 | `./test-utils`                                 |
| `modules/agents`             | feature      | the agents the user has, each with its own actor, settings and approved tools                                                                                          |                                                |
| `modules/calls`              | feature      | calls: the user talks with the assistant out loud from a browser, the assistant can ring, and a summary follows                                                        |                                                |
| `modules/code`               | feature      | the code the model runs in a sandbox                                                                                                                                   | `./test-utils`                                 |
| `modules/coding`             | feature      | coding sessions in the outside service the user connects: what nixie starts or joins there, what each one says, and who hears it                                       | `./test-utils`                                 |
| `modules/computer`           | feature      | the assistant's desktop: its browser, its screen, its commands and files, the live view and the take-over                                                              | `./test-utils`                                 |
| `modules/conversation`       | feature      | the local conversation and its delivered messages                                                                                                                      |                                                |
| `modules/google`             | feature      | the user's Google accounts: the sign-ins, which account an action uses, which of them stopped working, and the tools for Gmail, Google Calendar and Google Drive       | `./test-utils`, `./test-utils/stand-in-google` |
| `modules/health`             | feature      | whether each part of nixie works: one report and the open platform issues, built from the checks that packages give, which run in the background                       |                                                |
| `modules/images`             | feature      | the pictures that the model draws, edits and imports, in one library that every thread shares                                                                          |                                                |
| `modules/instructions`       | feature      | the user's persona and prompt overrides, and the prompts built from them                                                                                               |                                                |
| `modules/log-export`         | feature      | the export of the whole event log to one file, with each text opened and every secret left out                                                                         |                                                |
| `modules/mail`               | feature      | the assistant's own mailbox: the mail that arrives, the mail it sends once, and waits for mail                                                                         |                                                |
| `modules/mcp`                | feature      | the MCP servers the user connects, each a feature whose tools are nixie's actions                                                                                      | `./test-utils`                                 |
| `modules/memory`             | feature      | what the assistant remembers, and the context it reads from it                                                                                                         | `./test-utils`                                 |
| `modules/models`             | feature      | accounts, permissions, model catalogues, choices and prices for inference                                                                                              |                                                |
| `modules/moments`            | feature      | the stretches of a conversation that the assistant keeps under a title, with a note and reflections                                                                    |                                                |
| `modules/notebook`           | feature      | the assistant's notebook: notes, checklists, versions, links and forgetting                                                                                            |                                                |
| `modules/notifications`      | feature      | notifications that send waiting cards' questions and assistant messages to each browser where the user has turned on notices                                           | `./test-utils`                                 |
| `modules/places`             | feature      | the sites, addresses and numbers you know or block, and the lists of them that rules name                                                                              |                                                |
| `modules/recordings`         | feature      | asks questions about audio files with the selected listening model                                                                                                     |                                                |
| `modules/rules`              | feature      | the user's rules as versioned items, and the policy built from them, with CEL conditions                                                                               |                                                |
| `modules/screens`            | feature      | the wall screens: what each one shows, the widgets the assistant writes for them with their files and revisions, and the taps that come back                           | `./test-utils`                                 |
| `modules/script-surface`     | feature      | scripts that a model writes against nixie's operations, and the tool set that starts, reads and stops one                                                              |                                                |
| `modules/skills`             | feature      | the skills the model reads, the user's and its own, and the gate that shows one before a tool it covers                                                                |                                                |
| `modules/spending`           | feature      | what each model and each tool that costs money for every use has cost                                                                                                  |                                                |
| `modules/texts`              | feature      | the assistant's own phone number: the texts it sends, the ones that arrive, and waits for one                                                                          |                                                |
| `modules/time`               | feature      | the time now, and the triggers that fire at one time or on a schedule                                                                                                  |                                                |
| `modules/vault`              | feature      | your passwords and cards, how nixie signs in, signs up and changes a password with them, and the passkey locks on the ones that matter most                            | `./test-utils`                                 |
| `modules/wallet`             | feature      | how nixie pays at a checkout with one of your cards, and what it bought                                                                                                |                                                |
| `modules/web-pages`          | feature      | web search and pages: what the assistant finds, reads and follows links on                                                                                             |                                                |
| `modules/working-line`       | feature      | the working line: one short phrase about what the assistant is doing now, which a small model writes while a long turn goes on and somebody watches                    |                                                |
| `libs/computer-wire`         | lib          | what nixie and the program on the assistant's desktop say to each other: requests, replies, questions and the screen's bytes                                           |                                                |
| `libs/contract`              | lib          | the oRPC contract of nixie's API, and the link every client calls it with                                                                                              | `./host`                                       |
| `libs/design-system`         | lib          | the look that web clients share: components, style functions, design tokens and the Panda preset                                                                       | `./css`, `./panda`                             |
| `libs/environment`           | lib          | a distribution's settings from the environment, with a refusal for each value it can't read and a list of the names it doesn't know                                    |                                                |
| `libs/logger`                | lib          | the one log: a JSON line for each event, with no message of an error, known secrets cut, and the errors that the runtime would print                                   |                                                |
| `libs/mail-text`             | lib          | reads a raw mail, whose every byte a stranger may have written, and writes one                                                                                         | `./test-utils`                                 |
| `libs/page-text`             | lib          | what a page reader gives: a page's text, with a mark where each link ends                                                                                              |                                                |
| `libs/place-form`            | lib          | the one form of a host, an address and a phone number that nixie compares                                                                                              |                                                |
| `libs/sandbox`               | lib          | what sandbox runtimes share: commands, streams and files in a guest, and the contract each runtime fills                                                               | `./test-utils`                                 |
| `libs/screen-page`           | lib          | what a page that draws a screen shares with the server behind it: the messages between them, the limits, and the check of a value against its schema                   |                                                |
| `libs/script-replay`         | lib          | runs a script from its start against what it already heard, and says what it wants next                                                                                | `./pick-used-functions`, `./test-utils`        |
| `libs/text-edit`             | lib          | applies one edit to a text: a new text, changes to its passages, or an addition at its end; and finds a character that hides text                                      |                                                |
| `libs/wire`                  | lib          | the frames that carry a guest's requests                                                                                                                               |                                                |
| `adapters/coding-atc`        | adapter      | coding sessions through an atc gateway                                                                                                                                 | `./test-utils`                                 |
| `adapters/computer-guest`    | adapter      | the program that runs the assistant's desktop in its sandbox: the browser, the screen, the terminal and the files                                                      |                                                |
| `adapters/draw-chromium`     | adapter      | the program that draws a screen in Chromium and unpacks a package, inside a sandbox with no network                                                                    |                                                |
| `adapters/encoder-onnx`      | adapter      | the text encoder on the ONNX runtime                                                                                                                                   |                                                |
| `adapters/image-openai`      | adapter      | draws and edits pictures with OpenAI's images API                                                                                                                      |                                                |
| `adapters/image-venice`      | adapter      | draws and edits pictures with Venice's images API                                                                                                                      |                                                |
| `adapters/inference-gemini`  | adapter      | draws pictures and answers questions about recordings through the Gemini API                                                                                           | `./test-utils`                                 |
| `adapters/local-server`      | adapter      | the listener on this machine: the web server's port, the web client's files, and the socket for host commands                                                          |                                                |
| `adapters/mailhost-fastmail` | adapter      | one mailbox at Fastmail, over JMAP                                                                                                                                     | `./test-utils`                                 |
| `adapters/model-provider`    | adapter      | the model APIs, the program that calls them from a sandbox, and the one place each credential may go                                                                   | `./test-utils`, `./guest-main`                 |
| `adapters/network`           | adapter      | the one way out: checks every address a host resolves to, and connects to the one it checked, for nixie and for a sandbox on the public web                            | `./test-utils`                                 |
| `adapters/page-reader`       | adapter      | the program that takes a page's text and links out of its HTML, in a sandbox                                                                                           | `./test-utils`, `./write-guest`                |
| `adapters/rates-frankfurter` | adapter      | the exchange rates of the newest day, in dollars, from Frankfurter                                                                                                     |                                                |
| `adapters/sandbox-docker`    | adapter      | sandboxes in Docker containers, for tests on a host without impd                                                                                                       | `./test-utils`                                 |
| `adapters/sandbox-imp`       | adapter      | sandboxes on impd                                                                                                                                                      | `./test-utils`                                 |
| `adapters/script-process`    | adapter      | the program that replays scripts in a sandbox, each replay in a new process                                                                                            | `./test-utils`, `./write-guest`                |
| `adapters/search-kagi`       | adapter      | web search through Kagi                                                                                                                                                |                                                |
| `adapters/solver-capsolver`  | adapter      | the answers to a page that asks for proof of a person, bought from CapSolver                                                                                           |                                                |
| `adapters/speech-xai`        | adapter      | the speech service that a call talks through                                                                                                                           | `./test-utils`                                 |
| `adapters/store-sqlite`      | adapter      | nixie's data folder: the SQLite store, its writer lock and root key, backups, restores, the files folder and the heartbeat                                             | `./test-utils`                                 |
| `adapters/texts-twilio`      | adapter      | the texts of a phone number at Twilio, over its Messages API                                                                                                           | `./test-utils`                                 |
| `apps/web`                   | client       | the web client, which speaks to nixie only through the contract                                                                                                        | `./modules`                                    |
| `apps/nixie`                 | distribution | the standard distribution, which wires every feature, and the `nixie` bin                                                                                              |                                                |
| `apps/small`                 | distribution | a second, smaller distribution with a policy of its own, which proves that the packages serve more than one distribution                                               |                                                |
| `deploy/pulumi-k8s`          | deployment   | the Pulumi component that runs nixie on Kubernetes                                                                                                                     |                                                |
| `testing/distribution`       | testing      | starts features in a test beside every core service they can use, for real, with fakes for what is outside nixie                                                       |                                                |
| `verify`                     | verify       | the verify CLI, which drives a running nixie as its user would and records what it checked                                                                             |                                                |

<!-- end generated:packages -->

## Edges

The edges of the `zgeoff/import-zones` rule in [`.oxlintrc.json`](../../.oxlintrc.json) say which
package may import which, and `bun run lint` checks every import against them, type-only imports and
tests included.

<!-- generated:edges -->

| Edge            | Files in                                                                                 | May import                                   |
| --------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------- |
| `lib`           | `libs/`                                                                                  | lib                                          |
| `client`        | `apps/web`                                                                               | lib                                          |
| `testing`       | `testing/*`                                                                              | core, lib, sqlite-store                      |
| `module`        | `modules/`                                                                               | core, lib, testing                           |
| `storage`       | `modules/storage`                                                                        | lib                                          |
| `events`        | `modules/events`                                                                         | storage, lib                                 |
| `kernel`        | `modules/kernel`                                                                         | events, storage, lib                         |
| `core-service`  | `modules/{devices,files,http-surface,sandboxes,search,secrets,settings,timers,versions}` | kernel, events, storage, lib                 |
| `threads`       | `modules/threads`                                                                        | kernel, events, storage, search, lib         |
| `threads-tests` | `modules/threads`                                                                        | kernel, events, storage, search, timers, lib |
| `agent`         | `modules/agent`                                                                          | kernel, events, storage, threads, lib        |
| `tool-surface`  | `modules/tool-surface`                                                                   | kernel, threads, agent, lib                  |
| `adapter`       | `adapters/`                                                                              | core, lib                                    |
| `distribution`  | `apps/{nixie,small}`                                                                     | module, lib, adapter                         |
| `web-entry`     | `apps/nixie/web/`                                                                        | client, lib                                  |
| `verify`        | `verify`                                                                                 | core, lib, adapter, verify, stand-in-google  |
| `deployment`    | `deploy/`                                                                                | deployment                                   |

<!-- end generated:edges -->

The table leaves out the edges that only refuse an import. Two of them split product packages:
`script-surface` never imports `tool-surface`, because a distribution chooses its tool sets, and
only `adapters/script-process` imports `script-check`.

A file must pass every edge that covers it, so a core package passes `module` and its own tighter
edge. Each edge in the table lets a package import its own files. Each name under "May import" is a
zone, a named set of folders: `core` holds the packages of the kind core, `module` holds every
package under `modules/`, `distribution` holds `apps/nixie` and `apps/small`, and each other zone
holds the package or folder it is named for. The `threads` edge leaves out tests and test helpers,
which `threads-tests` covers. The `distribution` edge excludes only `apps/nixie/web/`, which
`web-entry` covers. The `distribution` edge applies to `apps/small/web/`. The entry in
`apps/nixie/web/` starts the web client with nixie's pages.

Each folder gives its packages one kind: a package under `libs/` is a lib, under `adapters/` an
adapter, under `modules/` a feature, and under `apps/` a distribution. `verify/` is one package with
a kind of its own, and each package under `testing/` is of the kind testing. A testing package
imports only core packages, libs and `adapters/store-sqlite`, which holds the keyword index that
core search runs on. It names no feature, and only tests import it.

A package has another kind only when
[`reserved-kinds.ts`](../../scripts/boundaries/reserved-kinds.ts) names it: the kernel, the core
tier and the agent layer are core, and web is a client. A new feature needs no change to the lint
config. A new core package needs an entry in that file, and a place in the `core` zone and in one of
the tighter zones. A new app needs a place in the `distribution` or `client` zone, and a new client
needs an entry in `reserved-kinds.ts` too.

A feature never depends on another feature or an adapter, so a distribution can leave any feature
out: a feature declares each port it needs, and the distribution wires an implementation in. The
verify CLI checks nixie from outside and starts it by its path. The local harness imports the Google
stand-in from the feature's test utilities.

## Checks

CI runs every one of these checks from the repo root on each pull request. Before you run one
yourself, see which to leave to CI under "Toolchain" in [AGENTS.md](../../AGENTS.md).

`bun run boundaries` refuses:

- an import of a package the importer doesn't list;
- a relative import that leaves its package;
- a package named unlike its folder, a wildcard export, or a package with no `description`;
- a workspace in `bun.lock` whose folder is gone, which `bun install --frozen-lockfile` lets
  through;
- a name that a kernel entry exports and no product code uses. A use in a test or a test helper
  counts only for the names of `./test-utils`, so a type that only other packages' tests use goes
  there. [`collect-public-name-faults.ts`](../../scripts/boundaries/collect-public-name-faults.ts)
  lists the names that stay, each with its reason;
- a member of a type that a module or a lib makes public, when no product code reads it or none sets
  it. Code that only passes the member on under its own name counts as neither. The check goes by
  the member's name alone, so it misses a member whose name is in use on another type.
  [`collect-member-faults.ts`](../../scripts/boundaries/collect-member-faults.ts) lists the members
  that stay, each with its reason;
- an `export *` in a kernel entry;
- a list of the kernel's public names,
  [`modules/kernel/public-names.txt`](../../modules/kernel/public-names.txt), that differs from what
  `bun run public-names` writes. The list holds each name that a kernel entry exports and the
  members of the types those names reach, one to a line, so that a pull request shows every new one.
  For a zod schema, the list holds the keys written in the chain of calls on `z`, such as
  `field.trigger.match`. It leaves out the keys of a named schema that a call takes or starts from,
  as in `z.array(line)` or `line.optional()`, and the keys that only a function in the chain gives.

`bun run typecheck` refuses an import of a path that a package's `exports` map doesn't list.

`bun run lint` refuses:

- an import that an [edge](#edges) bans, a relative import of another package's source, and a file
  whose package is in no zone;
- `bun:sqlite` outside the SQLite store and storage's test helper, and the Kysely SQLite dialect
  outside the first two;
- `node:crypto` and `crypto.subtle` outside the event log, the vault's lock cipher in its module and
  in the web client, the web push cipher in `modules/notifications`, and the files of the secrets
  service that seal a value or make one;
- `@heynixie/store-sqlite` outside apps and the adapter itself;
- the ONNX runtime and its tokenizer outside `adapters/encoder-onnx`, imp's client outside
  `adapters/sandbox-imp`, atc's client outside `adapters/coding-atc`, the provider package outside
  `adapters/model-provider/src/guest/`, and the CEL library outside `modules/rules`;
- an import of a `test-utils` file, or of another package's `./test-utils` subpath, from any file
  but a test or another test helper;
- I/O, the clock and `process` in `modules/` and `libs/`, and the clock, `fetch` and a subprocess in
  `apps/` outside an entry point;
- a module-level `let`, `var`, `Map` or `Set`, or a `*-schema.ts` file, in a lib's product code;
- a string that is another package's operation, event kind or subject type, such as
  `'notebook.note'`, or the start of its event kinds, such as `'notebook.'`, in product code whose
  `package.json` doesn't list that package under `dependencies`. The rule, `nixie/declared-names`,
  reads the names from the code of the packages under `modules/`. A name inside a longer text
  passes, and so does a feature's bare name, such as `'notebook'`, so check for that in review;
- a control that a feature of the web client draws itself, such as a `<button>`, and a coloured
  stripe down a left edge in the web client or the design system. The rule,
  `nixie/use-shared-parts`, names the [shared part](#adding-a-shared-part) to use instead. It allows
  an `<input>` that picks a file.

The web client is one package, so for `nixie/declared-names` each folder under
`apps/web/src/features/` stands for the package of the same name under `modules/`, and takes its
dependencies. Every file of the client may name what the core packages declare. The rule also
refuses a link to a page that another folder under `features/` declares. The rule leaves out the
distributions and `verify/`, which wire or drive a whole nixie.

Find each exception to a lint rule, with its reason and the change that removes it, in the lint
config for a whole file, or in a disable comment above a single line.

`bun run check:name-leaks` refuses:

- the folder name of a feature package in the `src/` of a core package or a package under
  `testing/`;
- the key of a service, such as `timers` or `search`, in any core package other than the one that
  owns that service. [Record 0077](../decisions/0077-no-bridge-packages.md) says why a service is
  the kernel's one plug-in point.

The check allows the exceptions in
[`pick-name-leaks.ts`](../../scripts/boundaries/pick-name-leaks.ts), each with its reason. For
example, the kernel may write `time`, because a time is a kind of field there.

`bun run test` refuses:

- a package map in this doc that differs from what `bun run package-map` writes;
- an API contract that differs from
  [`libs/contract/contract-snapshot.json`](../../libs/contract/contract-snapshot.json), or a host
  socket contract that differs from
  [`libs/contract/src/host/host-contract-snapshot.json`](../../libs/contract/src/host/host-contract-snapshot.json).
  Run `bun run contract:snapshot`, and review the diff for a break;
- a change to the edges that lets through an import that
  [`import-edges.test.ts`](../../import-edges.test.ts) lists as refused;
- a `core` zone that differs from the core packages in `reserved-kinds.ts`;
- a part that `libs/design-system/` exports and no section of its gallery shows.

## Adding a shared part

The design system in `libs/design-system/` draws each control and layout that the web client's
screens share, so that every screen looks and works alike. When a part lacks something a screen
needs, extend that part. The [lint check](#checks) refuses a feature that draws its own.

1. Put a new part in a folder of its own under `libs/design-system/src/`, and export it from
   `src/index.ts`.
2. Show it in a section, a file in `libs/design-system/gallery/sections/`.
3. Run `bun run --cwd libs/design-system gallery`, which serves a page that shows every part in the
   light and dark themes.

## Removing a feature

A store that ran a feature keeps the feature's tables and events after you remove it, and nixie
starts on that store with no warning.

1. Delete the folder, `modules/<feature>/`.
2. Remove the feature from each distribution that wires it.
3. Run `bun install`, which drops the deleted workspaces from `bun.lock`, and commit `bun.lock`.
4. Run `bun run package-map`, and commit this doc.
5. Run `bun run boundaries`: it fails while `bun.lock` names a deleted workspace.
