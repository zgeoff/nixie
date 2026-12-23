# 0072: Forget is narrow; retire is the everyday act

- Date: 2026-12-17
- Updated: 2026-12-23
- Decided by: the user
- Status: decided

## Decision

Retire is the everyday act. When you retire an item, the assistant stops using it, and the item
leaves context and search. You can restore it. Retire erases nothing and changes nothing else.

Forget is narrow and best effort. It erases the item's own data, the data derived from it, such as
search entries and vectors, and the tool results of actions that opened it, found by each action's
recorded reads. Forget erases the whole of such an action's records, with its input and what its
send was to say. Forget never chases text the model wrote anywhere else: other actions' inputs and
ended sends, scripts, and the transcript's arguments and summaries. When a record of the item is
[damaged](../architecture/event-log.md#what-the-root-key-protects), something that quotes the item
can stay too, and nixie tells you so. Say what forget leaves in every doc that describes forget. You
hold the root key, so you can decrypt your store and erase such text by hand, backups included.

## Why

- Retire covers the everyday need to stop the assistant using an item, and you can take it back.
- Forget erases what nixie can trace, with no machinery on every path the model writes.
- Text the model wrote has no reliable link back to what it drew on.
- You can erase by hand what forget leaves, because you hold the root key.

## Rejected alternatives

| Option                                                | Why not                                                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| chasing text the model wrote through recorded context | It needs machinery on every path the model writes, for a rare act, and still misses copies. |
| clearing every transcript a forget touches            | One forget would wipe the context of whole conversations.                                   |
