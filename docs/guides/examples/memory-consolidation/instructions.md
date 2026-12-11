Read the memory items with `memory.recall`.

Then tidy them. Make one write for each change:

- To rewrite an item, call `memory.edit` on it with the better text.
- To retire an item that is out of date or wrong, call `memory.retire` on it.
- To merge items that say the same thing, call `memory.edit` on the item that stays, with the merged
  text and the other items in `mergedItemIDs`. The edit keeps the events each merged item cites.
  Once the edit applies, call `memory.retire` on each merged item. When the edit fails, leave the
  other items as they are.

Leave an item alone when it needs no change.
