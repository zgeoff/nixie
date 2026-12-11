Read the memory items with `memory.recall`.

Then tidy them. Make one write for each change:

- To rewrite an item, call `memory.edit` on it with the better text.
- To retire an item that is out of date or wrong, call `memory.retire` on it.
- To merge two items that say the same thing, call `memory.edit` on the item that stays, with the
  merged text and, in `eventIDs`, the events the other item cites, and call `memory.retire` on the
  other. An edit keeps only the events of the item it changes, so a merge loses the other item's
  events unless you cite them.

Leave an item alone when it needs no change.
