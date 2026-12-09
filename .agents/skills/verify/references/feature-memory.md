# memory

The model can propose a memory item, a fact about the user that nixie keeps. When the user's own
words in the conversation don't state the fact, nixie holds the item as a proposal until the user
approves it on the approvals page. An approved item shows on the memory page, where the user can
retire, pin or forget it.

## Sub-features

- proposal: the approvals page, `/proposals`, lists the item under "Memory" as a collapsed entry
  with its text. Expanded, it shows the labels, why nixie asked, how it came about, when it lapses,
  and the buttons "Save to memory", "Edit", "Defer" and "Decline".
- kept-at-once: when the user's own message states the fact, nixie keeps the item with no proposal.
- memory-page: `/memory` shows "Pinned core", "Export memory", a search box, and the regions
  "Active", "Self-notes", "Retired" and "Forgotten". Each active item shows its text, who proposed
  it, its date, the buttons "Retire", "Pin" and "Forget", and a "History" group.
- forget: "Forget" asks you to confirm with "Forget for good" or "Keep it". After "Forget for good",
  the item moves to "Forgotten" under its short ID, with no text, and the erasure runner deletes its
  keys.
- moments: `/moments` lists the moments nixie kept, with a search box and "Show retired moments".

## How a user reaches it

- The model proposes the item during a turn of the conversation, as the [chat map](feature-chat.md)
  says.
- Open "Proposals" in the main navigation, expand the item and press "Save to memory".
- Open "Memory" or "Moments" in the main navigation.

## How to drive it

On `local`, queue a reply that proposes an item, then send a message that doesn't state the fact:

```wringer
bun verify action script-reply --memory 'The user keeps bees on the allotment.' --text 'I will ask you before I remember that.'
bun verify browser goto /
bun verify browser type --role textbox --name Message --value 'I took the bees some sugar water today.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'I will ask you before I remember that.'
```

Approve it on the approvals page: expand the entry by its ref and press "Save to memory". Then read
the stored item and the memory page:

```wringer
bun verify browser goto /proposals
bun verify browser click --role button --name 'Save to memory'
bun verify db query "select short_id, state from memory_items"
bun verify browser goto /memory
bun verify browser snapshot --until-text 'The user keeps bees on the allotment.'
```

Forget it from the memory page with the "Forget" and "Forget for good" buttons, then read the
erasure beyond the page:

```wringer
bun verify db query "select kind from records where kind like 'erasure.%' order by sequence desc limit 2"
```

## Gotchas

- A proposal has no row in `memory_items`: the row appears once the user approves it.
- A message that states the fact, such as "I keep bees on the allotment", makes nixie keep the item
  at once, so the approvals page shows no card.
- A forget finishes in the background: read `erasure.finished` before you judge the "Forgotten"
  region.
- On a start with `NIXIE_VERIFY_MCP=1`, the approvals page also holds the MCP server's connect card.
- On `preview`, the real model decides what to propose: list the "Memory" items before you send, and
  approve the one that is new.
