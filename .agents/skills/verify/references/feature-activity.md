# activity

The Activity page shows each action that nixie took, with its words and the rule behind it. During a
long turn, the conversation shows one short line about what the assistant is doing.

## Sub-features

- list: each action has a row, newest first, with who asked for it, how it ended and why it was
  allowed or refused. A private or forgotten action shows the name of its operation in place of its
  words.
- contents: press a row to open what the action was given and what came back.
- forget: press "Forget" in an opened row, then choose "Forget for good" or "Keep". A forgotten row
  stays, and its words go.
- one-row: `/activity?action=<action ID>` shows that action alone, already open, above the link
  "Show everything nixie did". An answered card on Approvals links there.
- working-line: beside the spinner, a line appears in a turn that has used a tool and is 6 seconds
  old. It goes when a card waits, when you forget anything, and when the turn ends. After a forget,
  the spinner stays alone until the next turn.

## How a user reaches it

- Open "Activity" in the main navigation, or press "See it in Activity." on an answered card.
- For the working line, choose a model for "Small requests" on `/models`, then stay on the
  conversation while a turn works.

## How to drive it

Choose the scripted model for small requests first. The form "Small requests" on `/models` starts at
"Off". Press `End` on its "Model" field to pick the scripted model, which is last, then press "Use
it" by its ref.

Then hold a turn open. Queue a tool use before the turn's reply, such as the notes that `--notebook`
writes:

```wringer
bun verify action script-reply --text 'The count is in.' --notebook '{"title":"Heron count","body":"Four herons.","privateTitle":"Fence","privateBody":"It is low."}' --working-line 'Counting the herons…' --hold-seconds 40
bun verify browser goto /
bun verify browser type --label Message --value 'Write down the heron count.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'Counting the herons'
```

To see the line go, forget an earlier message while the turn is held.

After the turn, read its rows, and find the ID of an action:

```wringer
bun verify browser goto /activity
bun verify browser snapshot --until-text 'Write a note'
bun verify db query "select seq, subject_id from events_log where kind = 'kernel.action-started' order by seq desc limit 5"
```

Open one action by its `subject_id` with `browser goto '/activity?action=<subject_id>'`, in quotes,
because the shell reads a bare `?` as a pattern. Then press "Forget", and "Forget for good".

## Gotchas

- When you forget something in the middle of a turn, nixie starts the turn's model request again.
  Queue a second reply before you forget, or the turn fails for want of one.
- A line that the turn never asked for stays in the queue, and answers the next turn's request.
- When you leave the conversation, its line ends. After you come back, no line shows until the
  assistant uses another tool.
- The clock that counts the 6 seconds runs at real speed, so wait for the line's text.
