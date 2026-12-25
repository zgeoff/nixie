# notebook

The assistant writes notes and checklists with its notebook tools, and the user reads them on the
notebook pages. The user can forget a note there, and never changes its text. A private note stays
out of sight until the user turns on "Show private", and its text stays closed until the user
presses "Open".

## Sub-features

- list: `/notebook` lists the notes, 20 to a page, with the textboxes "Words" and "Tags", the button
  "Search" and the checkboxes "Show private" and "Show retired". Each entry shows its tags, how many
  notes link to it and when it was edited.
- note-page: a note's page shows its text, its links by type under "Links", the notes that link to
  it under "Linked from", and its versions under "History".
- checklist: a checklist's page groups its items by section, and hides the checked ones until the
  user ticks "Show checked".
- versions: each version in "History" opens at its own address. A version after the first shows the
  words that changed under "Changes since the version before".
- private: with "Show private" off, the lists, the counts and the searches leave a private note out,
  and a user who opens its address sees only that the note is private.
- broken-links: `/notebook/check` lists each link to something the user forgot.
- damaged: a note whose record can't be read stays in the list, and the user can still forget it.
  Can't be driven: no command damages a record.
- forget: the user presses "Forget this note", reads what goes and what stays, and presses "Forget
  for good" or "Keep".

## How a user reaches it

- Open "Notebook" in the main navigation, then a note's title.
- Open "Check" on the notebook page, for the broken links.

## How to drive it

Queue a reply that writes a plain note and a private one that links to it, and send a message as the
[chat map](feature-chat.md) says. Then open the private note:

```wringer
bun verify action script-reply --notebook '{"title":"Boiler notes","body":"The boiler trips after a cold night.","privateTitle":"Winter diary","privateBody":"Dear diary, it snowed."}' --text 'Both notes are in the notebook.'
bun verify browser goto /notebook
bun verify browser snapshot --until-text 'Boiler notes'
bun verify browser click --role checkbox --name 'Show private'
bun verify browser click --role link --name 'Winter diary'
bun verify browser click --role button --name 'Open'
bun verify browser snapshot --until-text 'Dear diary, it snowed.'
```

Before you tick "Show private", read the list, which leaves the private note out. A note's page
shows its short ID, such as `nte_4k2p`.

To make the assistant do anything else to a note, such as edit it or link it, queue the tool call
with `--tool-calls`, and send a message:

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"notebook_write","input":{"title":"Boiler jobs","checklist":[{"text":"Call the plumber"}]}}]}' --text 'The list is in the notebook.'
```

To make a broken link, link one note to another with `notebook_link`, then forget the note it links
to. Forget a note from its page, and read its events in the log before and after, with the query for
a forget in [Drive this app](../SKILL.md#drive-this-app):

```wringer
bun verify browser click --role button --name 'Forget this note'
bun verify browser snapshot --until-text 'Forget for good'
bun verify browser click --role button --name 'Forget for good'
bun verify browser snapshot --until-text 'The note is forgotten.'
```

## Gotchas

- When your change touches private notes, look for the private note's words, with "Show private"
  off, in the list, a search, the page of a note linked with it, "Check", `/activity` and
  `/approvals`.
- `--notebook` queues 4 replies: the writes, a link between the notes, and the closing text.
- The address holds "Show private". When you open a page by its plain address, "Show private" is
  off.
- The assistant can ask to forget a note too. That call waits for the user, as the
  [approvals map](feature-approvals.md) says.
