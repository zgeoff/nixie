# 0002: The assistant keeps working while a question waits

- Date: 2026-10-07
- Updated: 2026-12-20
- Decided by: the user
- Status: decided

## Decision

Give standing consent for eligible actions through [rules](0059-the-rules-are-the-consent.md). When
the policy asks about an action, nixie records a question in
[the event log](../architecture/event-log.md), and the assistant keeps working while you decide.

Whoever raises a question declares its choices. A question about an action offers approve or reject,
and you can edit the fields its description marks editable. A question about a send with an unknown
outcome offers retry, happened or drop. A question that a send's attempt raises, because the service
needs something from you, shows the attempt's sentence and the fields it asks you to fill in. It
offers approve, which hands what you filled in to the next attempt, or reject, which calls the
action off. nixie records with each question the version of the description it showed you. When your
answer names an older version, nixie replies `stale`, with the current description.

When a hold covers the action or anything it uses, such as a pause, an approval answers `held`. The
question stays open, and nixie runs the action once nothing holds it, after a restart too. When the
description changed meanwhile, nixie asks again. A restore drops each held approval, so nixie asks
again.

A late outcome, an expired question and a withdrawn question reach the acting thread through the
outbox. nixie never treats chat or speech as an answer.

## Why

- You can clarify what you want while an action waits.
- After a restart, nixie recovers each question, and each approval a hold keeps, from the log.
- nixie checks the description version, so you answer what you saw.
- The model can misread chat text or speech and mistake outside content for an answer.

## Rejected alternatives

| Option                                        | Why not                                                                                                          |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| End the turn as soon as nixie asks a question | The assistant would have to wait until a later turn to continue other work.                                      |
| Run each action in a single attempt           | nixie can recover from some failures through [safe retries](0019-never-retry-a-possibly-sent-action-blindly.md). |
| Hold the tool call in a Claude Code mod       | Claude Code reported an unknown outcome after its process died while holding the call (2026-10).                 |
| Defer and resume the call through the SDK     | Claude Code resumed only the last deferred call in a parallel batch (2026-10).                                   |
