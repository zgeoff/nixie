# nixie documentation

## Architecture

- [Code layout](architecture/code-layout.md): the workspace folders, the package tags and the checks
  that hold each boundary.

## Decisions

Each record holds a choice the user agreed, with its reason. A record written before the rebuild
links the architecture docs of that time at the last commit that held them.

- [0001: nixie owns durable task execution](decisions/0001-durable-layer.md)
- [0002: The assistant can keep working while approval is pending](decisions/0002-approvals.md)
- [0003: Parse model provider responses in a sandbox](decisions/0003-sdk-placement.md)
- [0004: nixie owns the rule engine](decisions/0004-rule-engine.md)
- [0005: The conversation carries no taint flag](decisions/0005-untrusted-conversation.md)
- [0006: nixie's own client handles conversation and approvals](decisions/0006-own-client.md)
- [0007: Forget a memory item by destroying its keys](decisions/0007-crypto-shredding.md)
- [0008: You set the rules for memory writes](decisions/0008-memory-write-review.md)
- [0009: The assistant calls external MCP tools through nixie's proxy](decisions/0009-mcp-proxy.md)
- [0010: Deployments use their own OAuth clients for connectors](decisions/0010-oauth-clients.md)
- [0011: SQLite for application state on one host](decisions/0011-sqlite-on-one-host.md)
- [0012: The host gateway caps model spending only where the provider cannot](decisions/0012-spending-stop.md)
- [0013: Encrypt offsite backups on the host](decisions/0013-host-encrypted-backups.md)
- [0014: Let the speech model answer calls directly](decisions/0014-voice-pipeline.md)
- [0015: nixie compacts conversation sessions](decisions/0015-own-compaction.md)
- [0016: Trust your definitions to widen permissions](decisions/0016-trust-the-definitions-repo.md)
- [0017: Store backup publish numbers in snapshot tags](decisions/0017-publish-numbers-are-snapshot-tags.md)
- [0019: nixie limits retries when an action has no recorded result](decisions/0019-never-retry-a-possibly-sent-action-blindly.md)
- [0020: A sandbox calls tools over its own channel](decisions/0020-the-tool-route-is-a-channel-per-sandbox.md)
- [0021: Keep fetch sandboxes single-use](decisions/0021-a-fresh-sandbox-per-fetch.md)
- [0023: A memory topic has no ID](decisions/0023-a-topic-has-no-id.md)
- [0024: Task definition Undo is for the user](decisions/0024-only-the-user-undoes-a-definition-change.md)
- [0025: Directly started tasks need `memory: read` to open kept moments](decisions/0025-memory-read-gates-moment-read.md)
- [0057: Opt-in switches for server features](decisions/0057-every-optional-feature-has-a-switch.md)
- [0059: You give nixie standing consent through rules](decisions/0059-the-rules-are-the-consent.md)
- [0060: One model harness on the event log](decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)
- [0061: A job's yes is a rule change](decisions/0061-a-jobs-yes-is-a-rule-change.md)
