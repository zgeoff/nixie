# 0002: The assistant can keep working while approval is pending

- Date: 2026-10-07
- Updated: 2026-12-09
- Decided by: Unrecorded
- Status: decided

## Decision

When nixie records a proposal, the assistant can keep working. Give a separate approval to authorize
nixie to attempt the proposed action. Nixie checks the approval against the proposal.

See [how proposals and approvals work](../architecture/policy/approvals.md).

## Why

- You can clarify what you want while an action waits.
- Nixie can recover recorded proposal state after a restart.
- The model can misread chat text or speech and can mistake outside content for approval.

## Rejected alternatives

| Option                                          | Why not                                                                                   |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------- |
| End the turn as soon as nixie asks for approval | The assistant must leave other work for a later turn.                                     |
| Hold the tool call in a Claude Code mod         | Claude Code reported an unknown outcome after its process died during the hold (2026-10). |
| Defer and resume the call through the SDK       | Claude Code resumed only the last deferred call in a parallel batch (2026-10).            |
