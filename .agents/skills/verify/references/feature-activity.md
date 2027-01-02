# activity

The Activity page shows each action that nixie took, with its words and the rule behind it. During a
long turn, the conversation shows one short line about what the assistant is doing. After the turn,
you can open each tool it used, and forget the action's input and result.

## Sub-features

- list: each action has a row, newest first, with who asked for it, how it ended and why it was
  allowed or refused. A forgotten action shows the name of its operation in place of its words.
- contents: press a row to open what the action was given and what came back. The opened row also
  shows the site that a send contacts, such as the push service of a notification. Lines that the
  row shows already are left out. For a note write, check the note's text. For a program, check
  whether it is waiting for approval or still running after approval. The details have no "Forget"
  button.
- forget: open the counts under a reply, expand the tool count and open the call. In "Tool actions",
  choose "Forget". Press "Forget for good" or "Keep". After you confirm, check that Activity hides
  the input and result and that the tool stays in the list.
- working-line: beside the spinner, a line appears in a turn that has used a tool and is 6 seconds
  old. The line disappears when a card waits or the turn ends.

## How a user reaches it

- Open "Gossip". Search for words from a summary or a result. Choose "Still open" to find pending
  actions or use "Who" to filter the actions you have loaded.
- Press "View action" beside a waiting send on `/failures`. Check the expanded row and the earlier
  actions below it. Press "Latest" to return to the newest actions.
- For the forget and the working line, stay on the conversation while a turn works. The working line
  also needs a model for "Working updates" on `/models`.

## How to drive it

Choose a model for the line that describes the work. The form "Working updates" on `/models` starts
at "Off". Press `End` on its "Model" field to pick the scripted model, which is last, then press
"Save" by its ref.

Then hold a turn open. Queue a tool use before the turn's reply, such as the notes that `--notebook`
writes:

```wringer
bun verify action script-reply --text 'The count is in.' --notebook '{"title":"Heron count","body":"Four herons.","privateTitle":"Fence","privateBody":"It is low."}' --working-line 'Counting the herons…' --hold-seconds 100
bun verify browser goto /
bun verify browser type --label Message --value 'Write down the heron count.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'Counting the herons'
```

Forget an earlier message while the turn is held. Check that the turn continues.

Wait for "The count is in." Reload the conversation and press the blocks below that reply. Expand
the tool count and open a notebook write by its ref. In "Tool actions", press "Forget", then "Forget
for good". Check that the note in Notebook still has its text and the transcript still holds the
tool call. Find the erased action's `subject_id` in the query below. Open
`/activity?action=<subject_id>` and check that the action's input and result are gone.

```wringer
bun verify browser click --role link --name Gossip
bun verify browser snapshot --until-text 'notebook.write'
bun verify db query "select seq, subject_id, kind, erased, payload is null as is_empty from events_log where subject_type = 'kernel.action' order by seq desc limit 12"
```

## Gotchas

- When a turn never asks for its queued working line, the line stays in the queue and answers the
  next turn's request.
- When you leave the conversation and come back in the same turn, the same line shows again within a
  few seconds.
- The clock that counts the 6 seconds runs at real speed, so wait for the line's text.
