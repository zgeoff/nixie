# approvals

When an ask rule matches a tool call the model makes, nixie holds the call until the user answers it
on the approvals page. Nothing runs while the call waits. Once the user approves it, nixie runs the
call, and the model reads its outcome in a turn of its own. The test build starts with the starter
rules that the Compose recipe ships, whose rule `ask-permanent-deletes` holds every call that
deletes, such as `forget.message`.

## Sub-features

- empty: with nothing waiting, check for the empty state on the approvals page.
- held-call: on `/proposals`, find the risk group, such as "Routine", then the task that made the
  call. Check that the entry is collapsed.
- card: expand the entry to check the input, why nixie held the call, the task and the deadline. The
  user can approve the call once, defer it or decline it.
- permissions: when the user can save a permission, expand "Remember a permission" to see the
  choices. Check that the call still waits until the user chooses an answer. For site permissions,
  see the [places map](feature-places.md). For "Always allow", see the
  [phone map](feature-phone.md).
- batch: each routine entry has a "Select" checkbox, and the group has "Approve selected" and
  "Approve all routine".
- approve: once the user approves a call, nixie runs it and the model reads the outcome. For
  `forget.message`, the erased message leaves the conversation page.
- decline: press "Decline" to settle the proposal. Check that the model reads the decline on its
  next turn.
- links: check the links to "Mandates" and "Rules" with the [mandates map](feature-mandates.md) and
  the [rules map](feature-rules.md).

## How a user reaches it

- In the conversation, ask the model to make a call that an ask rule holds.
- Open "Proposals" in the main navigation and expand the entry. For a browser click or fill, press
  "Allow once" as the [computer map](feature-computer.md) describes.

## How to drive it

With nothing waiting, read the empty page:

```wringer
bun verify browser goto /proposals
bun verify browser snapshot
```

To hold a call on `local`, send a message as the [chat map](feature-chat.md) says, so the
conversation has one to erase, and read its sequence with the query below. Queue a reply that calls
`forget.message` on it with `action script-reply --forget-message <sequence> --text '<reply>'`, then
send another message. Read the held call, and queue the reply for the turn that the answer starts:

```wringer
bun verify db query "select sequence, payload from records where kind = 'owner_message' order by sequence desc limit 1"
bun verify proposals --tool forget.message
bun verify action script-reply --text 'Thanks, I have your answer.'
```

Answer it on the page, the way the user does: open `/proposals`, expand the entry, and press the
button.

```wringer
bun verify browser goto /proposals
bun verify browser click --role button --name 'Run forget.message'
```

Then read the answer and the call's effect beyond the page. Your call has left `data.proposals`, its
proposal row is approved, and the records hold its settlement, outcome and erasure:

```wringer
bun verify proposals --tool forget.message
bun verify db query "select state from proposals where family = 'action'"
bun verify db query "select kind from records where kind in ('proposals.settled', 'action.outcome', 'erasure.finished') order by sequence desc limit 3"
```

## Gotchas

- Read only the `proposals` rows whose `family` is `action`. The table also holds rule changes and
  memory proposals from an older release.
- After an answer, the page shows the outcome until you reopen the page.
