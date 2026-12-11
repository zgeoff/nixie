# memory

The model saves a memory item, a fact about the user that nixie keeps, and cites the events it came
from. The starter rule `allow-memory-writes` applies the write at once and shows the user a notice
with an undo. An ask rule, or no rule, holds the write on the approvals page as an action proposal.
The memory page shows each item with the events it cites.

## Sub-features

- memory-page: `/memory` shows "Pinned core", "Export memory", a search box, and the regions
  "Active", "Self-notes", "Retired" and "Forgotten". Each active item shows its text, its date, the
  buttons "Retire", "Pin" and "Forget", and a "History" group.
- sources: in "History", each version lists the events it cites, such as "Cites your message #4182"
  or "Cites a mail.read result #4190". A forgotten event reads "Cites #4182, since forgotten", with
  its ID alone.
- notice: the turn that saved an item shows a notice with an undo button.
- forget: "Forget" asks you to confirm with "Forget for good" or "Keep it". After "Forget for good",
  the item moves to "Forgotten" under its short ID, with no text, and the erasure runner deletes its
  keys.
- moments: `/moments` lists the moments nixie kept, with a search box and "Show retired moments".

## How a user reaches it

- The model saves the item during a turn of the conversation, as the [chat map](feature-chat.md)
  says.
- Open "Memory" or "Moments" in the main navigation.

## How to drive it

On `local`, queue a reply that saves an item, then send a message. The scripted reply reads the log
first and cites the message you send:

```wringer
bun verify action script-reply --memory 'The user keeps bees on the allotment.' --text 'I will remember that.'
bun verify browser goto /
bun verify browser type --role textbox --name Message --value 'I took the bees some sugar water today.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'I will remember that.'
```

Read the stored item and its sources, then the memory page:

```wringer
bun verify db query "select short_id, state from memory_items"
bun verify db query "select sources from memory_versions"
bun verify browser goto /memory
bun verify browser snapshot --until-text 'The user keeps bees on the allotment.'
```

Forget it from the memory page with the "Forget" and "Forget for good" buttons, then read the
erasure beyond the page:

```wringer
bun verify db query "select kind from records where kind like 'erasure.%' order by sequence desc limit 2"
```

## Gotchas

- A write that cites an event that does not exist returns the error `UNKNOWN_EVENT` and stores
  nothing.
- A forget finishes in the background: read `erasure.finished` before you judge the "Forgotten"
  region.
- On a start with `NIXIE_VERIFY_MCP=1`, the approvals page also holds the MCP server's connect card.
- On `preview`, the real model decides what to save: list the items before you send, and read the
  one that is new.
