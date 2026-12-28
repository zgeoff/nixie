# notebook

The assistant writes notes and checklists with its notebook tools, and the user reads them on the
notebook pages. The user can forget a note there, and never changes its text. These pages leave a
private note out until the user turns on "Show private", and keep its text closed until the user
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
- forget: the user presses "Forget this note", reads what goes and what stays, and presses "Forget
  for good" or "Keep". The assistant hears of it in its next turn.
- forget-asked: the assistant asks to forget a note, and the user presses "Forget note" or "Reject"
  on the card in "Approvals".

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

Before you tick "Show private", check that the list leaves the private note out. Read a note's short
ID, such as `nte_4k2p`, on its page.

To make the assistant do anything else to a note, such as edit it or link it, queue the tool call
with `--tool-calls`, and send a message:

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"notebook_write","input":{"title":"Boiler jobs","checklist":[{"text":"Call the plumber"},{"text":"Bleed the valves"}]}}]}' --text 'The list is in the notebook.'
```

When the reply arrives, read the result of `notebook_write` before sending another message. Keep the
short ID, such as `nte_7m2a`, for later calls. The two-note example ends with a link, so use the
single write above to get the write result.

```wringer
bun verify model input
```

To check an item, queue the change with that short ID and send a message. Then open the note. The
page leaves the checked item out until you tick "Show checked":

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"notebook_edit_checklist","input":{"noteID":"<short ID>","version":1,"changes":[{"check":1}]}}]}' --text 'Checked off.'
bun verify browser goto /notebook
bun verify browser click --role link --name 'Boiler jobs'
bun verify browser snapshot --until-text 'Bleed the valves'
bun verify browser click --role checkbox --name 'Show checked'
bun verify browser snapshot --until-text 'Call the plumber'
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

To check that the assistant hears of it, queue a reply, send a message, and count the model's
requests that name the note by its short ID. Expect more than 0:

```wringer
bun verify model received --text 'forgot note <short ID>'
```

To have the assistant ask to forget a note, use the short ID from a single write of a note that
still exists. Queue the request and send a message. Then approve the card as the
[approvals map](feature-approvals.md) says, and open the note's page again. Expect "No note has this
ID.":

```wringer
bun verify action script-reply --forget-note '<short ID>' --text 'I asked you about that note.'
```

## Gotchas

- When your change touches private notes, look for the private note's words, with "Show private"
  off, in the list, a search, the page of a note linked with it, and "Check". Expect to find none
  there. Do expect them on the note's card in `/approvals`, in `/activity` and in a tool's details
  in the conversation.
- `--notebook` queues every reply of one turn: the writes, a link between the notes, and the closing
  text.
- The address holds "Show private". When you open a page by its plain address, "Show private" is
  off.
