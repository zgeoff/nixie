# memory

The model saves a memory item, a fact about the user that nixie keeps, and cites the messages it
came from. A starter rule allows the write, because it can be undone, and the conversation shows the
user a notice with an undo. The memory page finds each item by its words.

## Sub-features

- memory-page: `/memory` shows the textbox "Words" and the button "Search". It lists nothing until
  the user searches.
- item: an opened item shows its text, its ID, how many events it cites, its topic, the buttons
  "Pin", "Retire" and "Forget", and a "History" group.
- notice: the turn that saved an item shows "Remembered 1 thing". "View" opens it, with the item's
  text, "Undo", "Retire" and "Open in memory".
- forget: "Forget" asks you to confirm with "Forget for good" or "Keep it as it is". A forgotten
  item leaves the search.

## How a user reaches it

- The model saves the item during a turn of the conversation, as the [chat map](feature-chat.md)
  says.
- Open "Memory" in the main navigation.

## How to drive it

Queue a reply that saves an item, then send a message. The scripted reply reads the log first and
cites the message you send:

```wringer
bun verify action script-reply --memory 'The user keeps bees on the allotment.' --text 'I will remember that.'
bun verify browser goto /
bun verify browser type --role textbox --name Message --value 'I took the bees some sugar water today.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'Remembered 1 thing'
bun verify browser click --role button --name View
```

Find the item on the memory page, and open it:

```wringer
bun verify browser goto /memory
bun verify browser type --role textbox --name Words --value bees
bun verify browser click --role button --name Search
bun verify browser click --role link --name 'a scripted note'
bun verify browser snapshot --until-text 'The user keeps bees on the allotment.'
```

Read the item's short ID, such as `mem_4k2p`, and its events in the log, with the query for a forget
in [Drive this app](../SKILL.md#drive-this-app). Forget the item with the buttons, search again, and
read its events once more:

```wringer
bun verify browser click --role button --name Forget
bun verify browser snapshot --until-text 'Forget for good'
bun verify browser click --role button --name 'Forget for good'
```

To undo a save, save another item, open its notice with "View", and press "Undo". The notice then
says "Undone". "Retire" sits beside it, and an item's page has "Pin" and "Retire".

To check that the model is told when a pin changes, first finish a turn of the conversation, such as
the one above that saves an item. When you pin an item before the first turn, the model reads the
item at the start of its transcript, and is told of no change. Open the item's page, and pin the
item:

```wringer
bun verify browser click --role button --name Pin
bun verify browser click --role button --name 'Pin this item'
bun verify browser snapshot --until-text 'Unpin'
```

Queue a reply and send a message, then count the requests that told the model of the pin:

```wringer
bun verify model received '--text=- Pinned [mem_'
```

Press "Unpin", then "Unpin this item". Send another message the same way, and count the requests
that hold `- Unpinned [mem_`.

## Gotchas

- Each scripted item has the gist "a scripted note", which the search lists in place of its text.
  When the test build holds several, find yours by its ID.
- The memory page has no list of every item, so search for a word of your item.
- On `preview`, open the item from the notice with "View", and read its text there, because the real
  model decides what to save.
