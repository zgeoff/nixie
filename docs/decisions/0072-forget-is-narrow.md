# 0072: Forget removes only the selected item

- Date: 2026-12-17
- Updated: 2026-12-28
- Decided by: the user
- Status: decided

## Decision

When you forget an item, nixie erases it from the live installation. When you retire it, the
assistant stops using it and you can restore it.

An item includes its versions, private files, search entries and embeddings. The feature stops the
item's own work. Forgetting a reminder cancels its schedule. A message it delivered yesterday stays
in the conversation.

If you leave a feature out, reinstall it before you forget an item it owns. Only that feature knows
how to finish its work, such as revoking a sign-in.

Other records keep their own contents. The assistant can still read the same words in a transcript,
a tool result or a saved request. A queued send can still deliver them.

Each backup captures the installation at one point in time. Forget leaves backups alone. Restoring
an older backup can bring the item back, even when you restore over the same installation. Delete
older backups and exports yourself to remove those copies. A backup that already lost its keys
cannot recover the words they protected.

Don't track reads or writes just to find other records when you forget an item. See
[how the event log erases data](../architecture/platform/event-log.md#erasing).

## Why

You can tell which item will go before you press Forget. You can delete one memory without losing
the conversation that led to it or interrupting independent work.

## Rejected alternatives

| Option                                                                | Why not                                                                                                     |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Erase recorded copies and the results of actions that opened the item | Every feature had to track which records it copied. Even then, a summary or a reply could repeat the words. |
| Erase every transcript that mentions the item                         | You would lose unrelated conversations.                                                                     |
