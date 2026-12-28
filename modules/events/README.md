**events** keeps nixie's encrypted event log: ordered append, explicit references, per-event keys,
short IDs, durable erasure, projections in tables and in memory, and derived attachments.

```ts
const log = openEventLog({
  keyRing: openLocalKeyRing(rootKey),
  ids: { uuid: () => crypto.randomUUID() },
  projections: [buildOwnedProjections(notesOwner, [notesProjection])],
  inMemory: [],
});

await store.withWriteTransaction((tx) =>
  log.append(tx, {
    eventID: crypto.randomUUID(),
    atMs: clock.now(),
    actorID: actor.actorID,
    kind: 'notes.written',
    subject: { type: 'notes.note', id: noteID },
    payload: { text },
  }),
);
```

For the rules on appending, erasing, projections and imported history, read
[the event log](../../docs/architecture/platform/event-log.md).
