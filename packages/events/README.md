**events** keeps nixie's encrypted event log: ordered append, explicit references, per-event keys,
durable erasure, projections and the offline import path.

```ts
const log = openEventLog({ keyRing: openLocalKeyRing(rootKey), projections });

store.transaction((sql) =>
  log.append(sql, {
    eventID: crypto.randomUUID(),
    atMs: clock.now(),
    actorID: actor.actorID,
    kind: 'notes.written',
    subject: { type: 'note', id: noteID },
    payload: { text },
  }),
);
```

For the rules on appending, erasing, projections and importing history, read
[the event log](../../docs/architecture/event-log.md).
