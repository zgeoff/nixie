# approvals

When no rule allows a call the model makes, or a rule asks, nixie holds the call until the user
answers it on the approvals page. Nothing runs while the call waits. Once the user approves it,
nixie runs the call, and the model reads its outcome in a turn of its own. No starter rule allows
the forget of a note, so that call always asks.

## Sub-features

- empty: with nothing waiting, the page says "Nothing waits for your approval."
- notice: the conversation shows how many actions wait, with the link "Answer in Approvals".
- card: each held call has a region "Question <operation>", which says what the call does, why nixie
  held it, who asked, where it came from and the deadline.
- approve: the first button carries the action's own name, such as "Forget note", or "Approve". The
  card then says that nixie ran the call.
- reject: "Reject" ends the call, and sends the model the note you typed.
- later: "Ask me later" offers times, and nixie asks again then. The card stays on the page, and you
  can still answer it.
- mandate: a card for a set of rules, which the [rules map](feature-rules.md) covers.

## How a user reaches it

- In the conversation, ask the model to make a call that no rule allows.
- Open "Approvals" in the main navigation, or "Answer in Approvals" under the conversation.

## How to drive it

With nothing waiting, read the empty page:

```wringer
bun verify browser goto /approvals
bun verify browser snapshot --until-text 'Nothing waits for your approval.'
```

To hold a call, write a note as the [notebook map](feature-notebook.md) says, and read its ID on the
note's page. Queue a reply that asks to forget it with
`action script-reply --forget-note <note ID> --text '<reply>'`, then send a message as the
[chat map](feature-chat.md) says. Read the held call, and queue the reply for the turn that the
answer starts:

```wringer
bun verify proposals --tool notebook.forget
bun verify action script-reply --text 'Thanks, I have your answer.'
```

Answer it on the page, the way the user does:

```wringer
bun verify browser goto /approvals
bun verify browser click --role button --name 'Forget note'
bun verify browser snapshot --until-text 'nixie ran it'
```

Then read the answer and the call's effect beyond the page. Your call has left `data.proposals`, and
its action is settled:

```wringer
bun verify proposals --tool notebook.forget
bun verify db query "select operation, state from kernel_actions where operation = 'notebook.forget' order by asked_at_ms desc limit 1"
```

For the other answers, hold a new call each time. Type a note into the textbox "Note (optional),
sent with a reject or a later", press "Reject", and read the note in `bun verify model input` once
the next turn has run. Press "Ask me later", then a time such as "In 1 hour".

## Gotchas

- Each answer, "Ask me later" too, starts a turn of the conversation, so queue its reply before you
  answer.
- After an answer, the page shows the outcome until you reopen the page.
- The two buttons "Reject" and "Ask me later" have the same name on every card, so press them by ref
  when several calls wait.
