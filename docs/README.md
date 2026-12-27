# nixie documentation

- [Glossary](glossary.md): each word that nixie's pages and docs use in a sense of their own.

## Architecture

- [Features and operations](architecture/features.md): the layers, what an operation declares, and a
  feature from its definition to the tool the model sees.
- [Actions](architecture/actions.md): when a request may be made again, what a caller holds, and
  what a forget, a stop or a crash does to an action under way.
- [Code layout](architecture/code-layout.md): the workspace folders, what each package may import
  and the checks that hold each boundary.
- [The event log](architecture/event-log.md): events, projections, erasure, the key ring and
  imported history.
- [Storage](architecture/storage.md): one process on the store, short transactions, migrations and
  scrubbing.
- [Settings and versions](architecture/settings-and-versions.md): how a value that changes keeps its
  history, and what a second edit from an old version gets.
- [Times and the user's zone](architecture/times.md): which zone a local time reads in, and when a
  late time comes or passes.
- [Search](architecture/search.md): what a feature finds, when, and what a start does.
- [Sandboxes](architecture/sandboxes.md): a sandbox's life, a host that goes away, and the move to a
  new image.
- [A sandbox's network](architecture/sandbox-network.md): what a sandbox is opened for, and the
  proxies that one on the public web leaves through.
- [The transcript comparison](architecture/transcript-comparison.md): how nixie's requests to the
  model are checked against v1's, and how to list an accepted difference.

## Guides

- [Run nixie with Compose](guides/compose.md): install nixie and its backups on one host, change a
  setting, upgrade and restore.
- [Run nixie on Kubernetes](guides/kubernetes.md): the same from a Pulumi program, on a cluster.
- [Set up the sandbox host](guides/sandbox-host.md): the server that runs the model's sandboxes. The
  assistant needs it before it can answer.
- [Connect a model](guides/models.md): a plan, an API key or a model server of your own, and what
  runs on each.
- [Connect outside services](guides/connect-services.md): what each feature needs from outside, with
  the steps for web search, drawing and challenges on web pages.
- [Save and lock a password](guides/vault.md) and recover access if you lose a passkey.
- [Pay with a card](guides/wallet.md) and check whether the shop charged your card.
- [Give the assistant a phone number](guides/texts.md): texts through Twilio.
- [Talk with the assistant on a call](guides/voice-calls.md): the speech key, a first call, and
  rings.
- [Ask about a recording, and talk instead of typing](guides/recordings.md): a Gemini key for
  recordings, and the microphone for voice typing.
- [Get notices on your phone and computer](guides/notices.md): each browser, the iPhone's extra
  steps, and quiet hours.
- [Put nixie on a wall screen](guides/wall-screen.md): a tablet that shows what the assistant puts
  on it.
- [Connect a coding service](guides/coding-service.md): coding sessions on your own machines.
- [Connect a tool server](guides/tool-servers.md): the tools of another program, over MCP.
- [Bring in a skill](guides/bring-in-a-skill.md): what a skill's folder holds, and how to add it.
- [Have nixie reflect on your moments](guides/reflect-on-moments.md): set up a task that writes a
  reflection each night on the moments that have none.

### Examples to copy

- [Example tasks](guides/examples/tasks.md): five tasks, each with its brief.
- [Things to ask for](guides/examples/requests.md): messages for the conversation, by feature.
- [Example rules](guides/examples/rules.md): what to fill in for six rules and a mandate.
- [Example instructions](guides/examples/instructions.md): a persona, and standing instructions for
  the conversation and for tasks.
- [Example skills](guides/examples/skills.md): two skills, one with a second file and one that the
  assistant always reads before it uses a certain tool.

## Design

- [The design of v2](design/overview.md): the parts of the core that aren't built, a sketch of each
  feature, and the rules for building from them.

## Runbooks

- [Back up and restore a store](runbooks/backup-and-restore.md): copy the store, put a backup back
  in its place, and replace older backups after you forget something.
- [Export the log](runbooks/export-the-log.md): write everything nixie recorded to one file you can
  read, and know what the file holds.
- [Run the imp isolation tests](runbooks/imp-isolation-tests.md): run the suites that create real
  imps, in CI or on an impd of your own.
- [Recreate the imported test stores](runbooks/recreate-imported-test-stores.md) from the synthetic
  fixtures in the last build with the importer.
- [Record v1 for the transcript comparison](runbooks/record-v1-for-the-comparison.md): record again
  what v1 sends the model, and check the recording.

## Decisions

Each record holds a choice the user agreed, with its reason. Open the record whose title matches the
choice you want to look up, and follow its links for the related choices. A record written before
the rebuild links the architecture docs of that time at the last commit that held them. The
architecture docs above describe what is built now. When a choice isn't built, or only in part, its
record has a "Not built yet" line that says what is missing. Delete the line when you build it.

- [0001: nixie owns durable task execution](decisions/0001-durable-layer.md)
- [0002: The assistant keeps working while a question waits](decisions/0002-approvals.md)
- [0003: Parse model provider responses in a sandbox](decisions/0003-sdk-placement.md)
- [0004: nixie owns the rule engine](decisions/0004-rule-engine.md)
- [0005: The conversation carries no taint flag](decisions/0005-untrusted-conversation.md)
- [0006: nixie's own client handles conversation and approvals](decisions/0006-own-client.md)
- [0007: Forget a memory item by destroying its keys](decisions/0007-crypto-shredding.md)
- [0008: You set the rules for memory writes](decisions/0008-memory-write-review.md)
- [0009: Each connected MCP server is a feature, and its tools are nixie's actions](decisions/0009-mcp-proxy.md)
- [0010: Deployments use their own OAuth clients for connectors](decisions/0010-oauth-clients.md)
- [0011: SQLite for application state on one host](decisions/0011-sqlite-on-one-host.md)
- [0012: nixie shows what things cost, and stops nothing because of a price](decisions/0012-spending-stop.md)
- [0013: Encrypt offsite backups on the host](decisions/0013-host-encrypted-backups.md)
- [0014: Let the speech model answer calls directly](decisions/0014-voice-pipeline.md)
- [0015: nixie compacts conversation sessions](decisions/0015-own-compaction.md)
- [0016: nixie doesn't ask about a rule change you make yourself](decisions/0016-trust-the-definitions-repo.md)
- [0017: Store backup publish numbers in snapshot tags](decisions/0017-publish-numbers-are-snapshot-tags.md)
- [0019: nixie limits retries when a send has no recorded outcome](decisions/0019-never-retry-a-possibly-sent-action-blindly.md)
- [0020: A sandbox calls tools over its own channel](decisions/0020-the-tool-route-is-a-channel-per-sandbox.md)
- [0021: Keep fetch sandboxes single-use](decisions/0021-a-fresh-sandbox-per-fetch.md)
- [0023: A memory topic has no ID](decisions/0023-a-topic-has-no-id.md)
- [0025: Directly started tasks need `memory: read` to open kept moments](decisions/0025-memory-read-gates-moment-read.md)
- [0057: The distribution is the feature switch](decisions/0057-every-optional-feature-has-a-switch.md)
- [0059: The standard distribution's rules are the consent](decisions/0059-the-rules-are-the-consent.md)
- [0060: One model harness on the event log](decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)
- [0061: A task's yes is a rule change](decisions/0061-a-jobs-yes-is-a-rule-change.md)
- [0062: The kernel holds mechanism; consent is the distribution's choice](decisions/0062-the-kernel-holds-mechanism.md)
- [0063: Rules are a feature, kept as versioned items](decisions/0063-rules-are-a-feature.md)
- [0064: Capabilities, not roles, decide reach](decisions/0064-capabilities-decide-reach.md)
- [0065: A cause is a list of subject references](decisions/0065-a-cause-is-a-list-of-subject-references.md)
- [0066: Presence is opaque evidence from the transport](decisions/0066-presence-is-opaque-evidence.md)
- [0067: The kernel owns sends, with a probe from the feature](decisions/0067-the-kernel-owns-sends.md)
- [0068: An action runs once under its caller's key](decisions/0068-an-action-runs-once-under-its-callers-key.md)
- [0069: Operations are the only API](decisions/0069-operations-are-the-only-api.md)
- [0070: A distribution chooses the tool sets its model uses](decisions/0070-a-distribution-chooses-the-model-tools.md)
- [0071: A narrow agent layer in the core tier](decisions/0071-a-narrow-agent-layer.md)
- [0072: Forget is narrow; retire is the everyday act](decisions/0072-forget-is-narrow.md)
- [0073: Search is shared, and each feature owns its derived attachments](decisions/0073-search-sits-beside-events.md)
- [0074: Short IDs are global, minted by the kernel](decisions/0074-short-ids-are-global.md)
- [0075: v2 is unaware of v1; a one-time import carries history and converts definitions](decisions/0075-v2-is-unaware-of-v1.md)
- [0076: Settings and secrets are two stores; the secrets service keeps every value and hands out sealed secrets](decisions/0076-settings-and-secrets-are-two-stores.md)
- [0077: No bridge packages or shared contract libs between features](decisions/0077-no-bridge-packages.md)
- [0078: An operation has one check, before the rules](decisions/0078-one-check-before-the-rules.md)
- [0079: A restored store starts held](decisions/0079-a-restored-store-starts-held.md)
- [0080: The vault owns the passkey locks, and secrets knows only that a value is sealed](decisions/0080-the-vault-owns-the-passkey-locks.md)
