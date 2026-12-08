# How nixie fits together

nixie runs as one server process that owns one data directory, and every turn of the assistant runs
in a sandbox apart from that process. The assistant acts on the world only by calling nixie's own
tools, and the server decides each call before the tool changes anything, so the user's rules,
approvals and spending limits apply to each action the assistant takes. A tool can first read what
the decision needs, within the connections its task run may use, and when that read gives the result
on its own, the call ends with no decision. Each record the server appends to its one event log
commits in the same write transaction as the state that record changes, and the assistant and the
web client both take their account of what nixie did and why from that log.

A sandbox runs one guest, a program such as the assistant's model loop, which reaches nixie only
through the channels the server gives it. In a release, every sandbox is an [imp](../glossary.md), a
microVM that impd runs. Only a test build runs a guest as a local process with no isolation, and the
config check refuses that sandbox in a release.

## The path of a message

```mermaid
flowchart LR
  client[web client] -->|message| api[API]
  api -->|inbox record| log[(event log)]
  log -->|wakes| runner[task runner]
  runner -->|turn| guest[guest in a sandbox]
  guest -->|model request| broker[imp's broker]
  broker -->|when configured| gateway[model gateway]
  gateway --> provider[model provider]
  broker -.->|no gateway| provider
  guest -->|tool call| route[tool route]
  route --> decision[decision point]
  decision -->|allow| tool[tool]
  decision -->|ask| proposal[proposal for the user]
  decision -->|deny| refusal[refusal to the model]
  tool -->|queued action| action[action queue]
  tool -.->|direct call| outside[outside service]
  action --> outside
  runner -->|step records| log
  log -->|live stream| client
```

The API writes the user's message into the conversation's inbox in one write transaction, and
answers an accepted retry of the same client message with the sequence of the first, so a client
that retries never records a message twice. [The API](channels/api.md) owns the contract the clients
call and how each request is authenticated, and [auth](channels/auth.md) owns devices, sign-in and
passkeys. [The web client](channels/web-client.md) covers how the client gets its state and how push
notifications reach an installed app.

The conversation is a task that never closes, and a runner inside the server claims each of its
steps under a lease that expires, so a crash never leaves a step held for good. Background work runs
the same way: a trigger, such as a schedule or a new email, starts a task run, and its steps take
the same leases. [Tasks](core/tasks.md) owns leases, stops, pauses, wake-ups and every way a step
ends, and [definitions](core/definitions.md) owns how a task, a skill or a prompt is declared and
loaded.

A step that runs a turn starts a guest in a sandbox, and the guest runs the model loop of the
profile's harness, the Agent SDK or Codex. The guest holds nixie's tools and none of the harness's
own tools that act, so each action the assistant takes passes through the decision point, as
[decision 0003](../decisions/0003-sdk-placement.md) records.
[Conversation turns](core/conversation-turns.md) owns the turn from the user's message to the
assistant's reply, the record of each model request, and compaction. [Memory](core/memory.md) owns
which memory items a session is given, and the write gate a memory item passes.

A model request leaves the sandbox through imp's broker, which adds the upstream model credential,
so the guest holds only a placeholder for it. When the deployment config has a spend stop section,
the broker sends each request through the model gateway, which counts its cost and refuses a request
past a limit while the turn is still under way. Without that section, a request goes from the broker
to the model provider, and the server prices the usage the guest reports against the task's dollar
limit, so usage that a crash keeps from reaching the server goes uncounted.
[The model gateway](policy/model-gateway.md) owns the gateway and the account it charges.

Each tool call comes back to the server over the tool route of the sandbox it came from, with a
token the server issued for that step or worker and revokes when the step or worker ends. The server
knows the caller by that route and token, never by a name the guest claims. A guest therefore never
calls a tool as another conversation or task run, as
[decision 0020](../decisions/0020-the-tool-route-is-a-channel-per-sandbox.md) records.
[Sandboxes](connectors/sandboxes.md) owns the guests, the tool route and the grants, and
[tool calls](connectors/tool-calls.md) owns the tool registry and a call from the model to its
result.

The [decision point](policy/decision-point.md) decides each tool call from the
[user's rules](policy/rules.md), the places the user allowed and the consent the user's own message
gives, and allows the call, refuses it or asks the user. A call that needs the user's answer becomes
a [proposal](policy/approvals.md) that holds the action, and the model can keep working while it
waits. The user approves a proposal in the client or with the nixie command, and a chat message
never approves a proposal. Each tool declares whether it calls an outside service directly or queues
an action. A queued action runs on the [action queue](core/actions.md), which hands each attempt an
idempotency key, and settles an outcome it cannot know by checking with the outside service,
retrying under the same key, or asking the user. A
[connector](../glossary.md#connectors-and-sandboxes) holds nixie's code for one outside service.

The API streams the records of a thread in sequence order, from the client's cursor or else from the
head of the log, to each client that follows that thread while its device stays signed in, so the
client shows what happened with no model in between. [Calls](channels/calls.md) covers phone and
voice calls, where a speech layer hears the user and speaks, and the requests it hands off run in
turns through the same decision point.

## Processes and hosts

```mermaid
flowchart LR
  browser[browser] --> proxy[origin proxy]
  proxy -->|API| server[nixie server]
  proxy -->|pages| web[web container]
  cli[nixie command] -->|control socket| server
  server -->|impd API| impd[impd]
  impd --> imp[imps]
  imp -->|model requests| broker[broker]
  broker -->|when configured| gateway[model gateway]
  gateway --> provider[model provider]
  broker -.->|no gateway| provider
  server -->|backup sets| staging[(staging folder)]
  backupjob[backup job] --> staging
  backupjob --> restic[(restic repositories)]
```

One origin serves the API and the pages, so the browser's session cookie reaches both. The server's
data directory must sit on a local filesystem, and the server holds a writer lock on it that refuses
a second writer, so run one server per data directory and never scale it past one replica. A command
that changes a running nixie, such as a rule or a memory command, sends its request through the
control socket in the data directory to the server that holds the lock, and never writes the
database itself.

The server reaches impd outbound by a URL in the deployment config, and impd runs as its own stack,
outside the server's containers. When the deployment config gives the imps public egress, it can
list address ranges that the imps may not reach, such as those of nixie's own containers. The model
gateway is a separate program on the host, which each release ships as a binary of its own, and
neither the Compose recipe nor the Kubernetes manifests start it. The gateway keeps its own store of
counts, and writes the model requests it captures to a spool folder that the server takes in.

The backup job runs in its own container and mounts only the backup staging folder of the data
volume. It holds the backup passwords and none of nixie's secrets, and the server never holds those
passwords, so the server can't open the restic repositories, as
[decision 0013](../decisions/0013-host-encrypted-backups.md) records.
[Deployment](platform/deployment.md) owns the containers, Compose, Kubernetes and the config, and
[releases](platform/releases.md) owns what a release ships and what an older release can still read.

At start, the server wires each adapter into the module that owns its interface. A part of a feature
that is off never starts, and a core part reads a feature's part only when that part is there.
[The code layout](code-layout.md) owns the packages, the boundaries between them and that wiring.

## Where the data lives

The server keeps its state in `nixie.db`, one SQLite database in the data directory: the event log,
the projections built from it, the tasks, the action queue, the proposals and memory. Every write
goes through the one writer, in a write transaction, so one transaction can change a policy
decision, an approval and a task's state together, as
[decision 0001](../decisions/0001-durable-layer.md) requires. [The event log](core/event-log.md)
owns the records, the writer and the projections, and [the database](core/database.md) owns the
files, migrations and IDs.

The key store, `keys.db`, sits beside `nixie.db` and holds the keys that seal the text the user can
forget. A forget deletes the keys, so the sealed text is unreadable in `nixie.db` once the local
erasure ends, and in the backups once the key backups drop their copies, as
[decision 0007](../decisions/0007-crypto-shredding.md) records. [Forgetting](core/forgetting.md)
owns the sealing, the erasure runner and what a forget destroys, backups included.

The data directory also holds the server's sockets, the backup staging folder and the model requests
captured while capture is on. Each backup set holds a copy of both databases, and the backup job
ships it to two restic repositories, one for the data and one for the keys.
[Backups](platform/backups.md) owns the backups and restores.

The server reads the [definitions](core/definitions.md) from the source that the deployment config
sets, such as a git repo or a local path, and can export changes to a GitHub repo when the config
sets an export. The deployment's secrets come from a sops file: the server runs sops and keeps the
decrypted output only in its own memory, as [deployment](platform/deployment.md) describes.

## Policy, spending, credentials and feature switches

A tool declares its effects, such as read, send or spend, and the user's rules match those effects
for the conversation, task runs and workers alike. The conversation is always untrusted, as
[decision 0005](../decisions/0005-untrusted-conversation.md) records, so nixie asks before it sends
to a destination that neither a standing permission nor the user's own message allows, whatever the
conversation read.

[Spending](policy/spending.md) owns the spend caps, budgets, the wallet and purchases. The check at
the start of each step holds a task whose spend reached a limit.

[Credentials](connectors/credentials.md) owns the vault and how a connector's credential reaches an
outside call. [Outbound requests](connectors/outbound-requests.md) owns how nixie's checked fetcher
resolves, checks and pins the address of each request sent through it, and the fetch and search
tools.

[Feature switches](platform/feature-switches.md) owns how a feature turns on or off, and the
deployment config sets which features are on.
[Decision 0057](../decisions/0057-every-optional-feature-has-a-switch.md) sets the rule that a
feature that is off leaves no tools, sweeps, required images or pages behind.

## Triggers and connectors

A source, such as a schedule, a poll of the user's mail or a coding session's events, hands nixie
the events that start or wake a task. [Triggers](core/triggers.md) owns the sources, the schedules,
the wake rules a task sets for the mail or texts it waits on, and how each event lands once.

Each connector reaches one outside service through its own tools, and each doc below owns one:

- [Connections](connectors/connections.md) owns the user's OAuth connections: consent, scopes, which
  connections a task may use, and revoking a grant.
- [MCP](connectors/mcp.md) owns the MCP servers the user adds: their sign-in, the pins on each
  tool's form, and how a call and its check reach the server.
- [Google](connectors/google.md) owns the Gmail, Calendar and Drive tools and the Gmail poll.
- [The mailbox](connectors/mailbox.md) owns the assistant's own email address: the mail it receives
  and the mail it sends.
- [Texts](connectors/texts.md) owns the text messages the assistant sends and receives.
- [Coding](connectors/coding.md) owns the coding tasks: the sessions nixie starts or joins, and how
  their events reach the task.
- [The computer](connectors/computer.md) owns the assistant's desktop sandbox: its browser, screen
  and command tools, and the user taking it over.
