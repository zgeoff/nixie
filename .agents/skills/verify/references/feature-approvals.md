# approvals

When no rule allows a call the model makes, or a rule asks, nixie holds the call until the user
answers it on the approvals page. Nothing runs while the call waits. Once the user approves it,
nixie runs the call, and the model reads its outcome in a turn of its own. No starter rule allows
the forget of a note, so nixie always holds that call.

## Sub-features

- empty: with nothing waiting, the page says "Nothing waits for your approval."
- notice: the conversation shows how many actions wait, with the link "Answer in Approvals".
- card: each held call has a region "Question <operation>", which says what the call does, why nixie
  held it, who asked, where it came from and the deadline.
- approve: the first button carries the action's own name, such as "Forget note", or "Approve". The
  card then says that nixie ran the call.
- forget: once a forget has run, its card shows the button's name in place of the text it erased.
- edit: "Edit" turns the card's text into textboxes, and "Approve" then runs the call with your
  text. The card then shows your text in place of the textboxes. A card with no text to change, such
  as the forget of a note, has no "Edit".
- always-allow: "Remember a permission" opens on the rule that nixie would save. "Always allow"
  saves that rule and approves the call. Not every card offers one.
- passkey: "Approve" on a mandate waits for the user's passkey, because it gives nixie more freedom.
  With "Not now", the mandate stays unapproved. "Always allow" approves the call at once, then waits
  for the passkey to save the rule. With "Not now", the card says that the rule was not saved.
  "Approve" on an ordinary call takes no passkey.
- reject: "Reject" ends the call, and sends the model the note you typed.
- later: "Ask me later" offers times, and nixie asks again then. The card stays on the page, and you
  can still answer it.
- hidden-tab: when the user comes back to a tab with a card, the card's buttons are off until the
  page has read the open approvals again. Read in the [chat map](feature-chat.md) what the page
  shows meanwhile. Can't be driven: what blocks it is in the chat map.
- mandate: a card for a set of rules, as the [rules map](feature-rules.md) says.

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

Then read the answer and the call's effect beyond the page. Check that your call has left
`data.proposals`, that its action is settled, and that a model request holds the news that you
approved it:

```wringer
bun verify proposals --tool notebook.forget
bun verify db query "select operation, state from kernel_actions where operation = 'notebook.forget' order by asked_at_ms desc limit 1"
bun verify model received --text 'Approved by your human'
```

For the other answers, hold a new call each time. Type a note into the textbox "Note (optional),
sent with a reject or a later", press "Reject", and read the note in `bun verify model input` once
the next turn has run. Press "Ask me later", then a time such as "In 1 hour".

To edit a call or save a permission, hold the creation of a task, whose card offers both. Open the
rule `allow-tasks`, and save a draft whose `effects` leave out `tasks.create`, as the
[rules map](feature-rules.md) says. Queue a task as the [tasks map](feature-tasks.md) says, then one
more plain reply for the turn that your answer starts, and send a message. Edit the brief on the
card, approve the call, and read that the task was given your words:

```wringer
bun verify browser goto /approvals
bun verify browser click --role button --name Edit
bun verify browser type --role textbox --name Brief --value 'Write down the harbour tides.'
bun verify browser click --role button --name Approve
bun verify browser snapshot --until-text 'nixie ran it'
bun verify model received --text 'Write down the harbour tides.'
```

To save a permission, hold another task with a new name. The dialog "Add a passkey" opens only while
nixie holds no passkey, as the [sign-in map](feature-sign-in.md) says, so leave out its two lines
when nixie holds one:

```wringer
bun verify browser goto /approvals
bun verify browser click --text 'Remember a permission'
bun verify browser click --role button --name 'Always allow'
bun verify browser snapshot --until-text 'dialog "Add a passkey"'
bun verify browser click --role button --name 'Add a passkey'
bun verify browser snapshot --until-text 'nixie ran it'
```

Read the new rule on the rules page. Then queue one more task, and read that it starts with no card.

## Gotchas

- Run `up --restart` after you change `allow-tasks` or save a permission. Both last until then, and
  you need the starter rules for the other maps.
- Each answer, "Ask me later" too, starts a turn of the conversation, so queue its reply before you
  answer.
- After an answer, the page shows the outcome until you reopen the page.
- The two buttons "Reject" and "Ask me later" have the same name on every card, so press them by ref
  when several calls wait.
