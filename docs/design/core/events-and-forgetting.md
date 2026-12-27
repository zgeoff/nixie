# Events and forgetting

When you build a feature, decide which records make up one item. Follow
[the decision on forgetting](../../decisions/0072-forget-is-narrow.md) and
[the event log contract](../../architecture/event-log.md).

## What to erase

Give every version of an item the same subject. Call `tx.forget(subject)` to erase its events. The
log keeps the envelopes so a rebuild can tell that the item existed and was forgotten. Remove the
item from its tables and search indexes when the projection receives the erased events.

When the feature owns other parts of the item, clean them up in the same transaction. For example,
cancel a reminder's timer and remove a picture's private file. Require the feature's own operation
for an item that needs that cleanup. Keep the same permission and version checks as for other
permanent changes.

Leave other items alone. A saved file can outlive the program that made it. A tool result, a message
and a model request can each hold the same words as a forgotten note. The assistant can use those
words again. You can delete other records separately.

## What to test

Forget one of two items that share words. Check that you can still open the second one and find it
in search. Check that the first stays gone after a rebuild. If the first item had work scheduled or
in progress, advance the clock and check that the work stopped.

Check expiry separately. When a result expires, nixie also expires the lines that quote the result.
Don't erase another item just because a reference links the two for expiry, activity or attribution.
