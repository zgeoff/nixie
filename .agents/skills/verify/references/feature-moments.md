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
- retired: a moment that the assistant retired leaves the list. "Show retired moments" brings it
  back.
- forget: when the user forgets a message from the page, the moment shows a gap there. While any
  moment keeps a tool use, the forget of a message, a tool use or one memory says that a kept tool
  use can still hold the words. "Forget this moment" lists what goes and asks the user to confirm.
  Afterwards the page says what the backups still keep, and the conversation stays.

## How a user reaches it

- Press "Open" on the line under the turn that kept the moment.
- Open "Moments" in the main navigation.

## How to drive it

Send a first message whose reply saves a memory, as the [memory map](feature-memory.md) says, so the
moment has a tool use to keep and a memory to link. Then queue a reply that keeps the 3 newest
messages, and send a second message as the [chat map](feature-chat.md) says:

```wringer
bun verify action script-reply --keep-moment '{"title":"How the garden gets watered","messages":3}' --text 'Kept it.'
bun verify browser snapshot --until-text 'Kept a moment'
bun verify browser click --role link --name 'Open'
bun verify browser snapshot --until-text 'Forget this moment'
```

On the moment's page, link the memory:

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

- The page shows the assistant's own messages as "nixie", and a message from another thread as
  "nixie · another task".
- A search goes by words alone on the test build, and the page says so.
- After the page says that the moment is forgotten, wait for the text "Key backups", because the
  line about backups appears a little later.
