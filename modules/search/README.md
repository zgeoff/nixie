**search** finds subjects by keywords and by meaning across the event kinds each feature declares.
It keeps both indexes only in process memory, fed by each feature's own events at startup and after
each commit, and stores vectors as derived attachments of their source events.

```ts
const notes = search.use({
  declarations: [{ kind: 'notes.written', keywords: readText, vectors: readText }],
});

const kit = defineFeature<NotesTables>()({ name: 'notes', subjects, migrations, uses: { notes } });

const searching = search.create({
  openKeywordIndex,
  encoder: { id: modelID, open: (signal) => startEncoder(modelDir, signal) },
  report: (failure) => logger.warn(failure),
});

const host = await startHost(installation, { features, services: [searching], ...plan });

const query = await kit.uses.notes.encodeQuery('the boiler service');
const found = kit.uses.notes.readHits({
  text: 'the boiler service',
  query,
  limit: 10,
  minSimilarity: 0.3,
});
```

A declaration's `keywords` and `vectors` functions each return a text, a list of texts or null. A
subject scores by its best text. Give a feature's second use a `name`. A named use gets its own
index and keeps its vectors under `search.vectors.<name>`. When the host stops, it closes search
within its stop timeout. Call `searching.close()` where no host stops, such as after staging or a
refused start. To wire search into a feature, read
[wiring between features](../../docs/architecture/server/features.md#wiring-between-features).
