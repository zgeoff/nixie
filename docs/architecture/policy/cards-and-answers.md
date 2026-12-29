# Cards and answers

When the assistant needs the user's approval, nixie shows a card describing the proposed action. The
user can keep talking to the assistant, then answer on another device. Before acting on a yes, the
server checks that the proposal still matches what the user saw.

```mermaid
flowchart TD
    Card[Open card] -->|Put off| Later[Ask again later]
    Later --> Card
    Card -->|Reject, expire or withdraw| Closed[Closed without approval]
    Card -->|Approve| Check{Still the same proposal?}
    Check -->|No| Review[Review the current proposal]
    Check -->|Yes| Pause{Work paused?}
    Pause -->|Yes| Hold[Keep the answer]
    Hold -->|Resume| Check
    Pause -->|No| Accept[Accept one answer]
    Accept --> Work[Continue the action]
```

The server keeps the question behind the card with the [action](actions.md) that needs an answer.
The [rules](rules.md) decide when to ask. A card can also ask what happened to a [send](sends.md)
whose reply never arrived.

## The card the user saw

Suppose the user opens a card on a phone, then edits the relevant vault entry on a laptop. The edit
withdraws questions that depend on that entry. Otherwise the user might approve using a different
password from the one they meant to use.

Even when the question stays open, the server compares the version on the device with a fresh
description of the action. If the description has changed, the old card can't authorise the new
action. If two devices answer at once, the first answer the server accepts settles the question. The
other device can learn the outcome. A single press that approves several routine cards answers each
separately, so an outdated card doesn't block the others.

An approval or a request to send again needs the same [proof of presence](devices.md) as the action
it would allow. Rejecting an action lets nothing proceed, so it needs no tap. Putting off a question
moves the time the user will see it again, but can't move the action's own deadline.

## Which cards are waiting

The assistant can check `proposals_list` before asking again. Omitting `by` lists every waiting
card, including questions from tasks and cards the user has already seen. The assistant can use
`by: me` for its own proposals across threads and calls, or `by: others` for proposals from other
actors. It can filter any of these lists by tool. Each card carries its short ID, whether the user
saw it and who asked when that information is available. The assistant can withdraw its own
proposals by short ID. The user answers the cards.

## What the user approved

The user can change the fields the card offers for editing. The server checks the revised request
again. If the user needs to tap a passkey before anything can start, the card stays open and the
attempted edits don't count as an answer.

Once the server accepts the approval, it keeps the edits with it. An action can fail after that
point. The assistant can still tell which version the user approved, and a second press can't start
the work again. If the user forgets the action, nixie erases its record of the edits. Earlier
answers and notices can still contain copies.

If the user rejects an action and the same [task run](../assistant/tasks.md) requests exactly that
action again, the server returns the rejection if the rules would ask again. For future work,
similar answers can inform a [suggestion to save a rule](rules.md#permission-for-later-actions). A
failure to record an answer for suggestions doesn't undo the answer itself.

When the user approves a Google or tool server sign-in in the browser, nixie opens the sign-in page
in that browser. When the user approves device enrolment, nixie shows the code on the card in the
approving browser. Only the approving browser receives those sign-in addresses and enrolment codes.
nixie omits them from the activity record and shows the assistant marks in place of those values.

## Answers held in a pause

If work is paused, nixie keeps an approval with its edits and proof of presence but leaves the
question open. The user can change their mind. A new answer replaces the held one, and a rejection
takes effect at once.

On resuming, the server checks the proposal again using the time the user answered. If the card has
changed, the passkey has been revoked or a later rule forbids the action, nixie asks again. A
[restored backup](../platform/backups.md) loses held approvals because the server can't tell what
happened after it made the copy.

## Which questions disappear

An agent can withdraw a waiting approval request from any thread. Before closing the card, nixie
checks that the agent asked for the action.

Forgetting a picture on a card leaves the question open. The server still checks what the user would
approve, so a missing picture can change whether the action can go ahead.

Forgetting the [action itself](actions.md) closes its open questions, even a question about a
[send](sends.md) that might have reached its destination. Closing that question can't establish
whether the message arrived.
