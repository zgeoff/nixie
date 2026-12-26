# Code layout

nixie is one Bun workspace. Every package is private and takes the name `@heynixie/<folder>`, and a
package under `testing/` takes `@heynixie/test-<folder>`. Every package is consumed as source
through an `exports` map whose `.` points at `src/index.ts`. To change the package and edge tables
below, edit a package's `package.json` or the edges in [`.oxlintrc.json`](../../.oxlintrc.json),
then run `bun run package-map`, which writes the tables.

## Folders

| Folder       | Holds                                                                                     |
| ------------ | ----------------------------------------------------------------------------------------- |
| `modules/`   | core packages and features, one domain area each, with no I/O                             |
| `libs/`      | code that belongs to no domain, such as the API contract                                  |
| `adapters/`  | one outside system each, such as SQLite or a model API                                    |
| `apps/`      | what a person runs: the standard distribution, a smaller one, and the web client          |
| `guests/`    | what runs inside a sandbox, such as the image for the model's code, outside the workspace |
| `testing/`   | private packages that only tests import                                                   |
| `migration/` | the offline import from v1; removing it as the steps below say leaves a working build     |
| `verify/`    | the verify CLI, which starts nixie and checks a change in it as the user would            |
| `preview/`   | the throwaway test build of one pull request, outside the workspace                       |
| `scripts/`   | repo tooling, such as the boundary checks, outside the workspace                          |

## Packages

Find what each package may import under [Edges](#edges).

A subpath beside `.` is an entry other packages import for one purpose. `./test-utils` holds test
helpers, which only tests and other test helpers may import. `./import` holds what the import
extensions in `migration/` call to write a package's records. `./extension` is a migration package's
import extension, and `./guest-main` is the entry that runs inside a sandbox.

<!-- generated:packages -->

| Package                      | Kind         | Holds                                                                                                                                                                  | Subpaths beside `.`                                        |
| ---------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `modules/agent`              | core         | the agent: the model loop that runs each thread, the tool sets a model works through with the words of their results, and the contracts that a distribution implements | `./import`, `./test-utils`                                 |
| `modules/devices`            | core         | the devices service: signed-in devices, their sessions, the codes that sign one in, and the passkeys whose tap proves that you are there                               | `./import`, `./test-utils`                                 |
| `modules/events`             | core         | the event log: sealed events, erasure, projections, short IDs and derived attachments                                                                                  | `./import`, `./test-utils`                                 |
| `modules/files`              | core         | the files service: files that features save, uploads and hand to threads, sealed wherever their bytes are stored                                                       | `./import`, `./test-utils`                                 |
| `modules/http-surface`       | core         | the web server: answers each request on the capability of the session that sent it, and feeds its pages what happens live                                              |                                                            |
| `modules/kernel`             | core         | runs operations under the user's policy: actions, keyed repeats, questions, sends and the feature kit                                                                  | `./import`, `./test-utils`                                 |
| `modules/sandboxes`          | core         | the sandboxes service: sandboxes that features open, persistent or disposable, and the clean-up of what nobody holds                                                   | `./test-utils`                                             |
| `modules/search`             | core         | the search service: keyword and vector search over the event kinds that features declare, held in memory and fed by the event log                                      | `./test-utils`                                             |
| `modules/secrets`            | core         | the secrets service: keeps each feature's secret values, hands out sealed secrets, renews sign-ins, and scrubs every known value                                       | `./test-utils`                                             |
| `modules/settings`           | core         | a feature's own settings: a schema, defaults, changes checked against the version read, and an audit line per change                                                   |                                                            |
| `modules/storage`            | core         | the one writer over SQLite through Kysely: transactions, savepoints, commit hooks, per-owner tables and migrations                                                     | `./test-utils`                                             |
| `modules/threads`            | core         | the threads service: threads that features deliver typed messages to, and the steps of whatever runs them                                                              | `./import`, `./test-utils`                                 |
| `modules/timers`             | core         | the timers service: times that call a feature back when they come due, once or on a schedule                                                                           | `./test-utils`                                             |
| `modules/tool-surface`       | core         | the regular tools: the tool set that gives a model each operation as a tool, with a search for the ones that wait                                                      |                                                            |
| `modules/versions`           | core         | versioned items inside one feature's own tables: write, edit, retire, restore, flags, undo and history                                                                 | `./import`                                                 |
| `modules/backups`            | feature      | backups on a schedule and after each forget: which set is due, what became of each one, and whether the newest still opens                                             | `./test-utils`                                             |
| `modules/calls`              | feature      | calls: the user talks with the assistant out loud from a browser, the assistant can ring, and a summary follows                                                        | `./test-utils`                                             |
| `modules/code`               | feature      | the code the model runs in a sandbox                                                                                                                                   | `./import`, `./test-utils`                                 |
| `modules/coding`             | feature      | coding sessions in the outside service the user connects: what nixie starts or joins there, what each one says, and who hears it                                       | `./test-utils`                                             |
| `modules/computer`           | feature      | the assistant's desktop: its browser, its screen, its commands and files, the live view and the take-over                                                              | `./test-utils`                                             |
| `modules/conversation`       | feature      | the local conversation and its delivered messages                                                                                                                      | `./import`, `./test-utils`                                 |
| `modules/google`             | feature      | the user's Google accounts: the sign-ins, which account an action uses, the news of one that breaks, and the tools for Gmail, Google Calendar and Google Drive         | `./import`, `./test-utils`, `./test-utils/stand-in-google` |
| `modules/health`             | feature      | whether each part of nixie works: one report in memory, built from the checks that packages give, which run in the background                                          |                                                            |
| `modules/images`             | feature      | the pictures that the model draws, edits and imports, in one library that every thread shares                                                                          | `./import`                                                 |
| `modules/instructions`       | feature      | the user's persona and prompt overrides, and the prompts built from them                                                                                               | `./import`                                                 |
| `modules/log-export`         | feature      | the export of the whole event log to one file, with each text opened and every secret left out                                                                         |                                                            |
| `modules/mail`               | feature      | the assistant's own mailbox: the mail that arrives, the mail it sends once, and waits for mail                                                                         | `./test-utils`                                             |
| `modules/mcp`                | feature      | the MCP servers the user connects, each a feature whose tools are nixie's actions                                                                                      | `./import`, `./test-utils`                                 |
| `modules/memory`             | feature      | what the assistant remembers, and the context it reads from it                                                                                                         | `./test-utils`                                             |
| `modules/models`             | feature      | the providers the user connects, and the model that the conversation, tasks and small requests run on                                                                  |                                                            |
| `modules/moments`            | feature      | the stretches of a conversation that the assistant keeps under a title, with a note and reflections                                                                    | `./import`                                                 |
| `modules/notebook`           | feature      | the assistant's notebook: notes, checklists, versions, links, privacy and forgetting                                                                                   | `./import`                                                 |
| `modules/notifications`      | feature      | notifications, which tell each browser that you turned on how many things wait, and never what they are                                                                | `./test-utils`                                             |
| `modules/places`             | feature      | the sites, addresses and numbers you know or block, and the lists of them that rules name                                                                              |                                                            |
| `modules/recordings`         | feature      | questions about a recording: a second model listens to the file and answers, with the user's key                                                                       |                                                            |
| `modules/reminders`          | feature      | reminders, which use a timer and deliver to a conversation                                                                                                             |                                                            |
| `modules/rules`              | feature      | the user's rules as versioned items, and the policy built from them, with CEL conditions                                                                               |                                                            |
| `modules/screens`            | feature      | the wall screens: what each one shows, the widgets the assistant writes for them with their files and revisions, and the taps that come back                           | `./import`, `./test-utils`                                 |
| `modules/script-surface`     | feature      | scripts that a model writes against nixie's operations, and the tool set that starts, reads and stops one                                                              |                                                            |
| `modules/skills`             | feature      | the skills the model reads, the user's and its own, and the gate that shows one before a tool it covers                                                                | `./import`                                                 |
| `modules/spending`           | feature      | what each model and each tool that costs money for every use has cost                                                                                                  |                                                            |
| `modules/tasks`              | feature      | tasks: an ongoing one works on one thread, a one-off on a thread for each run, with its waits and what it may do                                                       |                                                            |
| `modules/texts`              | feature      | the assistant's own phone number: the texts it sends, the ones that arrive, and waits for one                                                                          |                                                            |
| `modules/time`               | feature      | the time now, and the triggers that fire at one time or on a schedule                                                                                                  |                                                            |
| `modules/vault`              | feature      | your passwords and cards, how nixie signs in, signs up and changes a password with them, and the passkey locks on the ones that matter most                            | `./import`, `./test-utils`                                 |
| `modules/wallet`             | feature      | how nixie pays at a checkout with one of your cards, and what it bought                                                                                                | `./import`                                                 |
| `modules/web-pages`          | feature      | web search and pages: what the assistant finds, reads and follows links on                                                                                             |                                                            |
| `modules/working-line`       | feature      | the working line: one short phrase about what the assistant is doing now, which a small model writes while a long turn goes on and somebody watches                    |                                                            |
| `libs/backup-set`            | lib          | the backup sets that nixie and the backup job share: their file names, what each file holds, and which keys fit which data                                             | `./test-utils`                                             |
| `libs/computer-wire`         | lib          | what nixie and the program on the assistant's desktop say to each other: requests, replies, questions and the screen's bytes                                           |                                                            |
| `libs/contract`              | lib          | the oRPC contract of nixie's API, and the link every client calls it with                                                                                              | `./host`, `./test-utils`                                   |
| `libs/environment`           | lib          | a distribution's settings from the environment, with a refusal for each value it can't read and a list of the names it doesn't know                                    |                                                            |
| `libs/logger`                | lib          | the one log: a JSON line for each event, with no message of an error, known secrets cut, and the errors that the runtime would print                                   |                                                            |
| `libs/mail-text`             | lib          | reads a raw mail, whose every byte a stranger may have written, and writes one                                                                                         | `./test-utils`                                             |
| `libs/page-text`             | lib          | what a page reader gives: a page's text, with a mark where each link ends                                                                                              |                                                            |
| `libs/place-form`            | lib          | the one form of a host, an address and a phone number that nixie compares                                                                                              |                                                            |
| `libs/sandbox`               | lib          | what sandbox runtimes share: commands, streams and files in a guest, and the contract each runtime fills                                                               | `./test-utils`                                             |
| `libs/screen-page`           | lib          | what a page that draws a screen shares with the server behind it: the messages between them, the limits, and the check of a value against its schema                   |                                                            |
| `libs/script-replay`         | lib          | runs a script from its start against what it already heard, and says what it wants next                                                                                | `./pick-used-functions`, `./test-utils`                    |
| `libs/text-edit`             | lib          | applies one edit to a text: a new text, changes to its passages, or an addition at its end; and finds a character that hides text                                      |                                                            |
| `libs/wire`                  | lib          | the frames that carry a guest's requests                                                                                                                               |                                                            |
| `adapters/coding-atc`        | adapter      | coding sessions through an atc gateway                                                                                                                                 | `./test-utils`                                             |
| `adapters/computer-guest`    | adapter      | the program that runs the assistant's desktop in its sandbox: the browser, the screen, the terminal and the files                                                      |                                                            |
| `adapters/draw-chromium`     | adapter      | the program that draws a screen in Chromium and unpacks a package, inside a sandbox with no network                                                                    |                                                            |
| `adapters/encoder-onnx`      | adapter      | the text encoder on the ONNX runtime                                                                                                                                   |                                                            |
| `adapters/image-gemini`      | adapter      | draws and edits pictures with Google's Gemini API                                                                                                                      |                                                            |
| `adapters/image-openai`      | adapter      | draws and edits pictures with OpenAI's images API                                                                                                                      |                                                            |
| `adapters/listener-gemini`   | adapter      | asks Gemini about a recording, with the user's key, and deletes a file it had to upload                                                                                | `./test-utils`                                             |
| `adapters/local-server`      | adapter      | the listener on this machine: the web server's port, the web client's files, and the socket for host commands                                                          |                                                            |
| `adapters/mailhost-fastmail` | adapter      | one mailbox at Fastmail, over JMAP                                                                                                                                     | `./test-utils`                                             |
| `adapters/model-provider`    | adapter      | the model APIs, the program that calls them from a sandbox, and the one place each credential may go                                                                   | `./test-utils`, `./guest-main`                             |
| `adapters/network`           | adapter      | the one way out: checks every address a host resolves to, and connects to the one it checked, for nixie and for a sandbox on the public web                            | `./test-utils`                                             |
| `adapters/page-reader`       | adapter      | the program that takes a page's text and links out of its HTML, in a sandbox                                                                                           | `./test-utils`, `./write-guest`                            |
| `adapters/rates-frankfurter` | adapter      | the exchange rates of the newest day, in dollars, from Frankfurter                                                                                                     |                                                            |
| `adapters/sandbox-docker`    | adapter      | sandboxes in Docker containers, for tests on a host without impd                                                                                                       | `./test-utils`                                             |
| `adapters/sandbox-imp`       | adapter      | sandboxes on impd                                                                                                                                                      | `./test-utils`                                             |
| `adapters/script-process`    | adapter      | the program that replays scripts in a sandbox, each replay in a new process                                                                                            | `./test-utils`, `./write-guest`                            |
| `adapters/search-kagi`       | adapter      | web search through Kagi                                                                                                                                                |                                                            |
| `adapters/solver-capsolver`  | adapter      | the answers to a page that asks for proof of a person, bought from CapSolver                                                                                           |                                                            |
| `adapters/speech-xai`        | adapter      | the speech service that a call talks through                                                                                                                           | `./test-utils`                                             |
| `adapters/store-sqlite`      | adapter      | nixie's data folder: the SQLite store, its writer lock and root key, backups, restores, the files folder and the heartbeat                                             | `./test-utils`                                             |
| `adapters/texts-twilio`      | adapter      | the texts of a phone number at Twilio, over its Messages API                                                                                                           | `./test-utils`                                             |
| `apps/web`                   | client       | the web client, which speaks to nixie only through the contract                                                                                                        | `./modules`                                                |
| `apps/backup-job`            | distribution | the `nixie-backup` bin, a program apart from nixie that encrypts the staged backups, ships them to storage and fetches them back                                       |                                                            |
| `apps/nixie`                 | distribution | the standard distribution, which wires every feature, and the `nixie` bin                                                                                              | `./test-utils`                                             |
| `apps/small`                 | distribution | a second, smaller distribution with a policy of its own, which proves that the packages serve more than one distribution                                               |                                                            |
| `migration/v1-calls`         | migration    | the import extension for v1's voice settings and its do not disturb switch                                                                                             | `./test-utils`                                             |
| `migration/v1-cli`           | migration    | the `nixie-v1-import` bin                                                                                                                                              |                                                            |
| `migration/v1-code`          | migration    | the import extension for v1's code files and their sends                                                                                                               | `./test-utils`                                             |
| `migration/v1-coding`        | migration    | the import extension for v1's coding sessions                                                                                                                          |                                                            |
| `migration/v1-comparison`    | migration    | the transcript comparison: v1's recorded half, the list of expected differences, and the commands that check v2 against them and record v1 again                       |                                                            |
| `migration/v1-conversation`  | migration    | the import extension for v1's conversation                                                                                                                             |                                                            |
| `migration/v1-definitions`   | migration    | the import extension for v1's definitions: written skills, and the user's persona, prompt overrides and skills                                                         |                                                            |
| `migration/v1-devices`       | migration    | the import extension for v1's passkeys                                                                                                                                 | `./test-utils`                                             |
| `migration/v1-google`        | migration    | the import extension for v1's connected Google accounts                                                                                                                | `./test-utils`                                             |
| `migration/v1-images`        | migration    | the import extension for v1's image library                                                                                                                            | `./test-utils`                                             |
| `migration/v1-import`        | migration    | the offline reader of a stopped v1 store, and the import into a new store                                                                                              | `./extension`, `./test-utils`                              |
| `migration/v1-loop`          | migration    | the import extension for v1's model loop                                                                                                                               |                                                            |
| `migration/v1-mail`          | migration    | the import extension for the mail that v1's mailbox received and sent                                                                                                  |                                                            |
| `migration/v1-mcp`           | migration    | the import extension for v1's MCP servers                                                                                                                              | `./test-utils`                                             |
| `migration/v1-memory`        | migration    | the import extension for v1's memory                                                                                                                                   | `./test-utils`                                             |
| `migration/v1-models`        | migration    | the import extension for v1's model profiles and roles                                                                                                                 |                                                            |
| `migration/v1-moments`       | migration    | the import extension for v1's moments                                                                                                                                  | `./test-utils`                                             |
| `migration/v1-notebook`      | migration    | the import extension for v1's notebook                                                                                                                                 |                                                            |
| `migration/v1-places`        | migration    | the import extension for v1's places and the places you blocked                                                                                                        |                                                            |
| `migration/v1-reminders`     | migration    | the import extension for v1's reminders                                                                                                                                | `./test-utils`                                             |
| `migration/v1-rules`         | migration    | the import extension for v1's rules                                                                                                                                    | `./test-utils`                                             |
| `migration/v1-screens`       | migration    | the import extension for v1's widgets and their packages                                                                                                               | `./test-utils`                                             |
| `migration/v1-spending`      | migration    | the import extension that names v1's budgets and its limits on searches and turns as dropped                                                                           | `./test-utils`                                             |
| `migration/v1-tasks`         | migration    | the import extension for v1's tasks                                                                                                                                    | `./test-utils`                                             |
| `migration/v1-texts`         | migration    | the import extension for the texts that v1's phone number received                                                                                                     |                                                            |
| `migration/v1-vault`         | migration    | the import extension for v1's passwords, cards and their locks                                                                                                         | `./test-utils`                                             |
| `migration/v1-wallet`        | migration    | the import extension for what v1 bought with your cards                                                                                                                | `./test-utils`                                             |
| `deploy/pulumi-k8s`          | deployment   | the Pulumi component that runs nixie on Kubernetes, with its backups                                                                                                   |                                                            |
| `testing/distribution`       | testing      | starts features in a test beside every core service they can use, for real, with fakes for what is outside nixie                                                       |                                                            |
| `verify`                     | verify       | the verify CLI, which drives a running nixie as its user would and records what it checked                                                                             |                                                            |

<!-- end generated:packages -->

## Edges

The edges of the `zgeoff/import-zones` rule in [`.oxlintrc.json`](../../.oxlintrc.json) say which
package may import which, and `bun run lint` checks every import against them, type-only imports and
tests included.

<!-- generated:edges -->

| Edge            | Files in                                                                                 | May import                                    |
| --------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------- |
| `lib`           | `libs/`                                                                                  | lib                                           |
| `client`        | `apps/web`                                                                               | lib                                           |
| `backup-job`    | `apps/backup-job`                                                                        | lib                                           |
| `testing`       | `testing/*`                                                                              | core, lib, sqlite-store                       |
| `module`        | `modules/`                                                                               | core, lib, testing                            |
| `storage`       | `modules/storage`                                                                        | lib                                           |
| `events`        | `modules/events`                                                                         | storage, lib                                  |
| `kernel`        | `modules/kernel`                                                                         | events, storage, lib                          |
| `core-service`  | `modules/{devices,files,http-surface,sandboxes,search,secrets,settings,timers,versions}` | kernel, events, storage, lib                  |
| `threads`       | `modules/threads`                                                                        | kernel, events, storage, search, lib          |
| `threads-tests` | `modules/threads`                                                                        | kernel, events, storage, search, timers, lib  |
| `agent`         | `modules/agent`                                                                          | kernel, events, storage, threads, lib         |
| `tool-surface`  | `modules/tool-surface`                                                                   | kernel, threads, agent, lib                   |
| `adapter`       | `adapters/`                                                                              | core, lib                                     |
| `distribution`  | `apps/{nixie,small}`                                                                     | module, lib, adapter                          |
| `web-entry`     | `apps/{nixie,small}/web/`                                                                | client, lib                                   |
| `migration`     | `migration/`                                                                             | module, lib, adapter, distribution, migration |
| `verify`        | `verify`                                                                                 | core, lib, adapter, verify, stand-in-google   |
| `deployment`    | `deploy/`                                                                                | deployment                                    |

<!-- end generated:edges -->

The table leaves out the edges that only refuse an import. Two of them split product packages:
`script-surface` never imports `tool-surface`, because a distribution chooses its tool sets, and
only `adapters/script-process` imports `script-check`.

A file must pass every edge that covers it, so a core package passes `module` and its own tighter
edge. Each edge in the table lets a package import its own files. Each name under "May import" is a
zone, a named set of folders: `core` holds the packages of the kind core, `module` holds every
package under `modules/`, `distribution` holds `apps/nixie` and `apps/small`, and each other zone
holds the package or folder it is named for. The `threads` edge leaves out tests and test helpers,
which `threads-tests` covers. The `distribution` edge leaves out a distribution's `web/` folder,
which `web-entry` covers. The entry in that folder starts the web client with the distribution's
pages.

Each folder gives its packages one kind: a package under `libs/` is a lib, under `adapters/` an
adapter, under `modules/` a feature, and under `apps/` a distribution. `verify/` is one package with
a kind of its own, and each package under `testing/` is of the kind testing. A testing package
imports only core packages, libs and `adapters/store-sqlite`, which holds the keyword index that
core search runs on. It names no feature, and only tests import it. A package has another kind only
when [`reserved-kinds.ts`](../../scripts/boundaries/reserved-kinds.ts) names it: the kernel, the
core tier and the agent layer are core, and web is a client. A new feature needs no change to the
lint config. A new core package needs an entry in that file, and a place in the `core` zone and in
one of the tighter zones. A new app needs a place in the `distribution` or `client` zone, and a new
client needs an entry in `reserved-kinds.ts` too.

Only the `migration` edge allows `migration`, so the runtime never reaches the v1 import. A feature
never depends on another feature or an adapter, so a distribution can leave any feature out: a
feature declares each port it needs, and the distribution wires an implementation in. The verify CLI
checks nixie from outside and starts it by its path, so it depends on no feature and no app.

## Checks

Run each check from the repo root. CI runs every one of them on each pull request.

`bun run boundaries` refuses:

- an import of a package the importer doesn't list;
- a relative import that leaves its package;
- a package named unlike its folder, a wildcard export, or a package with no `description`;
- a workspace in `bun.lock` whose folder is gone, which `bun install --frozen-lockfile` lets
  through;
- a name that a kernel entry exports and no product code uses, apart from `allowAll` and
  `AttemptContext`. A use in a test or a test helper counts only for the names of `./test-utils`, so
  a type that only other packages' tests use goes there;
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
- `bun:sqlite` outside the SQLite store, storage's test helper and the v1 reader, and the Kysely
  SQLite dialect outside the first two;
- `node:crypto` and `crypto.subtle` outside the event log, the v1 cipher files, the vault's lock
  cipher in its module and in the web client, the web push cipher in `modules/notifications`, and
  the files of the secrets service that seal a value or make one;
- `@heynixie/store-sqlite` outside apps and migration;
- the ONNX runtime and its tokenizer outside `adapters/encoder-onnx`, imp's client outside
  `adapters/sandbox-imp`, atc's client outside `adapters/coding-atc`, the provider package outside
  `adapters/model-provider/src/guest/`, the CEL library outside `modules/rules`, and `re2js` outside
  the scan in `modules/secrets`;
- an import of a `test-utils` file, or of another package's `./test-utils` subpath, from any file
  but a test or another test helper;
- I/O, the clock and `process` in `modules/` and `libs/`, and the clock, `fetch` and a subprocess in
  `apps/` outside an entry point;
- a module-level `let`, `var`, `Map` or `Set`, or a `*-schema.ts` file, in a lib's product code;
- the word v1 in an identifier, a string or a comment of product code outside `migration/`;
- a string that is another package's operation, event kind or subject type, such as `'tasks.task'`,
  or the start of its event kinds, such as `'tasks.'`, in product code whose `package.json` doesn't
  list that package under `dependencies`. The rule, `nixie/declared-names`, reads the names from the
  code of the packages under `modules/`. A name inside a longer text passes, and so does a feature's
  bare name, such as `'tasks'`, so check for that in review.

The web client is one package, so for `nixie/declared-names` each folder under
`apps/web/src/features/` stands for the package of the same name under `modules/`, and takes its
dependencies. Every file of the client may name what the core packages declare. The rule also
refuses a link to a page that another folder under `features/` declares. The rule leaves out the
distributions, `migration/` and `verify/`, which wire or drive a whole nixie.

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
- a `core` zone that differs from the core packages in `reserved-kinds.ts`.

## Removing a feature or the migration

A store that ran a feature keeps the feature's tables and events after you remove it, and nixie
starts on that store with no warning.

1. Delete the folder, such as `migration/` or `modules/<feature>/`.
2. Remove the feature from each distribution that wires it.
3. Run `bun install`, which drops the deleted workspaces from `bun.lock`, and commit `bun.lock`.
4. Run `bun run package-map`, and commit this doc.
5. Run `bun run boundaries`: it fails while `bun.lock` names a deleted workspace.
