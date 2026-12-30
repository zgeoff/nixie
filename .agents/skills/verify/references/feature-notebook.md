# notebook

Ask the assistant to write a note or checklist, then open it in "Notebook". The user can read and
forget a note. Only the assistant edits its text. Find the assistant's own notes below the other
notes.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- list: `/notebook` lists the notes, 20 to a page, with the textboxes "Words" and "Tags", the button
  "Search" and the checkbox "Show retired". Each entry shows its tags, how many notes link to it and
  when it was edited.
- note-page: a note's page shows its text, its links by type under "Links", the notes that link to
  it under "Linked from", and its versions under "History".
- checklist: a checklist's page groups its items by section, and hides the checked ones until the
  user ticks "Show checked". Removing an item leaves the other item numbers in place.
- versions: each version in "History" opens at its own address. A version after the first shows the
  words that changed under "Changes since the version before".
- own notes: open one of the assistant's own notes from its section or from search results. Search
  results mark the assistant's own notes.
- broken-links: `/notebook/check` lists each link to something the user forgot.
- system: a note belongs to the agent that wrote it. Tick "System" on its page to let every agent
  see it. Its row then says "System".
- whose: with two or more agents, each row names its agent. Pick in the combobox "Whose" to list
  every agent's notes, one agent's or the system ones. With one agent, the page shows neither the
  names nor the combobox.
- forget: the user presses "Forget this note", reads what goes and what stays, and presses "Forget
  for good" or "Keep". The assistant hears of a forgotten note in its next turn, if it could read
  the note.
- forget-asked: the assistant asks to forget a note, and the user presses "Forget note" or "Reject"
  on the card in "Approvals".

## How a user reaches it

- Open "Notebook" in the main navigation, then a note's title.
- Open "Check" on the notebook page, for the broken links.

## How to drive it

Queue a reply that writes a note and one of the assistant's own notes that links to it. Send a
message as the [chat map](feature-chat.md) says, then open the assistant's own note.

```wringer
bun verify action script-reply --notebook '{"title":"Boiler notes","body":"The boiler trips after a cold night.","privateTitle":"Winter diary","privateBody":"Dear diary, it snowed."}' --text 'Both notes are in the notebook.'
bun verify browser goto /notebook
bun verify browser snapshot --until-text 'Boiler notes'
bun verify browser click --role link --name 'Winter diary'
bun verify browser snapshot --until-text 'Dear diary, it snowed.'
```

To find the assistant's own note again, search for a word in its body using "Words". Open the marked
result. Read a note's short ID, such as `nte_4k2p`, on its page.

To make the assistant do anything else to a note, such as edit it or link it, queue the tool call
with `--tool-calls`, and send a message:

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"notebook_write","input":{"title":"Boiler jobs","checklist":[{"text":"Call the plumber"},{"text":"Bleed the valves"}]}}]}' --text 'The list is in the notebook.'
```

When the reply arrives, read the result of `notebook_write` before sending another message. Keep the
short ID, such as `nte_7m2a`, for later calls. Use the checklist example because the last tool call
in the two-note example links the notes.

```wringer
bun verify model input
```

To check off an item, queue the change with that short ID and send a message. Open the note and
check that the item is hidden until you tick "Show checked". Queue the change with
`bun verify action script-reply --tool-calls '{"calls":[{"name":"notebook_edit_checklist","input":{"noteID":"<short ID>","version":1,"changes":[{"check":1}]}}]}' --text 'Checked off.'`.

```wringer
bun verify browser goto /notebook
bun verify browser click --role link --name 'Boiler jobs'
bun verify browser snapshot --until-text 'Bleed the valves'
bun verify browser click --role checkbox --name 'Show checked'
bun verify browser snapshot --until-text 'Call the plumber'
```

To remove a checklist item, queue the same tool with a change such as `{"remove":1}` and the current
checklist version. Send a message, then open the checklist to see the gap in its item numbers. Use
the remaining numbers when you refer to items in later calls.

To make a broken link, link one note to another with `notebook_link`, then forget the note it links
to. Forget a note from its page, and read its events in the log before and after, with the query for
a forget in [Drive this app](../SKILL.md#drive-this-app):

```wringer
bun verify browser click --role button --name 'Forget this note'
bun verify browser snapshot --until-text 'Forget for good'
bun verify browser click --role button --name 'Forget for good'
bun verify browser snapshot --until-text 'The note is forgotten.'
```

Queue a reply and send a message. Check that nixie told the model about the forgotten note with
`bun verify model received --text 'forgot note <short ID>'`.

To have the assistant ask to forget a note, choose a note that still exists. Use the short ID from
its single `notebook_write` call to queue the request. Send a message. Then
[approve the card](feature-approvals.md) and open the note's page again to see that it is gone.
Queue the request with
`bun verify action script-reply --forget-note '<short ID>' --text 'I asked you about that note.'`.

## Gotchas

- Links from the assistant's own notes count in "Linked from" on the target note.
- `--notebook` queues every reply of one turn: the writes, a link between the notes, and the closing
  text.
