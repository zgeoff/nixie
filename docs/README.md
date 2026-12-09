<div align="center">
  <h1>nixie documentation</h1>

  <p>What nixie is, what binds it, what has been decided, and what is still open.</p>

  <p>
    <a href="./overview.md">Overview</a> •
    <a href="./principles.md">Principles</a> •
    <a href="./scope.md">Scope</a> •
    <a href="https://linear.app/zgeoff/project/nixie-caa59289fb88">Planned work</a> •
    <a href="#architecture">Architecture</a> •
    <a href="#design">Design</a> •
    <a href="#decisions">Decisions</a> •
    <a href="#archive">Archive</a> •
    <a href="#spikes">Spikes</a> •
    <a href="../AGENTS.md">Agent Guidelines</a>
  </p>
</div>

## Start here

- [Overview](overview.md) — what nixie is, why it exists, and the design in brief
- [Principles](principles.md) — the rules every task and deployment holds to
- [Scope](scope.md) — requirements in tiers, and non-goals
- [Glossary](glossary.md) — the terms the docs and the code use, one meaning each
- [Planned work](https://linear.app/zgeoff/project/nixie-caa59289fb88) — the nixie project in
  Linear: the slice plan, choices that need you, spikes, design tasks and later stages

`architecture/` holds what is built, with the rules and contracts each part keeps. `design/<work>/`
holds the design for a piece of work that is not built yet: `design/platform/` is the first.
`decisions/` holds the few [decision records](#decisions). Planned work lives in Linear.

## Architecture

- [How nixie fits together](architecture/overview.md) — the path of a message, the processes and
  hosts, where the data lives, and the limits that cover every part
- [Code layout](architecture/code-layout.md) — which package may depend on which, feature names in
  core code, the packages, the import zones, guests and the composition root

### Core

- [The database](architecture/core/database.md) — the data directory, connections and transactions,
  migrations, the key store and its IDs, and short IDs
- [The event log](architecture/core/event-log.md) — records, the writer, write transactions,
  projections, waking readers and the full reset
- [Forgetting](architecture/core/forgetting.md) — erasable fields, which records each forget takes,
  the order of an erasure, a forget cut short, expiry, the conversation reset and backups
- [Tasks](architecture/core/tasks.md) — kinds of task, leases and generations, steps and their keys,
  controls, the task gate, wake-ups and task runs
- [Actions](architecture/core/actions.md) — queue entries, attempts, holds, idempotency keys,
  outcomes, an unknown outcome and the restart sweep
- [Definitions](architecture/core/definitions.md) — the definitions directory, the format number,
  seeding, the snapshot hash, changes made inside nixie, prompt overrides, the export, task
  definitions and skills
- [Conversation turns](architecture/core/conversation-turns.md) — sessions and their opening, system
  prompts, replies, the inbox of a turn, compaction, session cleanup and the turn input log
- [Memory](architecture/core/memory.md) — versions, where an item's words live, the search indexes,
  the write gate, proposals, what a session is given, forgetting an item, and moments

### Policy

- [The decision point](architecture/policy/decision-point.md) — who asks for a decision, what a call
  is decided on, the order of the checks, destinations, the user's own words and the stored decision
- [The user's rules](architecture/policy/rules.md) — matching, which rule decides, conditions, rule
  files, runtime changes, the widening check, Always allow, proposed rules and mandates
- [Approvals](architecture/policy/approvals.md) — the proposal row, what the user is shown, the
  action hash, answering, passkey taps, defer and lapse, and withdrawal
- [Spending](architecture/policy/spending.md) — budgets, charges and credits, lifts, purchases, the
  spending stop, raising a limit, and a task run's meters and limits
- [The model gateway](architecture/policy/model-gateway.md) — where it runs, turning it on, which
  model calls pass through, counting a reply, the account a request charges and turn input capture

### Connectors

- [Connections](architecture/connectors/connections.md) — OAuth clients, consent, scopes, pins,
  connection status and revocation
- [MCP servers](architecture/connectors/mcp.md) — grants, server settings, declarations, pins and
  queued calls
- [Texts](architecture/connectors/texts.md) — arrivals and sending a text
- [Tool calls](architecture/connectors/tool-calls.md) — the registry, a guest's tool list, deferred
  tools, the path to a decision, direct and queued tools, the call record and task messages
- [Sandboxes](architecture/connectors/sandboxes.md) — kinds of sandbox, the sandbox record, the tool
  route, grants, the wire, and destroy and the restart sweep
- [Outbound requests](architecture/connectors/outbound-requests.md) — the address check, the
  credential fetcher, requests that skip the check, web fetch, the fetch sandbox, search and link
  IDs
- [Credentials and the vault](architecture/connectors/credentials.md) — the secrets file, values the
  user stores, bindings, the fetcher, grants and placeholders, the vault and its lock

### Channels

- [The API](architecture/channels/api.md) — the contract and how it changes, authentication, client
  action IDs, the live stream, record kinds and topics, host commands and resets
- [The web client](architecture/channels/web-client.md) — server-rendered pages, the live stream,
  the conversation view, the outbox, presence, push notices and the device screen
- [Devices, sign-in and passkeys](architecture/channels/auth.md) — enrolment codes, sessions, device
  sessions, revocation, passkeys and what a full reset keeps
- [Voice calls](architecture/channels/calls.md) — ringing the user, answering, the speech layer,
  hand-offs, the call's thread, minutes and budgets, and how a call ends

### Platform

- [Deployment](architecture/platform/deployment.md) — the server process, the deployment config, the
  data directory, the three recipes, definitions in a container, health, claim pools and impd
- [Feature switches](architecture/platform/feature-switches.md) — the switch, the part plan, lists
  that features fill, what an off feature leaves behind, and work, forgets and proposals while it is
  off
- [Releases and upgrades](architecture/platform/releases.md) — what a release ships, images, npm
  packages, upgrades, the oldest reader, the reader gate, nixie's pause and recoveries
- [Backups](architecture/platform/backups.md) — backup sets and the staging folder, the key and data
  repositories, when a backup is due, restores and the restore marker

## Guides

- [Vendoring a skill](guides/vendoring-a-skill.md) — copy a published skill into your definitions at
  a pinned commit, compute its content hash and add its lock entry
- [Overriding a prompt](guides/overriding-a-prompt.md) — replace a part or the template of a
  built-in prompt from your definitions, and the parts and paths each prompt has
- [Consolidating memory with a task](guides/consolidating-memory-with-a-task.md) — add a weekly task
  that merges, rewrites or retires memory items, from an example folder
- [Taking notes with a task](guides/taking-notes-with-a-task.md) — add a daily task that saves the
  facts in your messages as memories, from an example folder
- [Connect a Google account](guides/google.md) — make a Google Cloud OAuth client, register it,
  connect an account, and forget it
- [Connect an MCP server](guides/mcp-servers.md) — add a server to the config, register nixie on it,
  sign in, and allow its tools
- [Lock a vault entry](guides/vault.md) — lock an entry so only a passkey tap opens it, keep the
  recovery code, set another passkey up, and forget a locked entry
- [Run nixie with Docker Compose](guides/compose.md) — the reference recipe, its placeholders and
  secrets, signing in, and how CI checks it
- [Run nixie on Kubernetes](guides/kubernetes.md) — the reference manifests, their placeholders and
  secrets, and validating them

## Runbooks

- [Releasing](runbooks/releasing.md) — the release App, cutting a release, making a sandbox image
  public, checking an attestation and repairing a failed release
- [Upgrade and roll back](runbooks/upgrades.md) — move the nixie, web and backup pins in one pull
  request, deploy in order, and revert
- [Run a preview](runbooks/preview.md) — a throwaway nixie for one pull request, signing in, and its
  model calls
- [Check a turn on a preview through the API](runbooks/preview-api-check.md) — enrol a device, send
  one turn and read the records it wrote, then reset the preview
- [Run the memory checker eval](runbooks/memory-checker-eval.md) — score a set through the
  production checker and check its report
- [Run the Agent SDK contract suite](runbooks/sdk-contract-suite.md) — run the probes against the
  model on an imp for each Agent SDK bump, and act on one that fails
- [Run the imp isolation tests](runbooks/imp-isolation-tests.md) — what a conversation imp and a
  fetch sandbox reach, on a host with impd
- [Evidence lanes](runbooks/evidence-lanes.md) — the lanes that check a build with no turn sent to
  production, and the read paths of a production deployment
- [Declare an erasable kind](runbooks/declare-an-erasable-kind.md) — add a record kind with erasable
  fields so that a forget takes it
- [Change the decision point](runbooks/change-the-decision-point.md) — add a tool, an effect or a
  starter rule, or change the stages, and rerun the scripted scenarios

## Design

Each design states its contracts, marks what the first build implements, and links the decisions it
rests on.

- [Slice plan](https://linear.app/zgeoff/document/slice-plan-f056442e64a3) — the first build in 10
  ordered slices, each with its scope, what it needs first and its acceptance checks, in Linear
- [Platform design index](design/platform/README.md) — the design areas and their indexes

### Core

- [Core design index](design/platform/core/README.md) — the core docs
- [The event log and records](design/platform/core/event-log.md) — what a record holds, append-only
  semantics, projections, the data behind the dashboard and the live view, export and retention

### Policy

- [Policy design index](design/platform/policy/README.md) — the 2 policy docs and the spike behind
  them
- [Proposals and approvals](design/platform/policy/approvals.md) — the proposal and its action hash,
  risk classes, the approval record, one-tap "always allow" and the approval digest
- [Budgets, lifts and the spending stop](design/platform/policy/budgets.md) — budgets, lifting
  rules, model cost and the hard spending stop

### Memory

- [Moments](design/platform/memory/moments.md) — kept spans of the event log, their records and
  tools, links from memory items, reading back, and destroying a moment

### Channels

- [Channels design index](design/platform/channels/README.md) — the client, the channel adapter,
  approvals, the live view and the trigger source
- [The client](design/platform/channels/client.md) — the web client and the Expo app, the typed API,
  device sessions, paste spans and messages into a running task
- [The channel adapter](design/platform/channels/channel-adapter.md) — the interface, the identity
  record, and the web push notifier with its content-free notice
- [The dashboard and the live view](design/platform/channels/live-view.md) — the dashboard, a task
  as a conversation and stepping in
- [The trigger source](design/platform/channels/trigger-source.md) — schedules, polls, webhooks and
  streams

### Connectors

- [Connectors design index](design/platform/connectors/README.md) — the connector interface and
  Google, tools and the MCP endpoint, the external-server proxy, the coding adapter, the sandbox
  adapter, credentials and the definitions source

### Deployment

- [Deployment design index](design/platform/deployment/README.md) — the deployment design that is
  still open
- [The offsite replica](design/platform/deployment/offsite-replica.md) — the Litestream replica, the
  recovery bound and the generation barrier

## Decisions

A choice gets a decision record only when it passes three tests: a capable newcomer would otherwise
undo it, undoing it is costly, and the option it rejected was real. A security boundary always
passes the first test. Each record states its decision as it stands, with its reasons and the
alternatives it rejected. Every other decision lives in the architecture doc or the design that
describes it. The numbers are stable IDs in the order the decisions were made, and a removed record
leaves its number unused.

### Core

The durable layer, the sandbox boundary, the database and compaction.

- [0001: The durable layer](decisions/0001-durable-layer.md) — nixie's own event log, with each long
  task as a state machine, instead of a durable execution engine
- [0003: Where the Agent SDK runs](decisions/0003-sdk-placement.md) — every model loop in an imp,
  with only nixie's tools, which run on the host
- [0011: The database](decisions/0011-sqlite-on-one-host.md) — one SQLite database on one host, and
  Postgres only for a second host
- [0018: Recurrence](decisions/0018-use-rrule-temporal-for-recurrence.md) — nixie expands schedules
  with `rrule-temporal` and maps local times onto the clock itself
- [0019: Possibly-sent actions](decisions/0019-never-retry-a-possibly-sent-action-blindly.md) — an
  action that may have reached its provider is never sent again without a key, a check or the user
- [0022: A busy task's fires](decisions/0022-a-busy-task-skips-a-fire.md) — a trigger that fires
  while the task is still busy is skipped
- [0024: Undoing a definition change](decisions/0024-only-the-user-undoes-a-definition-change.md) —
  only the user undoes one, and the agent has no tool for it
- [0015: Compaction](decisions/0015-own-compaction.md) — nixie's own compactor with the summary in
  the event log, and the SDK's auto-compaction off
- [0057: Every optional feature has a switch](decisions/0057-every-optional-feature-has-a-switch.md)
  — an optional feature is on only when its section is in the deployment config, and off it leaves
  no trace

### Policy

Approvals, the rule engine, untrusted content and the spending stop.

- [0002: Actions and approvals](decisions/0002-approvals.md) — an action that needs approval becomes
  a proposal that ends the turn, and you answer it only with a checked action in the client, never
  with a chat message or a spoken "yes"
- [0004: The rule engine](decisions/0004-rule-engine.md) — nixie's own rule format and evaluator, in
  place of Cedar or OPA
- [0005: The untrusted conversation](decisions/0005-untrusted-conversation.md) — the conversation is
  always untrusted and carries no taint flag, so the destination limits apply to every send
- [0012: The spending stop](decisions/0012-spending-stop.md) — a model gateway on the host counts
  model spend and refuses requests past the budget, in place of the SDK's cap inside the sandbox
- [0016: The definitions repo's widenings](decisions/0016-trust-the-definitions-repo.md) — a seed
  applies every widening from the repo at once, and only a widening that starts inside nixie asks

### Memory

Forgetting, and the memory writes that skip review.

- [0007: Forgetting](decisions/0007-crypto-shredding.md) — forgetting destroys the item's key, and
  stays pending until every backup drops it
- [0023: Topics](decisions/0023-a-topic-has-no-id.md) — a memory topic has no ID or hash, so a
  forget leaves nothing that leads to it
- [0025: Reading kept moments](decisions/0025-memory-read-gates-moment-read.md) — `memory: read`
  decides which task reads a kept moment, and the log grant plays no part
- [0008: Which memory writes skip review](decisions/0008-memory-write-review.md) — a write applies
  at once only when a quote you typed backs it and the token check and the checker pass, and every
  other write is a proposal

### Channels

The client and voice.

- [0006: The first channel](decisions/0006-own-client.md) — nixie's own client holds the
  conversation, approvals and voice, and the installed app carries content-free pushes
- [0014: What speaks a voice call](decisions/0014-voice-pipeline.md) — GPT-Live hears and speaks the
  call, and nixie's turn writes every answer

### Connectors

External MCP servers and connector authorization.

- [0009: External MCP servers](decisions/0009-mcp-proxy.md) — every MCP server outside nixie's code
  reaches the model only through nixie's proxy
- [0010: Connector authorization](decisions/0010-oauth-clients.md) — each deployment registers its
  own OAuth clients
- [0020: The tool route](decisions/0020-the-tool-route-is-a-channel-per-sandbox.md) — a sandbox
  reaches the tools over a channel bound to it, never a network route
- [0021: The fetch sandbox](decisions/0021-a-fresh-sandbox-per-fetch.md) — each web fetch runs in a
  sandbox of its own

### Deployment

Backups.

- [0013: Offsite backups and replication](decisions/0013-host-encrypted-backups.md) — backups leave
  the host only as ciphertext encrypted on the host, and a backup job of its own holds the only
  backup credential
- [0017: Publish numbers](decisions/0017-publish-numbers-are-snapshot-tags.md) — the backup job
  counts publishes in the repositories' snapshot tags, never in nixie's database

## Archive

The phase 1 brainstorm and the phase 2 research are archived at the
[`research-archive`](https://github.com/zgeoff/nixie/tree/research-archive/docs) tag. The decisions
supersede them, and links that cite them as evidence point at that tag.

A spike is deleted once its finding sits in the architecture doc that owns it. The deleted spikes
are archived at commit
[`e232631`](https://github.com/zgeoff/nixie/tree/e232631a587680970a5c8804455415e7f97140bc/docs/design/platform/spikes),
and links that cite them as evidence point at that commit.

## Spikes

The [spikes index](../research/README.md) lists every spike: a throwaway experiment that answers one
research question, runnable, with its output and what it left untested.
