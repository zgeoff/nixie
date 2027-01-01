# moments

A moment is a stretch of the conversation that the assistant kept under a title. It still shows the
exact words, and what each tool returned, after nixie drops old tool results. The user can add a
note to it, and a model can add a reflection.

## Sub-features

- kept-line: the turn that kept a moment ends with the line "Kept a moment", the link "Open" and an
  offer to add a note. "Skip" closes the offer in this browser for good.
- list: `/moments` shows the textbox "Words", the button "Search", the checkbox "Show retired
  moments", the button "Export" and the list "Moments".
- moment-page: a moment's page shows the title, the regions "Your note", "Reflections", "Linked
  memories" and "The conversation", and the buttons "Move the edges" and "Forget this moment". A
  tool use opens to the words that the moment kept.
- linked-memories: "Link a memory" searches the memories by their words and links the one that the
  user picks. Each linked memory shows its short ID as a link to its page, its words and "Remove the
  link".
- system: a moment belongs to the agent that kept it. Tick "System" on its page to let every agent
  see it. Its row then says "System".
- whose: with two or more agents, each row names its agent. Pick in the combobox "Whose" to list
  every agent's moments, one agent's or the system ones. With one agent, the page shows neither the
  names nor the combobox.
- retired: a moment that the assistant retired leaves the list. "Show retired moments" brings it
  back.
- forget: forget a message from the page and check for a gap in the moment. Press "Forget this
  moment" and confirm. You can still open the conversation.

## How a user reaches it

- Press "Open" on the line under the turn that kept the moment.
- Open "Moments" in the main navigation.

## How to drive it

Send a message and have the assistant save a memory in its reply. Follow the
[memory map](feature-memory.md). Queue the reply below and send a second message as shown in the
[chat map](feature-chat.md). Count log entries for `messages`. A delivery can have its own entry.

```wringer
bun verify action script-reply --keep-moment '{"title":"How the garden gets watered","messages":4}' --text 'Kept it.'
bun verify browser snapshot --until-text 'Kept a moment'
bun verify browser click --role link --name 'Open'
bun verify browser snapshot --until-text 'Forget this moment'
```

On the moment's page, look for both messages and open the tool use between them. To check what
remains after you forget a memory, keep a moment that includes a `memory_recall` call. Read the
result and forget the memory. Reopen the moment and check which words and references remain.

To link a memory, choose one you still have.

```wringer
bun verify browser click --role button --name 'Link a memory'
bun verify browser type --role textbox --name 'Words in the memory' --value bees
bun verify browser click --role button --name Search
bun verify browser click --role button --name 'Link this memory'
bun verify browser snapshot --until-text 'Remove the link'
```

To add a reflection, read the moment's ID, such as `mom_4k2p`, from
`db query "select short_id from events_short_ids where subject_type = 'moments.moment'"`. Queue
`action script-reply --tool-calls '{"calls":[{"name":"moments_read","input":{"momentID":"<moment ID>"}},{"name":"moments_reflect","input":{"momentID":"<moment ID>","version":{"from":"moments_read","field":"version"},"text":"<reflection>"}}]}' --text '<reply>'`,
and send a message. To retire the moment, queue the same calls with `moments_retire` in place of
`moments_reflect`, and leave `text` out of its input.

To see a moment outlive its tool results, run `action advance-clock --minutes 1440` until more than
a year has passed. The browser's session lapses on the way, so run `sign-in` again. Open the tool
use on the moment's page, then press "See it in the activity", which shows that the result expired.

## Gotchas

- A search goes by words alone on the test build, and the page says so.
- Check that the confirmation warns that restoring an older backup can bring the moment back.
