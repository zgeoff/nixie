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

- [0001: Durable task execution](decisions/0001-durable-layer.md) — nixie runs and recovers tasks
  from its event log
- [0003: The model loop and sandbox](decisions/0003-sdk-placement.md) — the planned harness runs the
  model loop and enforces tool policy on the host, and a sandbox reads provider responses
- [0011: SQLite on one host](decisions/0011-sqlite-on-one-host.md) — nixie keeps application state
  in one SQLite database on one host
- [0019: Retrying actions with unknown results](decisions/0019-never-retry-a-possibly-sent-action-blindly.md)
  — nixie retries automatically only with a valid idempotency key or a check that finds no match
- [0024: Undo for task definitions](decisions/0024-only-the-user-undoes-a-definition-change.md) —
  only you can use Undo on task definition changes made in chat
- [0015: Conversation compaction](decisions/0015-own-compaction.md) — nixie compacts sessions itself
  and stores the summaries in the event log
- [0057: Server feature switches](decisions/0057-every-optional-feature-has-a-switch.md) — opt in to
  server features in the deployment config. The core keeps working with those features off
- [0060: One model harness](decisions/0060-one-harness-a-thin-loop-on-the-event-log.md) — use one
  harness for conversations and tasks. The host keeps the transcript in the event log

### Policy

Approvals, the rule engine, untrusted content and the spending stop.

- [0002: Pending approvals](decisions/0002-approvals.md) — the assistant can keep working while a
  proposed action awaits your approval
- [0004: The rule engine](decisions/0004-rule-engine.md) — nixie defines its rule format and
  precedence, and uses CEL for optional conditions
- [0005: Conversation permissions](decisions/0005-untrusted-conversation.md) — nixie checks each
  action at its destination and keeps no conversation taint flag
- [0012: The model spending stop](decisions/0012-spending-stop.md) — when you enable the spending
  stop, the host gateway enforces model spending limits and stops requests if it cannot account for
  spending
- [0016: Permission changes from definitions](decisions/0016-trust-the-definitions-repo.md) — nixie
  applies accepted policy edits from your definitions without asking again, even when they widen
  permissions
- [0059: Standing consent through rules](decisions/0059-the-rules-are-the-consent.md) — use rules to
  authorize eligible actions in advance. Nixie still checks destinations and required approvals

### Memory

Forgetting, and the memory writes that skip review.

- [0007: Forgetting memory](decisions/0007-crypto-shredding.md) — nixie destroys the item's key
  family and reports local and backup erasure separately
- [0023: Memory topics](decisions/0023-a-topic-has-no-id.md) — nixie groups memory by encrypted
  topic labels and stores no topic IDs or hashes for grouping
- [0025: Reading kept moments](decisions/0025-memory-read-gates-moment-read.md) — give a directly
  started task `memory: read` and its starter's moment read tool
- [0008: Rules for memory writes](decisions/0008-memory-write-review.md) — when an allow rule covers
  a text write, nixie skips the quote, destination and checker tests

### Channels

The client and voice.

- [0006: nixie's web client](decisions/0006-own-client.md) — use the installable web client for
  conversation, approvals and optional calls, with push notices that omit conversation and approval
  details
- [0014: Voice calls](decisions/0014-voice-pipeline.md) — GPT-Live handles audio and small talk, and
  nixie handles the factual questions and requests that GPT-Live passes on

### Connectors

External MCP servers and connector authorization.

- [0009: The MCP proxy](decisions/0009-mcp-proxy.md) — the assistant calls external MCP tools
  through nixie's proxy under the same policy as built-in tools
- [0010: Connector OAuth clients](decisions/0010-oauth-clients.md) — register your own Google OAuth
  client and use a separate Google Cloud project for each deployment
- [0020: Sandbox tool channels](decisions/0020-the-tool-route-is-a-channel-per-sandbox.md) — in
  release builds, each sandbox that calls tools uses its own channel and a live endpoint token
- [0021: Single-use fetch sandboxes](decisions/0021-a-fresh-sandbox-per-fetch.md) — run each queued
  fetch in a fresh sandbox

### Deployment

Backups.

- [0013: Offsite backup encryption](decisions/0013-host-encrypted-backups.md) — a separate backup
  job holds the publishing credentials and encrypts backups on the host before upload
- [0017: Backup publish numbers](decisions/0017-publish-numbers-are-snapshot-tags.md) — the backup
  job pairs key and data snapshots by storing the same publish number in their tags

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
