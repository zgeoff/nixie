# approvals

When an ask rule matches a tool call the model makes, nixie holds the call until the user answers it
on the approvals page. Nothing runs while the call waits. Once the user approves it, nixie runs the
call, and the model reads its outcome in a turn of its own. The test build starts with the starter
rules that the Compose recipe ships, whose rule `ask-permanent-deletes` holds every call that
deletes, such as `forget.message`.

## Sub-features

- empty: with nothing waiting, the approvals page says so.
- held-call: the approvals page, `/proposals`, lists the call under its risk group, such as
  "Routine", then under the task that made it, as a collapsed entry.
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
- decline: "Decline" settles the proposal, and the model's next turn reads the decline.
- links: the page links "Mandates" and "Rules", which the [mandates map](feature-mandates.md) and
  the [rules map](feature-rules.md) cover.

## How a user reaches it

- The model calls a tool that an ask rule holds, during a turn of the conversation.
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

- The `proposals` table also holds rule changes and, from an older release, memory proposals: read
  the rows whose `family` is `action`.
- After an answer, the page keeps the entry, marked as approved, until you open it again.
