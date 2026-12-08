# notebook

The notebook pages show what the assistant wrote with its notebook tools. The user reads the notes
there and never changes a note's text. The list shows the newest edit first, and a note's page shows
its body, links, backlinks and history. A private note stays hidden, and its body folded, until the
user asks for it. A note the assistant retired stays hidden until the user asks for retired notes.

## Sub-features

- list: `/notebook` shows the heading "Notebook", the searchbox "Search notes", the textbox "Tags",
  the checkboxes "Show private" and "Show retired", the link "Check" and the list "Notes". Each
  entry shows its tags, when it was updated and its backlinks.
- note-page: a note's page shows the title, "Version <n> of <m>", the tags, whether the assistant
  has read it, the body, and the regions "Links", "Backlinks" and "History".
- private: "Show private" adds `?private=1` and writes nothing. A private note's page says "The
  assistant marked this note private. Its body is folded.", and "Open" shows the body and writes one
  `notebook.private_opened` record.
- retired: "Show retired" adds `?retired=1` and lists the notes that `notebook.retire` hid.
- forget: "Forget" on a note's page removes the whole note, retired or not.

## How a user reaches it

- Open "Notebook" in the main navigation.

## How to drive it

Queue a reply that writes a plain note and a private one, and send a message as the `chat` map says:

```wringer
bun verify action script-reply --notebook '{"title":"Boiler notes","body":"The boiler trips after a cold night.","privateTitle":"Winter diary","privateBody":"Dear diary, it snowed."}' --text 'Both notes are in the notebook.'
bun verify browser goto /notebook
bun verify browser click --role link --name 'Boiler notes'
```

Show the private note, open it, and read the record:

```wringer
bun verify browser goto /notebook
bun verify browser click --role checkbox --name 'Show private'
bun verify browser click --role link --name 'Winter diary'
bun verify browser click --role button --name Open
bun verify db query "select count(*) as opened from records where kind = 'notebook.private_opened'"
```

## Gotchas

- `--notebook` queues 4 replies: the writes, a link between the notes, and the closing text.
- The test clock starts in 1970, so "Updated" shows a 1970 date.
