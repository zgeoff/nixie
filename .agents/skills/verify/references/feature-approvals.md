# approvals

nixie holds a call that no rule allows, or that a rule asks about, until the user answers it on the
approvals page.

## Sub-features

- card: each held call has a card with "Approve", or the action's own name, "Reject" and "Ask me
  later".
- edit: the user changes the card's text before approving.
- always-allow: the user saves a rule from the card, under "Remember a permission". That takes a
  passkey.
- mandate: a card for a set of rules, as the [rules map](feature-rules.md) says.
- hidden-tab: what the card does when the user comes back to its tab. Can't be driven: what blocks
  it is in the [chat map](feature-chat.md).

## How a user reaches it

- Open "Approvals" in the main navigation, or "Answer in Approvals" under the conversation.

## How to drive it

No starter rule allows the forget of a note, so nixie always holds that call. Write a note as the
[notebook map](feature-notebook.md) says, and queue
`action script-reply --forget-note <note ID> --text '<reply>'`. Send a message as the
[chat map](feature-chat.md) says, then queue the reply for the turn that your answer starts, and
answer:

```wringer
bun verify proposals --tool notebook.forget
bun verify action script-reply --text 'Thanks, I have your answer.'
bun verify browser goto /approvals
bun verify browser click --role button --name 'Forget note'
bun verify db query "select operation, state from kernel_actions where operation = 'notebook.forget' order by asked_at_ms desc limit 1"
bun verify model received --text 'Approved by your human'
```

A task's card has "Edit" and "Remember a permission", which a forget has not. To hold one, save the
rule `allow-tasks` without `tasks.create` in its `effects`, as the [rules map](feature-rules.md)
says. Queue a task as the [tasks map](feature-tasks.md) says, and send a message. Edit the brief,
and approve the task:

```wringer
bun verify browser goto /approvals
bun verify browser click --role button --name Edit
bun verify browser type --role textbox --name Brief --value 'Write down the harbour tides.'
bun verify browser click --role button --name Approve
bun verify browser snapshot --until-text 'nixie ran it'
```

Hold a second task to save a permission from its card:

```wringer
bun verify browser goto /approvals
bun verify browser click --text 'Remember a permission'
bun verify browser click --role button --name 'Always allow'
```

## Gotchas

- Each answer, "Ask me later" too, starts a turn of the conversation, so queue its reply before you
  answer.
- Add a passkey, as the [sign-in map](feature-sign-in.md) says, before you press "Always allow".
- Run `up --restart` after you change `allow-tasks` or save a permission, because the other maps
  need the starter rules.
- "Reject" and "Ask me later" have the same name on every card, so press them by ref when several
  calls wait.
