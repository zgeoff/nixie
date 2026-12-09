# 0002: The assistant can keep working while approval is pending

- Date: 2026-10-07
- Updated: 2026-11-14
- Decided by: Unrecorded
- Status: decided

## Decision

When an action needs your approval, nixie records a proposal and the assistant can keep working. You
can authorize an attempt only through a separate approval that nixie checks against the proposal.

## Why

- You can clarify what you want while an action waits.
- Nixie keeps the proposal and any answer across restarts.
- The model can misread chat text or speech, and outside content can look like an approval.

## Rejected alternatives

| Option                                          | Why not                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------ |
| End the turn as soon as nixie asks for approval | The assistant must stop even when it has other work it can do.                 |
| Hold the tool call in a Claude Code mod         | After a restart, nixie cannot determine the call's outcome (measured 2026-10). |
| Defer and resume the call through the SDK       | The session waits for your answer before it can continue.                      |
