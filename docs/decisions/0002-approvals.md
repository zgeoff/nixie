# 0002: The assistant can keep working while approval is pending

- Date: 2026-10-07
- Updated: 2026-11-14
- Decided by: the user
- Status: decided

## Decision

Give standing consent for eligible actions through [rules](0059-the-rules-are-the-consent.md). Some
actions still require separate approval even when an allow rule matches. When an action needs
approval, nixie records the proposal in the event log. The assistant can keep working while you
decide.

Give a separate approval, for example on the approval card. Nixie checks your answer against the
recorded proposal and action hash. Nixie never treats chat or speech as approval.

When you approve the action, nixie queues or releases it for an attempt. Nixie reports the outcome
through the assistant's inbox.

See [how proposals and approvals work](../architecture/policy/approvals.md).

## Why

- You can clarify what you want while an action waits.
- Nixie can recover recorded proposal state after a restart.
- The model can misread chat text or speech and can mistake outside content for approval.

## Rejected alternatives

| Option                                          | Why not                                                                                                          |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| End the turn as soon as nixie asks for approval | The assistant would have to leave other work for a later turn.                                                   |
| Run each action in a single attempt             | Nixie can recover from some failures through [safe retries](0019-never-retry-a-possibly-sent-action-blindly.md). |
| Hold the tool call in a Claude Code mod         | Claude Code reported an unknown outcome after its process died while holding the call (2026-10).                 |
| Defer and resume the call through the SDK       | Claude Code resumed only the last deferred call in a parallel batch (2026-10).                                   |
