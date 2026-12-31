# nixie documentation

Start with [how nixie fits together](architecture/overview.md) to follow a message from the browser
to a reply. To install nixie, choose [Compose](guides/compose.md) or
[Kubernetes with Pulumi](guides/kubernetes.md). Look up terms in the [glossary](glossary.md).

## Architecture

### The server

- [How nixie fits together](architecture/overview.md)
- [Features and operations](architecture/server/features.md)
- [Starting and stopping](architecture/server/starting.md)

### The assistant

- [The conversation and its transcript](architecture/assistant/conversation.md)
- [How the assistant takes a turn](architecture/assistant/agent.md)
- [Which tools the model can use](architecture/assistant/tools.md)
- [Questions outside a turn](architecture/assistant/asks-and-reads.md)
- [Model choices and spending](architecture/assistant/models.md)
- [Request copies](architecture/assistant/request-copies.md)
- [Threads, triggers and timers](architecture/assistant/threads.md)
- [Scripts](architecture/assistant/scripts.md)
- [What the assistant remembers](architecture/assistant/memory.md)
- [Schedules and the user's time zone](architecture/assistant/times.md)

### Actions and permissions

- [Actions](architecture/policy/actions.md)
- [How the user's rules decide an action](architecture/policy/rules.md)
- [Cards and answers](architecture/policy/cards-and-answers.md)
- [Sends and lost replies](architecture/policy/sends.md)
- [Browser sessions, locks and passkeys](architecture/policy/devices.md)
- [Where a secret can go](architecture/policy/secrets.md)
- [What counts as a payment](architecture/policy/payments.md)
- [Where work can go](architecture/policy/outside-access.md)

### The browser and outside services

- [Keeping a browser up to date](architecture/connections/web.md)
- [When the browser alerts the user](architecture/connections/notifications.md)
- [From a ring to the conversation](architecture/connections/calls.md)
- [Signing in to an outside service](architecture/connections/connections.md)
- [Mail and texts](architecture/connections/mail.md)
- [Control of the assistant's desktop](architecture/connections/computer.md)
- [Following a coding session](architecture/connections/coding.md)
- [Reading a web page](architecture/connections/web-pages.md)
- [Sending a picture to draw from](architecture/connections/pictures.md)

### Data and deployment

- [Storage](architecture/platform/storage.md)
- [The event log](architecture/platform/event-log.md)
- [Settings and versions](architecture/platform/settings-and-versions.md)
- [Search](architecture/platform/search.md)
- [Files and attachments](architecture/platform/files.md)
- [Backups and forgetting](architecture/platform/backups.md)
- [Sandboxes](architecture/platform/sandboxes.md)
- [A sandbox's network](architecture/platform/sandbox-network.md)

## Guides

- [Run nixie with Compose](guides/compose.md) on one host. Change a setting, back up on your own
  schedule, upgrade and restore.
- [Run nixie on Kubernetes](guides/kubernetes.md) from a Pulumi program. Change settings, back up on
  your own schedule, upgrade and restore.
- [Upgrade from tasks to threads](guides/upgrade-to-threads.md). Settle pending work before
  switching releases and update clients that call the task API.
- [Set up the sandbox host](guides/sandbox-host.md) to run the model's sandboxes. The assistant
  needs the host before it can answer.
- [Connect a model](guides/models.md) with a plan or an API key. Check what runs on each.
- [Work in threads](guides/threads.md). Open a thread, find it again and choose its agent or model.
- [Move reminders to triggers](guides/move-reminders-to-triggers.md) with one message to an agent,
  and check what moved.
- [Connect outside services](guides/connect-services.md) for web search, drawing and challenges on
  web pages. Check what each feature needs.
- [Save and lock a password](guides/vault.md) and recover access if you lose a passkey.
- [Pay with a card](guides/wallet.md) and check whether the shop charged your card.
- [Give the assistant a phone number](guides/texts.md) for texts through Twilio.
- [Talk with the assistant on a call](guides/voice-calls.md). Set up the speech key, make a first
  call and answer a ring.
- [Ask about a recording, and talk instead of typing](guides/recordings.md). Use a Gemini key for
  recordings and the microphone for voice typing.
- [Get notices on your phone and computer](guides/notices.md). Set up each browser, follow the extra
  steps on an iPhone and choose quiet hours.
- [Put nixie on a wall screen](guides/wall-screen.md) to show the assistant's work on a tablet.
- [Connect a coding service](guides/coding-service.md) to run coding sessions on your own machines.
- [Connect a tool server](guides/tool-servers.md) to use another program's tools over MCP.
- [Bring in a skill](guides/bring-in-a-skill.md) after checking its folder.
- [Have nixie reflect on your moments](guides/reflect-on-moments.md) with a nightly reminder in a
  thread.

### Examples to copy

- Try [example threads](guides/examples/threads.md) for recurring checks, fresh openings and mail
  replies.
- Browse [things to ask for](guides/examples/requests.md) by feature and copy a message into the
  conversation.
- Fill in six rules and a mandate using the [example rules](guides/examples/rules.md).
- Copy a persona, shared guidance or an agent's instructions from the
  [example instructions](guides/examples/instructions.md).
- Try the [example skills](guides/examples/skills.md). Use the packing list to try a skill with a
  second file, or use the invitations example to cover a tool with a skill.

## Runbooks

- [Back up and restore a store](runbooks/backup-and-restore.md). Restoring an older backup can bring
  back items you forgot. You choose
  [which older copies to delete](runbooks/backup-and-restore.md#after-a-forget).
- [Export the log](runbooks/export-the-log.md) to one readable file and check what it holds.
- [Recreate the imported test stores](runbooks/recreate-imported-test-stores.md) from synthetic
  fixtures at the commit pinned in the runbook.

### For contributors

- Find packages and their boundaries in the [code layout](architecture/code-layout.md).
- [Add a feature to the standard distribution](runbooks/add-a-feature.md).
- [Run the imp isolation tests](runbooks/imp-isolation-tests.md) with real imps in CI or on your own
  impd.

## Decisions

Read a decision for the reasons behind a choice and the alternatives considered. Some records link
to the architecture at the time of the decision. For current behaviour, use the
[architecture pages](#architecture).

### Decisions about the assistant

- [nixie owns durable task execution](decisions/0001-durable-layer.md)
- [The conversation carries no taint flag](decisions/0005-untrusted-conversation.md)
- [You set the rules for memory writes](decisions/0008-memory-write-review.md)
- [nixie shows what things cost, and stops nothing because of a price](decisions/0012-spending-stop.md)
- [nixie compacts conversation sessions](decisions/0015-own-compaction.md)
- [A memory topic has no ID](decisions/0023-a-topic-has-no-id.md)
- [Opening a moment doesn't need memory](decisions/0025-memory-read-gates-moment-read.md)
- [One model harness on the event log](decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)
- [A distribution chooses the tool sets its model uses](decisions/0070-a-distribution-chooses-the-model-tools.md)
- [A narrow agent layer in the core tier](decisions/0071-a-narrow-agent-layer.md)
- [Memories, notes and moments belong to one agent unless marked system](decisions/0084-agent-level-unless-marked-system.md)

### Decisions about actions and permissions

- [The assistant keeps working while a question waits](decisions/0002-approvals.md)
- [nixie owns the rule engine](decisions/0004-rule-engine.md)
- [nixie doesn't ask about a rule change you make yourself](decisions/0016-trust-the-definitions-repo.md)
- [nixie limits retries when a send has no recorded outcome](decisions/0019-never-retry-a-possibly-sent-action-blindly.md)
- [The standard distribution's rules are the consent](decisions/0059-the-rules-are-the-consent.md)
- [A task's yes is a rule change](decisions/0061-a-jobs-yes-is-a-rule-change.md)
- [The kernel holds mechanism; consent is the distribution's choice](decisions/0062-the-kernel-holds-mechanism.md)
- [Rules are a feature, kept as versioned items](decisions/0063-rules-are-a-feature.md)
- [Capabilities, not roles, decide reach](decisions/0064-capabilities-decide-reach.md)
- [A cause is a list of subject references](decisions/0065-a-cause-is-a-list-of-subject-references.md)
- [Presence is opaque evidence from the transport](decisions/0066-presence-is-opaque-evidence.md)
- [The kernel owns sends, with a probe from the feature](decisions/0067-the-kernel-owns-sends.md)
- [An action runs once under its caller's key](decisions/0068-an-action-runs-once-under-its-callers-key.md)
- [An operation has one check, before the rules](decisions/0078-one-check-before-the-rules.md)
- [The vault owns the passkey locks, and secrets knows only that a value is sealed](decisions/0080-the-vault-owns-the-passkey-locks.md)

### Clients and outside services

- [Parse model provider responses in a sandbox](decisions/0003-sdk-placement.md)
- [nixie's own client handles conversation and approvals](decisions/0006-own-client.md)
- [Each connected MCP server is a feature, and its tools are nixie's actions](decisions/0009-mcp-proxy.md)
- [Deployments use their own OAuth clients for connectors](decisions/0010-oauth-clients.md)
- [Let the speech model answer calls directly](decisions/0014-voice-pipeline.md)
- [A sandbox calls tools over its own channel](decisions/0020-the-tool-route-is-a-channel-per-sandbox.md)
- [Keep fetch sandboxes single-use](decisions/0021-a-fresh-sandbox-per-fetch.md)
- [Operations are the only API](decisions/0069-operations-are-the-only-api.md)

### Decisions about data and deployment

- [Forget a memory item by destroying its keys](decisions/0007-crypto-shredding.md)
- [SQLite for application state on one host](decisions/0011-sqlite-on-one-host.md)
- [The deployment schedules and stores backups](decisions/0013-host-encrypted-backups.md)
- [The distribution is the feature switch](decisions/0057-every-optional-feature-has-a-switch.md)
- [Forget removes only the selected item](decisions/0072-forget-is-narrow.md)
- [Search is shared, and each feature owns its derived attachments](decisions/0073-search-sits-beside-events.md)
- [Short IDs are global, minted by the kernel](decisions/0074-short-ids-are-global.md)
- [v2 is unaware of v1; a one-time import carries history and converts definitions](decisions/0075-v2-is-unaware-of-v1.md)
- [Settings and secrets are two stores; the secrets service keeps every value and hands out sealed secrets](decisions/0076-settings-and-secrets-are-two-stores.md)
- [No bridge packages or shared contract libs between features](decisions/0077-no-bridge-packages.md)
- [A restored store starts held](decisions/0079-a-restored-store-starts-held.md)
- [nixie takes no copy of the store before an upgrade](decisions/0083-nixie-takes-no-copy-before-an-upgrade.md)
