# 0002: The assistant keeps working while a question waits

- Date: 2026-10-07
- Updated: 2026-12-23
- Decided by: the user
- Status: decided

## Decision

Give standing consent for eligible actions through [rules](0059-the-rules-are-the-consent.md). When
the policy asks about an action, nixie records a question in
[the event log](../architecture/platform/event-log.md), and the assistant keeps working while you
decide.

Whoever raises a question declares its choices. A question about an action offers approve, reject or
later. A reject or a later can carry a note, which the asker reads word for word, and an approve
takes none. When you answer later, name a time from now to at most 30 days ahead, and before the
action's own deadline. The question stays open, comes back at that time, and its time to answer
starts again then. A question waits 72 hours for an answer. A change to skills, rules or
instructions waits 14 days, and an operation can set a deadline of its own.

A question's description shows each field as words, as a form with no words of its own, as HTML the
way it will look, or as a stored file by its name and type. You can edit the fields the description
marks editable. An edit can clear other inputs, such as the HTML drawn from the words you change,
and nixie removes them before the schema, the check and the rules see the new input.

A question about a send with an unknown outcome offers retry, happened or drop, except in the cases
in [decision 0019](0019-never-retry-a-possibly-sent-action-blindly.md). A question that a send's
attempt raises, because the service needs something from you, shows the attempt's sentence and the
fields it asks you to fill in. It offers approve, which hands what you filled in to the next
attempt, or reject, which calls the action off. nixie records with each question the version of the
description it showed you. When your answer names an older version, nixie replies `stale`, with the
current description.

The actor that asked can withdraw its question, in work of the same cause. nixie withdraws a
question itself when what its action would use changes, and the asker reads only that the question
was withdrawn.

When a hold covers the action or anything it uses, such as a pause, an approval answers `held`. The
question stays open, and nixie runs the action once nothing holds it, after a restart too. When the
description changed meanwhile, nixie asks again, and the question's time to answer starts again. The
action's own deadline never moves, so a question past that deadline expires at once. A restore drops
each held approval, so nixie asks again.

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
| Hold the tool call in the model's harness     | The harness reported an unknown outcome after its process died while holding the call (2026-10).                 |
| Defer and resume the call in the harness      | The harness resumed only the last deferred call in a parallel batch (2026-10).                                   |
