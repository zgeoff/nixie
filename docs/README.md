# nixie documentation

## Start here

- [Glossary](glossary.md)

## Architecture

- [How nixie fits together](architecture/overview.md)
- [Code layout](architecture/code-layout.md)

### Core

- [The database](architecture/core/database.md)
- [The event log](architecture/core/event-log.md)
- [Forgetting](architecture/core/forgetting.md)
- [Tasks](architecture/core/tasks.md)
- [Actions](architecture/core/actions.md)
- [Definitions](architecture/core/definitions.md)
- [Conversation turns](architecture/core/conversation-turns.md)
- [Memory](architecture/core/memory.md)
- [Triggers, wake-ups and schedules](architecture/core/triggers.md)

### Policy

- [The decision point](architecture/policy/decision-point.md)
- [The user's rules](architecture/policy/rules.md)
- [Approvals](architecture/policy/approvals.md)
- [Spending](architecture/policy/spending.md)
- [The model gateway](architecture/policy/model-gateway.md)

### Connectors

- [Connections](architecture/connectors/connections.md)
- [MCP servers](architecture/connectors/mcp.md)
- [Texts](architecture/connectors/texts.md)
- [Tool calls](architecture/connectors/tool-calls.md)
- [Sandboxes](architecture/connectors/sandboxes.md)
- [Outbound requests](architecture/connectors/outbound-requests.md)
- [Credentials and the vault](architecture/connectors/credentials.md)
- [Coding tasks](architecture/connectors/coding.md)
- [The assistant's computer](architecture/connectors/computer.md)
- [Google](architecture/connectors/google.md)
- [The assistant's mailbox](architecture/connectors/mailbox.md)

### Channels

- [The API](architecture/channels/api.md)
- [The web client](architecture/channels/web-client.md)
- [Devices, sign-in and passkeys](architecture/channels/auth.md)
- [Voice calls](architecture/channels/calls.md)

### Platform

- [Deployment](architecture/platform/deployment.md)
- [Feature switches](architecture/platform/feature-switches.md)
- [Releases and upgrades](architecture/platform/releases.md)
- [Backups](architecture/platform/backups.md)

## Guides

- [Install nixie with Docker Compose](guides/compose.md)
- [Run nixie on Kubernetes](guides/kubernetes.md)
- [Vendor a skill](guides/vendoring-a-skill.md)
- [Override a prompt](guides/overriding-a-prompt.md)
- [Take notes and tidy memory with tasks](guides/taking-notes-with-a-task.md)
- [Connect a Google account](guides/google.md)
- [Connect an MCP server](guides/mcp-servers.md)
- [Lock a vault entry](guides/vault.md)
- [Set up voice calls](guides/voice-calls.md)
- [Move a role to the loop harness](guides/loop-harness.md)

### Task examples

- [Memory consolidation](guides/examples/memory-consolidation/instructions.md)
- [Moment reflection](guides/examples/moment-reflection/instructions.md)
- [Note-taking](guides/examples/note-taking/instructions.md)

## Runbooks

- [Release nixie](runbooks/releasing.md)
- [Upgrade and roll back](runbooks/upgrades.md)
- [Run a preview](runbooks/preview.md)
- [Run the memory checker eval](runbooks/memory-checker-eval.md)
- [Run the Agent SDK contract suite](runbooks/sdk-contract-suite.md)
- [Run the imp isolation tests](runbooks/imp-isolation-tests.md)
- [Choose a verification check](runbooks/evidence-lanes.md)
- [Declare an erasable kind](runbooks/declare-an-erasable-kind.md)
- [Change the decision point](runbooks/change-the-decision-point.md)
- [Run Codex tasks on a ChatGPT plan login](runbooks/chatgpt-plan-login.md)
- [Restore nixie on a new host](runbooks/restore.md)

## Design

- [Design queue](design/queue/README.md)
- [Calendar polls](design/queue/calendar-polls.md)
- [Paging, shell imports and reset](design/queue/computer.md)
- [Disconnect file-backed credentials](design/queue/credentials.md)
- [Camera, speaker and microphone](design/queue/devices.md)
- [Forget a vault entry from a record](design/queue/erasure.md)
- [The offsite replica](design/queue/offsite-replica.md)
- [Search and download permissions](design/queue/trusted-places.md)

### Loop harness

- [Remaining harness work](design/queue/loop-harness/README.md)
- [The harness guest](design/queue/loop-harness/guest.md)
- [Remaining transcript work](design/queue/loop-harness/records.md)
- [Harness steps](design/queue/loop-harness/steps.md)

## Decisions

### Core

- [0001: Durable task execution](decisions/0001-durable-layer.md)
- [0003: The model loop and sandbox](decisions/0003-sdk-placement.md)
- [0011: SQLite on one host](decisions/0011-sqlite-on-one-host.md)
- [0019: Retrying actions with unknown results](decisions/0019-never-retry-a-possibly-sent-action-blindly.md)
- [0024: Undo for task definitions](decisions/0024-only-the-user-undoes-a-definition-change.md)
- [0015: Conversation compaction](decisions/0015-own-compaction.md)
- [0057: Server feature switches](decisions/0057-every-optional-feature-has-a-switch.md)
- [0060: One model harness](decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)

### Policy

- [0002: Pending approvals](decisions/0002-approvals.md)
- [0004: The rule engine](decisions/0004-rule-engine.md)
- [0005: Conversation permissions](decisions/0005-untrusted-conversation.md)
- [0012: The model spending stop](decisions/0012-spending-stop.md)
- [0016: Permission changes from definitions](decisions/0016-trust-the-definitions-repo.md)
- [0059: Standing consent through rules](decisions/0059-the-rules-are-the-consent.md)
- [0061: A job’s yes is a rule change](decisions/0061-a-jobs-yes-is-a-rule-change.md)

### Memory

- [0007: Forgetting memory](decisions/0007-crypto-shredding.md)
- [0023: Memory topics](decisions/0023-a-topic-has-no-id.md)
- [0025: Reading kept moments](decisions/0025-memory-read-gates-moment-read.md)
- [0008: Rules for memory writes](decisions/0008-memory-write-review.md)

### Channels

- [0006: nixie's web client](decisions/0006-own-client.md)
- [0014: Voice calls](decisions/0014-voice-pipeline.md)

### Connectors

- [0009: The MCP proxy](decisions/0009-mcp-proxy.md)
- [0010: Connector OAuth clients](decisions/0010-oauth-clients.md)
- [0020: Sandbox tool channels](decisions/0020-the-tool-route-is-a-channel-per-sandbox.md)
- [0021: Single-use fetch sandboxes](decisions/0021-a-fresh-sandbox-per-fetch.md)

### Deployment

- [0013: Offsite backup encryption](decisions/0013-host-encrypted-backups.md)
- [0017: Backup publish numbers](decisions/0017-publish-numbers-are-snapshot-tags.md)
