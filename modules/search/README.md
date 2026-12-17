**search** finds subjects by keywords and by meaning across the event kinds each feature declares.
It keeps both indexes only in process memory, fed by each feature's own events at startup and after
each commit, and stores vectors as derived attachments of their source events.

```ts
const search = createSearch({
  owners: [
    {
      owner: 'notes',
      declarations: [{ kind: 'notes.written', keywords: readText, vectors: readText }],
    },
  ],
  openKeywordIndex,
  encoder: { id: modelID, open: (signal) => startEncoder(modelDir, signal) },
  report: (failure) => logger.warn(failure),
});

const notesSearch = search.for('notes');

const notes = kit.feature({
  operations,
  inMemory: [notesSearch.feed],
  workers: [kit.worker(notesSearch.encodeWorker)],
});

const query = await notesSearch.encodeQuery('the boiler service');
const found = notesSearch.readHits({
  text: 'the boiler service',
  query,
  limit: 10,
  minSimilarity: 0.3,
});

await search.close();
```

Call `search.close` after the host stops or fails to start. To wire search into a feature and run
its encode worker, read
[wiring between features](../../docs/architecture/features.md#wiring-between-features).
