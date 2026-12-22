# notebook

The notebook pages show what the assistant wrote with its notebook tools. The user reads the notes
there and never changes a note's text. The list shows the newest edit first, and a note's page shows
its body, links and history. A private note never shows in the list. A note the assistant retired
stays hidden until the user asks for retired notes.

## Sub-features

- list: `/notebook` shows the heading "Notebook", the textboxes "Words" and "Tag", the button
  "Search", the checkbox "Show retired notes" and the list "Notes". Each entry shows its tags, its
  version and when it was edited.
- note-page: a note's page shows the title, its ID, its version, the tags, the body, and the region
  "History". It shows the region "Links" only when the note has a link to a note that isn't private.
  Can't be driven: `--notebook` links the note to a private one.
- private: a private note is left out of the list. Can't be driven from the page: no link leads to
  one.
- retired: "Show retired notes" lists the notes that `notebook.retire` hid.
- forget: "Forget this note" on a note's page removes the whole note, retired or not.

## How a user reaches it

- Open "Notebook" in the main navigation.

## How to drive it

Queue a reply that writes a plain note and a private one, and send a message as the
[chat map](feature-chat.md) says:

```wringer
bun verify action script-reply --notebook '{"title":"Boiler notes","body":"The boiler trips after a cold night.","privateTitle":"Winter diary","privateBody":"Dear diary, it snowed."}' --text 'Both notes are in the notebook.'
bun verify browser goto /notebook
bun verify browser click --role link --name 'Boiler notes'
bun verify browser snapshot --until-text 'The boiler trips after a cold night.'
```

Read on the list that the private note is left out. To search, type a word of the title into "Words"
and press "Search". The note's page shows its ID, such as `nte_4k2p`. To retire the note, queue
`action script-reply --retire-note <note ID> --text '<reply>'` and send a message. Then find the
note on the list:

```wringer
bun verify browser goto /notebook
bun verify browser click --role checkbox --name 'Show retired notes'
bun verify browser snapshot --until-text 'Boiler notes'
```

Forget the note from its page, and read the erasure beyond it:

```wringer
bun verify browser click --role link --name 'Boiler notes'
bun verify browser click --role button --name 'Forget this note'
bun verify browser snapshot --until-text 'Forget for good'
bun verify browser click --role button --name 'Forget for good'
bun verify browser snapshot --until-text 'The note is forgotten.'
bun verify db query "select operation, state from kernel_actions where operation = 'notebook.forget' order by asked_at_ms desc limit 1"
```

## Gotchas

- `--notebook` queues 4 replies: the writes, a link between the notes, and the closing text.
- The assistant can ask to forget a note too. That call waits for you, as the
  [approvals map](feature-approvals.md) says.
