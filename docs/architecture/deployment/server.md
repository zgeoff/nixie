# The server

The nixie server is the composition root: one process that loads the deployment configuration and
the secrets, opens the database as its one writer, and hands each module what it needs from the
others. Modules never import adapters, so the server picks each adapter, such as the imp sandbox
adapter, and passes it to the modules that take its interface. The server starts its parts in a
fixed order behind a health endpoint, reports each part's readiness, and stops by letting the steps
in flight commit. The repo ships it as the nixie image, which runs the release bundle as a non-root
user on a read-only root filesystem. `apps/server` holds the wiring, `modules/ops` holds the health
checks, and `libs/logger` holds the logger, so a module that logs needs none of the health code.

[The database](../core/database.md) covers the writer lock, the epoch and migrations.
[Leases and the restart sweep](../core/leases-and-restart-sweep.md) covers claim pools and the
restart sweep, and [sandboxes](../connectors/sandboxes.md) covers the imp adapter that the server
adds images through.

## Configuration and secrets

nixie reads one YAML file, `/etc/nixie/config.yaml` by default, and refuses to start on a file that
fails its schema. [Deployment configuration](configuration.md) covers what the file holds, its
schema and how it is mounted.

Secrets never appear in the configuration. The configuration holds the path of the secrets file, a
sops file that nixie decrypts at start by running sops in a child process and reading its JSON from
stdout. The plaintext stays in the process's memory: it never touches a tmpfs, an environment
variable or a Compose secret, so neither the container's configuration nor its disk holds it. The
deployment key becomes a non-extractable AES-KW key at once, and the fingerprint key derives from it
as [the credential store](../connectors/credentials.md#fingerprints-and-own-values) describes. A
restart decrypts again, so the restart policy alone brings nixie back after a reboot.

The sandbox manifest fixes the image of each kind of sandbox by digest. The `images` job of
`main.yml` writes it into the nixie image, so the images a release runs are the images it was tested
with. The server names each image after its kind and its digest, so a new release adds its images
beside the old ones and never overwrites a name a running sandbox uses.

## The start sequence

The server refuses a bad configuration, secrets file or sandbox manifest before it opens anything.
It then starts its parts one at a time, in an order derived from what each part declares it needs,
and the health endpoint listens before the slow steps.

```mermaid
flowchart LR
  L["load config,<br>secrets, manifest"] --> W["writer: lock, epoch,<br>copy, migrate"]
  W --> H["health endpoint,<br>API, control socket"]
  H --> S0["first seed,<br>if none in force"]
  S0 --> RP["restore pause,<br>if a restore is pending"] --> R["restart sweep"] --> I["add images"] --> C["conversation imp"] --> M["memory"]
  M --> S["seed"] --> SR["start record"] --> RU["runners claim work"] --> Y["ready"]
```

Every record carries the snapshot hash of the definitions in force
([the definitions](../core/definitions.md)), so on a first start the seed runs before anything else
writes, the restart sweep included. The sweep runs under the new writer epoch and before any runner
starts, so it sees every lease the last process left and settles each one
([the restart sweep](../core/leases-and-restart-sweep.md#the-restart-sweep)). Its sandbox cleanup
destroys every sandbox whose owner no longer runs, and keeps the conversation's sandbox, whose task
never ends, and the memory checker's, which the deployment owns.

The restore pause runs between the first seed and the restart sweep. When the data directory holds
the marker of a finished restore, it writes one `recovery.started` record that lists each task to
check, pauses nixie with the cause `restore`, writes one `recovery.notice` on the conversation's
thread that wakes no step, and then removes the marker. A task is on the list when it was running at
the backup or owns an action with no outcome. The list reads each task's state and open step before
the restart sweep moves a running task or writes an `unknown` outcome, so the list shows the backup
as it was. A start that stops after the pause commits and before the marker goes finds the recovery
already recorded, writes nothing, and removes the marker. Nothing takes a step on the restored data
until a resume ([the pause after a restore](../core/pause.md#the-pause-after-a-restore)).

The server adds to impd each image in the manifest that an enabled part needs, after the restart
sweep. The conversation imp and the sandbox runner start after the images, and the task runners
after both, because a step that creates a sandbox on an image impd lacks would fail. A tool part,
such as the worker or the code tool, starts earlier, because it creates a sandbox only when a call
runs.

The server sends no add for an image that impd holds under its name at the manifest's digest, so a
token that may add no image still starts a release once impd's administrator has added that
release's images. When impd refuses an add, the imp host part stays unready with the name of the
image as its reason, and the retry's log line holds impd's answer, so a token that may not add
images shows in the readiness report at start instead of as a refusal at a sandbox's first use.

The conversation imp starts on its image from the manifest, and the sandbox adapter replaces its
sandbox when the image or the model profile changed. The memory checker starts next on the
conversation image ([the checker](../memory/writes.md#the-checker)), and the memory store starts
behind it. The store starts after the conversation imp, because a forget cleans up the
conversation's sessions through it, and before any runner claims work, so every forget that a crash
left pending completes before a turn can read the item
([forgetting](../memory/store.md#forgetting)). The seed runs after the memory store, so a release's
new definitions apply to the turns it runs. A record of the start follows the seed, so the
conversation hears of the restart
([the events block](../core/conversation-turns.md#the-events-block)). The record holds nixie's
version, the version of the start before it, and what the conversation is given: the names of its
tools and the version of its persona. Because the record follows the seed, it holds the persona this
start applies. Only then do the runners claim work.

The first seed, the restore pause, the restart sweep, adding the images, starting the conversation
imp and the memory store, and writing the start record each wait and run again when they fail, with
a log line per attempt. While impd is down, nixie stays live, the imp host part stays unready and
the status is degraded. While the definitions refuse to seed, the definitions part stays unready and
the status is unready ([health](#health) sorts the parts into tiers). Either way the container
runtime sees why in the readiness report instead of a restart loop. Any other failure in the
sequence logs the error and ends the process, so the container runtime restarts it instead of
leaving it live with no runners. A stop during the sequence ends it at the next step, and waits for
the step in flight before any part closes.

Each part declares the parts it needs, which start before it, and the parts it uses, which it reads
only later, such as the tool endpoint that the sandbox adapter resolves when a guest connects. Parts
that need nothing of each other start in the order the server declares them. A declaration that
names a part no declaration has, or a cycle of needs, stops the start before any part starts, and
the error names the parts. A part that reads a used part before it starts finds it absent: the API
leaves a forget pending until the conversation's session cleanup is ready, and a memory host command
answers that memory has not started.

A start whose database already holds a seed never waits on the definitions. When its seed is
refused, the runners start on the definitions in force, the definitions part stays unready, and the
definitions poll probes again after a short wait instead of a full interval. The wait doubles after
each failed probe or refused seed, up to the interval. A refused seed clears the poll's probe token,
so the next probe seeds whatever revision it finds, the last good one included, and a seed that
applies clears the refusal. A definitions checkout that lands a moment after nixie starts, as a sync
sidecar's first checkout can, therefore seeds within seconds.

## Feature switches

A feature is an optional part of nixie, such as the computer, calls, devices or Google. A feature is
on only when its section is in the deployment config: `computer`, `code`, `google`, `devices`,
`mcp`, `coding`, `search`, `listen`, `images`, `mail` and `phone` switch the feature of the same
name, the `voice` section switches calls, whose feature ID is `voice`, and the `spendStop` section
switches `spend`. A `search` or `listen` section needs a `credential`, an `images` section needs a
`default`, and a `coding` section needs an `atc` block.

A deployment that already has a `voice` section keeps calls on. A deployment with no `mcp` section
turns MCP off, so keep the `mcp` section of a deployment that lists MCP servers when it updates. A
deployment with no `coding` section turns coding off, so keep the `coding` section of a deployment
that runs coding sessions, and move its gateway token from the top-level `atc_token` entry of the
secrets file to the `atc_token` entry of `connector_credentials`. If the
`web_fetch.secret_own_values` list names `atc_token`, replace that name with `connector_credentials`
unless the list already has it: the selector takes only the entry names of the secrets file, nixie
refuses to start on a name it does not know, and a list that names only `atc_token` would scan
nothing once the name is gone. The `connector_credentials` name scans every value of that group, so
the moved token stays in the scan. A feature that is off starts none of its parts, needs none of its
images and offers none of its tools or pages. The code still breaks the rules below in a few places.
Find each one in `apps/server/src/leak/leak-exceptions.ts`, or as a table in
[the ports doc](../ports.md).

- The sandbox host, the conversation, tasks, memory and the notebook, web fetch, policy, the model
  gateway and the event log are core and have no switch.
- A feature's tables exist while it is off, because migrations run for every feature. A migration
  never assumes a provider, such as a column default of `'google'`. Turning a feature off keeps its
  records, and turning it on again finds them as it left them.
- A feature that is off keeps its procedures registered, and the web client shows none of its nav
  entries, routes or banners. A direct visit to one of its routes shows a page that says the feature
  is off in this nixie. The web client reads `nixie.read` after sign-in, and mounts a feature's
  providers, such as `CallProvider`, only when that feature is on.
- Every config in the repo names the features it uses: the Compose recipe, the Kubernetes manifests,
  the Pulumi component's defaults, the preview build, the test build and the e2e fixtures. The test
  build turns every feature on.
- The release notes of a release that adds a switch to a feature that was always on say so, and the
  deployment's config gets the feature's section when it updates.
- A test or a test utility follows the import rule of its package. A test that needs a core module
  and a feature together sits in `apps/server/src/`, beside the source file that wires them, or in
  an app's e2e suite.

- `featureIDs` in `libs/contract` is the one list of features. Derive every union and schema that
  names a feature from it.
- `listFeaturesOn` in `apps/server` works out the list of features that are on from the config. The
  part plan and `nixie.read` use that list, and `nixie.read` reports it to the web client. The
  functions that fill the lists below do not call it. Each one that depends on a feature tests that
  its own feature's config section is there, as `listFeaturesOn` does.
- Set `feature` on a part declaration to the feature it belongs to, and `requires` to the other
  features whose parts it needs. The part plan leaves out each part whose feature is off, and the
  images of that part. `parts.find` answers null for a part left out, so list a feature part in a
  core part's `uses`, never its `needs`. The plan fails at config load, with a message that names
  each feature involved, when:
  - a part requires a feature that is off;
  - a feature part lists another feature's part in `needs` without that feature in its `requires`;
  - a core part lists a feature part in `needs`.
- A procedure of a feature that is off answers `FEATURE_OFF`, a typed error. `requireFeature` in
  `modules/api` is the one guard that throws it.
- Two checks keep each feature out of the core:
  - `chex name-leaks`, which `bun run check:name-leaks` runs and each pull request's CI runs, fails
    when a core module or the contract holds a feature ID or the name of an adapter's outside
    service, as an identifier or a string literal. `chex.config.ts` at the repo root names the
    folders it reads, the names it bans and the exceptions it allows. chex parses each file with
    oxc-parser, so comments, regex literals and JSX text never count. A private field such as
    `#twilio` counts as an identifier. A string that is the left operand of `in` or the key of an
    indexed access is not a hit. chex reads only the files git tracks, so `git add` a new file
    before you run the check locally. An adapter's service is the last word of its folder name, such
    as `github` from `definitions-repo-github`. The config takes 2 services from an override
    instead: `gpt-live` for `speech-gpt-live`, and `model-gateway` for `spend-model-gateway`,
    because the model gateway is core.
  - The tests in `apps/server/src/leak/` fail when a module that is not tagged `feature` depends on
    one that is, when a name exception sits outside a core package, and when an owned path, with any
    `..` resolved, sits outside the `src` folder of one. chex resolves `..` itself and honours the
    result, so a path such as `modules/tools/../..` becomes the repo root and would excuse the name
    in every file the check reads.
- A feature's own code in a core package, such as the computer's procedures in `modules/api` and its
  contract in `libs/contract`, or the Google connection procedures in `modules/api`, may hold the
  feature's name. List its path under the feature's ID in `owned` of `leak-exceptions.ts`, and the
  name is no leak inside that path. A path covers only the name of its feature, and
  `chex name-leaks` fails on an owned path that holds none.
- Keep each list that a feature adds to in a core module, and fill it from the composition root. The
  server fills each list in a function of its own, and most functions leave their list empty when
  its feature is off. `startServer` calls each function before the writer opens, except
  `fillSpendLists`, which runs when the server builds the API's context. Three of them fill their
  list whatever the config: `fillProposalKinds` and `fillCodingVocabulary` read no config and always
  add their entries, and `fillDefinitionSections` always keeps the `mcp/` folder. The functions fill
  these lists:
  - `fillComputerLists` fills the policy module's tool shapes with the computer's.
  - `fillInboxKinds` fills the tasks module's inbox kinds with those of the computer, calls, devices
    and MCP, from the `computer`, `voice`, `devices` and `mcp` sections. MCP adds the `tool_changed`
    kind, which wakes no task.
  - `fillBodyFieldReaders` fills the API module's body-field readers, which word the card of a
    Gmail, Calendar, Drive, package-install or mail-send call, from the google, devices and mail
    sections.
  - `fillMailLists` fills the triggers module's list of own mailboxes with the assistant's, from the
    `mail` section. With no `mail` section the list is empty, so the core refuses an arrival from an
    own mailbox and keeps its held matches held.
  - `fillPhoneLists` fills the triggers module's list of text sources that the wake rules accept
    with the phone's text source, from the `phone` section.
  - `fillSpendLists` fills the API's resume refusals with the refusal while the spending stop
    stands, and its raise hooks with the follow-up that sets the sandbox's limit after a raise, from
    the `spendStop` section. It also fills the tasks module's holds with the spending stop's, so the
    task gate checks the spend tables only with the section. With no `spendStop` section all three
    lists are empty, so a Resume, a raise or a claim never reads the spend module. The stop's
    projections and record kinds belong to the spend module, and a deployment with no section still
    folds them, so a section that is added later finds the stop as it was left.
  - `fillDefinitionSections` fills the definitions module's sections with the voice and `mcp`
    folders. While MCP is off it still lists `mcp/` as a definitions folder, as
    [the definitions format](../core/definitions.md#the-definitions-format) describes.
  - `fillProposalKinds` fills the proposals module's added kinds with the `mcp` family, which the
    inbox note of a settled proposal names "MCP change". It adds the family whether MCP is on or
    off, so a rebuild of the proposals table keeps the MCP rows that an earlier run wrote. The
    feature procedures supply the family's handler only with MCP.
  - `fillCodingVocabulary` in the coding module fills the `coding` context of a rule and of a policy
    decision, with the label that a rendered rule uses, and the `coding` kind of sandbox, which
    holds grants beside its allowed egress. A coding-off deployment lists them too, so a stored
    decision, a rules file or a sandbox spec that names `coding` still parses.

  The root also fills the API's session hooks, which keep each feature's rows in step with a
  session, and its feature procedures, which supply the calls, devices, MCP and spend procedures and
  the proposal handler of the `mcp` family. When coding is on, the server also fills the API's chain
  sessions as it builds the API's context, which name the coding session that a task in an approval
  chain binds. When the writer opens, the server registers the coding record topics only when coding
  is on, the mail record topics only when mail is on, and the spend record topics only when the
  `spendStop` section is there. The writer adds the registered topics of each record it appends to
  the transaction's pending set, and publishes that set after the commit. A feature that is off
  commits none of its records, while its projections still fold the records it wrote before. Core
  names no inbox kind of calls or devices: the root fills in which of their records are in the inbox
  and which wake a task. A list is global to the process, so reset each list that a test sets when
  the test ends.

- A feature that is off also leaves out the parts that serve it. The call claim pool of the task
  runners starts only with calls, the device fetch sandbox only with devices, and the render sandbox
  is a devices part. A session that is revoked or renamed while devices are off leaves its device
  row behind, so the devices part brings the rows in step with the sessions at each start. The
  coding sweep is a coding part, and the spend watcher is a spend part. With coding off, no claim
  pool takes a task that names the coding runner, so such a task stays as it was left until coding
  is on again.
- List each leak that the code still holds in `apps/server/src/leak/leak-exceptions.ts`, with the
  work item whose retrofit removes it. Read the file for the retrofits still open. `chex.config.ts`
  passes its name entries to `chex name-leaks`, and the imports test reads its import entries. Each
  one fails when an exception matches nothing.
- `turbo boundaries` reads no exceptions. It checks each module's tags in its `turbo.json` against
  the root `turbo.json`:
  - A `core` module depends only on `core` modules and libs.
  - A `feature` module depends on `core`, `leaking` and `feature` modules and libs.
  - A `leaking` module is a core module that reaches a feature module today, directly or through
    another `leaking` module. turbo checks every dependency down the tree and cannot take a rule for
    each leak, so the tag sets no allow list. The tag only denies apps, adapters, guests and the
    other outer packages. When a retrofit removes a module's last leak, tag the module `core` again.

## Health

The health endpoint serves liveness and readiness, each as a report with one entry per part. An
unready part carries a short reason, never an error's message, because a message can quote what the
part was working on. A part can also carry details, named values that a deployment alerts on, such
as the backups part's age of the newest set and time of the last upload
([backup health](backups.md#backup-health)). Liveness checks only the process and a `SELECT 1` on
the database, and answers 200 when both pass and 503 when either fails or runs past its timeout. The
readiness parts never change the liveness answer.

Readiness sorts its parts into three tiers, because the probe that reads it takes nixie out of its
Service, and nixie runs as the only endpoint there:

| Part               | Tier       | Ready when                                                        |
| ------------------ | ---------- | ----------------------------------------------------------------- |
| database           | readiness  | Migrations finished and the integrity check at start passed       |
| definitions        | readiness  | The last seed applied, with no refused snapshot pending           |
| imp host           | dependency | impd answers, and every image that an enabled part needs is added |
| conversation imp   | dependency | Its sandbox started and the runners started                       |
| disk               | dependency | The data volume is under the fill limit                           |
| backups            | dependency | A backup set published within twice the backup interval           |
| conversation turns | advisory   | The conversation's turns are not failing                          |

A readiness part that fails makes the status unready and the answer 503, so the probe takes nixie
out of its Service. The runners keep claiming work while nixie is out of its Service. After a
refused seed, for example, nixie runs on the definitions in force, but the API and the web UI stay
unreachable until a seed applies. A dependency part that fails makes the status degraded and the
answer 200, so a slow impd or a full disk keeps the API and the web UI answering, and the report's
body names the part. An advisory part shows in the body and never changes the status. Alert on a
status that stays degraded, because the probe sees only the 200.

Every readiness check reads state that nixie holds in memory, so a readiness request never waits on
another service. A refresh loop checks impd and the data volume on an interval and keeps each
answer, because impd measures the memory of every awake imp to answer and can take longer than a
probe waits. When impd stops answering, readiness shows it up to one interval and two check timeouts
later, because the round in flight ends before the next one checks impd again. The other parts read
state that the start sequence, the runners and the backup schedule keep. The conversation imp stays
unready until the runners start, so a start step that keeps failing after the conversation imp
starts, such as writing the start record, leaves nixie degraded instead of ready with no runner
claiming work. Each check runs under a timeout, so a part that hangs reports unready instead of
holding the endpoint.

Each part that turns unready writes a warning to the log with its name and reason, and writes again
when its reason changes or it turns ready. A probe that failed therefore leaves the name of its part
in the log after the container runtime's events age out. The image's health check runs
`nixie health`, which exits 0 only on the status ready, so a Compose deployment waits for every
part, the dependency parts included.

The conversation turns part turns unready once the conversation's errors in a row reach the error
limit, with the sandbox host's code when the last turn failed there, and the next turn that commits
clears it. A turn that the model API refused for its credential, or with a refusal that waits for
the user, such as a quota, turns the part unready at once, because no retry passes until the user
changes something outside nixie. The reason names the model API's kind of refusal. The start
sequence reads the conversation's stored errors in a row once the database passes its check at
start. Without that read, a restart while turns fail would report the part ready before nixie checks
a turn. The read also finds a conversation that waits for a retry, which keeps the part unready,
because no retry runs until the user acts. That read counts errors and never their cause, so a
restart after a credential failure under the error limit reports the part ready until the retried
turn fails again. A database that fails its check leaves the part unready, because the start reads
nothing from it. A turn that fails because an imp cannot wake leaves nixie in its Service, and the
API, the web UI and the health endpoint keep answering while the conversation retries.

## Logs

nixie logs JSON lines to stdout. A line holds an event name, IDs, kinds, counts and outcomes. Most
failure lines add the error's name and message, such as a start step's retry with impd's answer, and
a failure to speak an answer on a phone call logs the message alone. A task's step error logs the
error's name with the host's or the model API's own detail in place of the message, as described at
the end of this section. Message text, tool arguments and tool results never reach a log line,
because a line that copied them would keep them after their key is gone
([erasable fields](../core/erasable-fields.md)). Error text that the model API or the SDK returns is
the one exception. The logger passes each event to LogTape. nixie's formatter writes the time, the
event name and any level other than info ahead of the fields, and drops any field named time, event
or level, so a field never overwrites them. The formatter writes only fields that hold one value, so
an object or a list never reaches a line. The logger hands each line to stdout before the logging
call returns, so it lands in order with what a command prints. The process does not wait for stdout
to drain when it exits, so a line that a slow reader has not taken yet can be lost.

Each event has a level: debug, info, warn or error, and an event logs at info unless its call names
another level. The server section of the deployment configuration sets the lowest level the log
writes, info by default, and nixie applies it once the configuration loads, so a failure to start
before then still logs. A line names its level unless the level is info, so an info line reads the
same as a line from before nixie had levels. A field named level never reaches a line, so an info
line cannot pass for another level.

Most events log only when nixie acts, such as a start, a seed or a check, so a conversation turn
writes no line, and an idle nixie writes only the definitions poll's lines. The poll logs each
probe, whether or not the definitions changed, so the log shows the process and its timers alive
between seeds. A seed logs only when the probe finds a revision of the definitions that has not
seeded yet. A seed logs its result with the revision, the content hash and the snapshot hash of the
definitions in force afterwards, so a refused seed shows the last good seed, and the revision traces
a behaviour to a commit of the definitions. A refused seed adds its error's name and message, such
as a definitions directory that is not checked out yet, because the name alone leaves the cause to
guesswork.

A step error logs the task, the step, the errors in a row, the task's next state, its retry time and
the error's name, so the log shows a failure that a retry hid. The error's message stays on the
task's thread, because it may quote a provider's reply or the model's input. A sandbox host error
adds the call that failed, the host's code and the host's own message, such as impd refusing a wake
because its memory budget is full, because that text names the failure and never quotes the turn's
work. A model API error adds its kind and the detail of the API's error, which can carry the error
text that the API or the SDK returned.

## Stopping

nixie handles SIGTERM and SIGINT itself, because Bun running as PID 1 ignores a signal that the
process does not handle. The handlers exist before the start begins, so a signal that arrives during
migrations stops nixie once the writer is open. On the signal, every claim pool stops claiming at
once, and each step in flight gets the pool's grace period to commit. The server then stops its
parts in the reverse of their start order: the runners, the conversation imp, the HTTP and control
sockets, and the writer last. A step that misses its grace keeps its lease, and the next start's
restart sweep settles it. The process exits 0 after a clean stop and 1 when a part failed, such as
another process taking the writer. The container runtime's stop grace must exceed the claim pools'
grace, with room for the parts that stop after the runners, or the runtime kills nixie before the
writer closes.

## Host commands

A host command, such as the one that issues an enrolment code, runs as a second process in the
container and asks the running server over a control socket. [Host commands](host-commands.md)
covers the socket, each command a deployment runs and the rule that keeps a deployment's scripts off
the image's file layout.

## The image and the release bundle

The release build bundles the server into a single script with the test-build flag set false, so the
bundler drops every branch behind it with its imports. The test sandbox, the crash tests' fault
points and the test policy rule therefore never ship
([the decision point](../policy/decision-point.md)). The SQLite worker is a second entry point of
the bundle, because the bundler does not follow a worker's file URL. The release build fails when
the bundle holds a fault point ID, the test rule's ID or a text that only the test sandbox holds,
and a test proves that a test build holds them, so the check cannot pass by matching nothing.

The nixie image builds in two stages. The build stage runs the release build, downloads each pinned
binary, sops among them, and the memory encoder's model files at a fixed revision, and checks each
file against the checksum the repo records, so a file that differs fails the build. Each
`binaries.txt` records a binary's version, download URL and SHA-256 on one line, because a file that
the upstream host changed or lost must stop the build. The runtime stage holds Bun, the bundle,
sops, the sandbox manifest, the model files, and ONNX Runtime's package with its linux-x64 binary
alone. The bundle leaves ONNX Runtime out, because a bundle cannot hold a native addon. The image
holds no Claude Code build, no backup tools and no other `node_modules`. It runs as a fixed non-root
user with the data directory as its one volume, so the container runs with a read-only root
filesystem. Never mount the Docker socket into nixie, because a process that reaches a rootful
Docker daemon controls the host. No reference deployment mounts it.

At start, nixie loads the encoder from the image's model folder before it opens the database, and
the start fails when the model does not load, so a broken image never runs with memory search on
keywords alone. The loader reads only that folder and fetches nothing. The image's encoder check
loads the model and encodes one query, and the image rehearsal in pull-request CI runs it with no
network.
