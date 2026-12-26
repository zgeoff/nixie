# activity

The Activity page shows each action that nixie took, with its words and the rule behind it. During a
long turn, the conversation shows one short line about what the assistant is doing. After the turn,
you can open each tool it used, and forget what the tool was given and what came back.

## Sub-features

- list: each action has a row, newest first, with who asked for it, how it ended and why it was
  allowed or refused. A forgotten action shows the name of its operation in place of its words.
- contents: press a row to open what the action was given and what came back. The opened row also
  shows the site that a send contacts, such as the push service of a notification. Lines that the
  row shows already are left out. The opened row of a written note shows the note's words, even when
  the note is private. An opened row also says when a program waits for the user's approval, and
  when an approved program has not finished. An opened row has no "Forget".
- forget: in the conversation, press "Used 1 tool" under a turn that ended, open a tool, and press
  "Forget". Then choose "Forget for good" or "Keep". The tool stays in the list, and its words go.
- working-line: beside the spinner, a line appears in a turn that has used a tool and is 6 seconds
  old. It goes when a card waits, when you forget anything, and when the turn ends. After a forget,
  the spinner stays alone until the next turn.

## How a user reaches it

- Open "Activity" in the main navigation, or press "See Activity." on an answered card.
- For the forget and the working line, stay on the conversation while a turn works. The working line
  also needs a model for "Small requests" on `/models`.

## How to drive it

Choose the scripted model for small requests first. The form "Small requests" on `/models` starts at
"Off". Press `End` on its "Model" field to pick the scripted model, which is last, then press "Use
it" by its ref.

Then hold a turn open. Queue a tool use before the turn's reply, such as the notes that `--notebook`
writes:

```wringer
bun verify action script-reply --text 'The count is in.' --notebook '{"title":"Heron count","body":"Four herons.","privateTitle":"Fence","privateBody":"It is low."}' --working-line 'Counting the herons…' --hold-seconds 100
bun verify browser goto /
bun verify browser type --label Message --value 'Write down the heron count.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'Counting the herons'
```

To see the line go, forget an earlier message while the turn is held.

After the turn, stay on the page. Wait for "The count is in.", then click "Used 4 tools" and a
"notebook_write" by their refs, because each button's name starts with an arrow. Press "Forget",
then "Forget for good". Then find the same action on the Activity page, under its operation's name:

```wringer
bun verify browser goto /activity
bun verify browser snapshot --until-text 'notebook.write'
bun verify db query "select seq, kind, erased, payload is null as is_empty from events_log where subject_type = 'kernel.action' order by seq desc limit 12"
```

## Gotchas

- The conversation lists only the tools of a turn that ended while the page was open. A reload drops
  the list, so open the tool before you leave the page.
- When you forget something in the middle of a turn, nixie starts the turn's model request again.
  Queue a second reply before you forget, or the turn fails.
- When a turn never asks for its queued working line, the line stays in the queue and answers the
  next turn's request.
- When you leave the conversation and come back in the same turn, the same line shows again within a
  few seconds.
- The clock that counts the 6 seconds runs at real speed, so wait for the line's text.
