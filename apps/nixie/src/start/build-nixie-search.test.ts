import { expect, test } from 'bun:test';
import type { SubjectID, SubjectRef } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { memory } from '@heynixie/memory';
import { buildTestPorts } from '@heynixie/memory/test-utils';
import { search } from '@heynixie/search';
import type { Encoder, KeywordIndex, SearchFailure, SearchQueries } from '@heynixie/search';
import { openKeywordIndex } from '@heynixie/store-sqlite';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildScriptedEncoder } from '../search/test-utils/build-scripted-encoder.ts';
import { buildSearchNotebook } from '../search/test-utils/build-search-notebook.ts';

// Two notebooks and memory search on the store's real keyword index, each index recording the keys
// it holds until it closes. Each restart builds fresh features and a fresh search over the same
// store, as a new process would.
async function setupTest(encoder: Encoder | null) {
  const reported: SearchFailure[] = [];

  const open = new Set<Set<string>>();

  const openRecordedIndex = (): KeywordIndex => {
    const index = openKeywordIndex();

    const keys = new Set<string>();

    open.add(keys);

    return {
      ...index,
      set: (key, words) => {
        keys.add(key);
        index.set(key, words);
      },
      remove: (key) => {
        keys.delete(key);
        index.remove(key);
      },
      close: () => {
        open.delete(keys);
        index.close();
      },
    };
  };

  const buildParts = (next: Encoder | null) => {
    const notes = buildSearchNotebook('notes');
    const pins = buildSearchNotebook('pins');

    const remembering = memory({
      ...buildTestPorts(),
      isOwner: (actor) => actor.id === 'owner',
      ownerName: 'Robin',
    }).feature;

    const [texts, phrases] = remembering.uses.filter(
      (use): use is typeof use & SearchQueries => 'readHits' in use,
    );

    invariant(texts !== undefined && phrases !== undefined, 'memory searches texts and phrases');

    const searching = search.create({
      openKeywordIndex: openRecordedIndex,
      encoder: next,
      report: (failure) => {
        reported.push(failure);
      },
    });

    return {
      memory: remembering,
      searches: { notes: notes.notes, pins: pins.notes, texts, phrases },
      features: [notes.feature, pins.feature, remembering] as const,
      services: [searching] as const,
    };
  };

  const first = buildParts(encoder);

  const testHost = await startTestHost({
    features: first.features,
    services: first.services,
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'assistant', label: 'Assistant' },
    ],
  });

  const wrap = (host: typeof testHost, parts: typeof first) => ({
    readReported: () => reported,
    write: async (text: string) => {
      const result = await host.capability().actByName('notes.write', { text });

      invariant(result.kind === 'done', 'the note was written');

      const noteID = z.object({ noteID: z.string() }).parse(result.value).noteID;

      return { type: 'notes.note', id: noteID };
    },
    writeFailing: (text: string) =>
      host.capability().actByName('notes.write', { text, fails: true }),
    writePin: (text: string) => host.capability().actByName('pins.write', { text }),
    forget: (note: SubjectRef) => host.capability().actByName('notes.forget', { note }),
    runEncodeWork: () => host.runWorker('search.notes-encode-search'),
    readNoteHits: async (text: string, owner: keyof typeof parts.searches = 'notes') => {
      const scope = parts.searches[owner];

      const query = await scope.encodeQuery(text);

      return scope.readHits({ text, query, limit: 5, minSimilarity: 0.5 });
    },
    remember: async (text: string, triggers: readonly string[]) => {
      const cited = await host.capability().actByName('notes.write', { text: 'Seen today' });

      invariant(cited.kind === 'done', 'the cited note was written');

      const noteID = z.object({ noteID: z.string() }).parse(cited.value).noteID;

      const remembered = await host.capability().act('memory.remember', {
        gist: 'a note',
        topic: 'Misc',
        sourceIDs: [{ type: 'notes.note', id: noteID }],
        text,
        subject: 'owner',
        triggers: [...triggers],
      });

      invariant(remembered.kind === 'done', `the remember ended ${remembered.kind}`);

      return remembered.value.itemID;
    },
    forgetItem: (itemID: SubjectID<'memory.item'>) =>
      host.capability().act('memory.forget', { items: [{ itemID, version: 1, state: 'active' }] }),
    runMemoryEncodeWork: async () => {
      await host.runWorker('search.memory-encode-search');
      await host.runWorker('search.memory-encode-search-phrases');
    },
    readEventID: async (itemID: string) => {
      const row = await host.read(parts.memory, (tx) =>
        tx.db
          .selectFrom('memory_item_versions')
          .select('event_id')
          .where('item_id', '=', itemID)
          .executeTakeFirstOrThrow(),
      );

      return row.event_id;
    },

    // What memory's two vector names hold for an event: present, or missing once it is erased.
    readVectorKinds: (eventID: string) =>
      host.read(parts.memory, async (tx) => {
        const texts = await tx.derived.read(eventID, 'search.vectors');
        const phrases = await tx.derived.read(eventID, 'search.vectors.phrases');

        return { texts: texts.kind, phrases: phrases.kind };
      }),

    // What memory's indexes still hold of an item about a boiler: its hits by words and by
    // meaning in each index, its vectors, and its keyword entries.
    readItemTraces: async (itemID: string, eventID: string) => {
      const readHits = async (index: 'texts' | 'phrases', text: string) => {
        const query = await parts.searches[index].encodeQuery(text);

        return parts.searches[index].readHits({ text, query, limit: 5, minSimilarity: 0.5 });
      };

      const textsByWords = await readHits('texts', 'boiler');
      const textsByMeaning = await readHits('texts', 'heating');
      const phrasesByWords = await readHits('phrases', 'boiler');
      const phrasesByMeaning = await readHits('phrases', 'heating');

      const vectors = await host.read(parts.memory, async (tx) => {
        const texts = await tx.derived.read(eventID, 'search.vectors');
        const phrases = await tx.derived.read(eventID, 'search.vectors.phrases');

        return { texts: texts.kind, phrases: phrases.kind };
      });

      const keys: string[] = [];

      for (const held of open) {
        keys.push(...[...held].filter((key) => key.includes(itemID)));
      }

      return { textsByWords, textsByMeaning, phrasesByWords, phrasesByMeaning, vectors, keys };
    },
    readContext: async (text: string) => {
      const read = await host
        .capability()
        .act('memory.context', { threadID: 'thread-1', opens: false, text, given: [] });

      invariant(read.kind === 'done', `the context read ended ${read.kind}`);

      return read.value.triggered.map((item) => item.text);
    },
    restart: async (next: Encoder | null) => {
      const parts2 = buildParts(next);

      const restarted = await host.restart(parts2.features, parts2.services);

      return wrap(restarted, parts2);
    },
    crash: async (next: Encoder | null) => {
      const parts2 = buildParts(next);

      const started = await host.crash(parts2.features, parts2.services);

      return wrap(started, parts2);
    },
  });

  return wrap(testHost, first);
}

test('it answers keyword matches as soon as start returns, while the encoder still loads', async () => {
  const ctx = await setupTest(buildScriptedEncoder({ open: 'never' }).encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();

  const found = await ctx.readNoteHits('boiler service');

  expect(found).toStrictEqual({
    hits: [{ subject: note, score: expect.any(Number) }],
    mode: 'keyword',
    fallback: 'rebuilding',
  });
});

test('it finds a note by meaning once the encode work has stored its vectors', async () => {
  const ctx = await setupTest(buildScriptedEncoder().encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const found = await ctx.readNoteHits('heating');

  expect(found).toStrictEqual({
    hits: [{ subject: note, similarity: expect.any(Number) }],
    mode: 'hybrid',
  });
});

test('it neither finds nor encodes a note whose write rolled back', async () => {
  const scripted = buildScriptedEncoder();

  const ctx = await setupTest(scripted.encoder);

  await ctx.writeFailing('The boiler service is booked for the 14th');
  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const found = await ctx.readNoteHits('boiler');

  expect({ found, encoded: scripted.encodedDocuments }).toStrictEqual({
    found: { hits: [], mode: 'hybrid' },
    encoded: [],
  });
});

test.each(['restart', 'crash'] as const)(
  'it reuses the stored vectors after a %s, and encodes no note again',
  async (end) => {
    const ctx = await setupTest(buildScriptedEncoder().encoder);
    const note = await ctx.write('The boiler service is booked for the 14th');

    await ctx.runEncodeWork();
    await ctx.runEncodeWork();

    const second = buildScriptedEncoder();

    const restarted = await ctx[end](second.encoder);

    await restarted.runEncodeWork();
    await restarted.runEncodeWork();

    const found = await restarted.readNoteHits('heating');

    expect({ found, encoded: second.encodedDocuments }).toStrictEqual({
      found: { hits: [{ subject: note, similarity: expect.any(Number) }], mode: 'hybrid' },
      encoded: [],
    });
  },
);

test('it encodes each note again after a restart on another encoder model', async () => {
  const ctx = await setupTest(buildScriptedEncoder().encoder);

  await ctx.write('The boiler service is booked for the 14th');
  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const other = buildScriptedEncoder({ id: 'scripted-2' });

  const restarted = await ctx.restart(other.encoder);

  await restarted.runEncodeWork();
  await restarted.runEncodeWork();

  expect(other.encodedDocuments).toStrictEqual(['The boiler service is booked for the 14th']);
});

test('it answers keyword matches after a restart before the encoder loads', async () => {
  const ctx = await setupTest(buildScriptedEncoder().encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const restarted = await ctx.restart(buildScriptedEncoder({ open: 'never' }).encoder);
  const found = await restarted.readNoteHits('boiler');

  expect(found).toStrictEqual({
    hits: [{ subject: note, score: expect.any(Number) }],
    mode: 'keyword',
    fallback: 'rebuilding',
  });
});

test('it finds a forgotten note by neither its words nor its meaning', async () => {
  const ctx = await setupTest(buildScriptedEncoder().encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();
  await ctx.forget(note);

  const byWords = await ctx.readNoteHits('boiler');
  const byMeaning = await ctx.readNoteHits('heating');

  expect({ byWords, byMeaning }).toStrictEqual({
    byWords: { hits: [], mode: 'hybrid' },
    byMeaning: { hits: [], mode: 'hybrid' },
  });
});

test.each(['restart', 'crash'] as const)(
  'it finds a forgotten note by neither its words nor its meaning after a %s',
  async (end) => {
    const ctx = await setupTest(buildScriptedEncoder().encoder);
    const note = await ctx.write('The boiler service is booked for the 14th');

    await ctx.runEncodeWork();
    await ctx.runEncodeWork();
    await ctx.forget(note);

    const second = buildScriptedEncoder();

    const restarted = await ctx[end](second.encoder);

    await restarted.runEncodeWork();
    await restarted.runEncodeWork();

    const byWords = await restarted.readNoteHits('boiler');
    const byMeaning = await restarted.readNoteHits('heating');

    expect({ byWords, byMeaning, encoded: second.encodedDocuments }).toStrictEqual({
      byWords: { hits: [], mode: 'hybrid' },
      byMeaning: { hits: [], mode: 'hybrid' },
      encoded: [],
    });
  },
);

test('it finds no note forgotten while its text encoded, after a restart', async () => {
  const held = buildScriptedEncoder({ documents: 'held' });

  const ctx = await setupTest(held.encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();

  const encoding = ctx.runEncodeWork();

  await held.waitForHeldDocument();
  await ctx.forget(note);

  held.releaseDocuments();

  await encoding;

  const restarted = await ctx.restart(buildScriptedEncoder().encoder);

  await restarted.runEncodeWork();
  await restarted.runEncodeWork();

  const found = await restarted.readNoteHits('heating');

  expect(found).toStrictEqual({ hits: [], mode: 'hybrid' });
});

test('it commits another write while a text encodes', async () => {
  const held = buildScriptedEncoder({ documents: 'held' });

  const ctx = await setupTest(held.encoder);

  await ctx.write('The boiler service is booked for the 14th');
  await ctx.runEncodeWork();

  const encoding = ctx.runEncodeWork();

  await held.waitForHeldDocument();

  const written = await ctx.write('Ana cannot digest lactose');

  held.releaseDocuments();

  await encoding;

  expect(written).toStrictEqual({ type: 'notes.note', id: expect.any(String) });
});

test("it never finds one owner's notes in another owner's search", async () => {
  const ctx = await setupTest(null);

  await ctx.writePin('The boiler service is booked for the 14th');

  const found = await ctx.readNoteHits('boiler', 'notes');

  expect(found).toStrictEqual({ hits: [], mode: 'keyword' });
});

test('it answers keyword matches and states no limit when no encoder is set', async () => {
  const ctx = await setupTest(null);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();

  const found = await ctx.readNoteHits('boiler');

  expect(found).toStrictEqual({
    hits: [{ subject: note, score: expect.any(Number) }],
    mode: 'keyword',
  });
});

test('it answers keyword matches, states the encoder failed and reports it, when the encoder fails to open', async () => {
  const ctx = await setupTest(buildScriptedEncoder({ open: 'throws' }).encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const found = await ctx.readNoteHits('boiler');

  expect({ found, reported: ctx.readReported() }).toStrictEqual({
    found: {
      hits: [{ subject: note, score: expect.any(Number) }],
      mode: 'keyword',
      fallback: 'encoder-failed',
    },
    reported: [{ kind: 'encoder-open', attempts: 1, detail: 'Error: the model folder is empty' }],
  });
});

test('it answers keyword matches and states the encoder failed when a query fails to encode', async () => {
  const ctx = await setupTest(buildScriptedEncoder({ queries: 'throw' }).encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const found = await ctx.readNoteHits('boiler');

  expect({ found, reported: ctx.readReported() }).toStrictEqual({
    found: {
      hits: [{ subject: note, score: expect.any(Number) }],
      mode: 'keyword',
      fallback: 'encoder-failed',
    },
    reported: [{ kind: 'query-encode', owner: 'notes', detail: 'Error' }],
  });
});

test('it reports a note whose text fails to encode, and still finds it by its words', async () => {
  const ctx = await setupTest(buildScriptedEncoder({ documents: 'throw' }).encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const found = await ctx.readNoteHits('boiler');

  expect({ found, reported: ctx.readReported() }).toStrictEqual({
    found: {
      hits: [{ subject: note, score: expect.any(Number) }],
      mode: 'hybrid',
      hasFailedDocuments: true,
    },
    reported: [{ kind: 'document-encode', eventID: expect.any(String), detail: 'Error' }],
  });
});

test("it takes the words and the vectors of a memory item's text and of each phrase when the item is forgotten", async () => {
  const ctx = await setupTest(buildScriptedEncoder().encoder);

  const itemID = await ctx.remember('The boiler service is booked for the 14th', [
    'boiler service',
    'annual boiler check',
  ]);

  const eventID = await ctx.readEventID(itemID);

  await waitFor(async () => {
    await ctx.runMemoryEncodeWork();

    const vectors = await ctx.readVectorKinds(eventID);

    expect(vectors).toStrictEqual({ texts: 'present', phrases: 'present' });
  });

  await ctx.forgetItem(itemID);

  const traces = await ctx.readItemTraces(itemID, eventID);

  expect(traces).toStrictEqual({
    textsByWords: { hits: [], mode: 'hybrid' },
    textsByMeaning: { hits: [], mode: 'hybrid' },
    phrasesByWords: { hits: [], mode: 'hybrid' },
    phrasesByMeaning: { hits: [], mode: 'hybrid' },
    vectors: { texts: 'missing', phrases: 'missing' },
    keys: [],
  });
});

test('it finds a forgotten memory item in neither index after the store reopens, and encodes nothing', async () => {
  const ctx = await setupTest(buildScriptedEncoder().encoder);

  const itemID = await ctx.remember('The boiler service is booked for the 14th', [
    'boiler service',
    'annual boiler check',
  ]);

  const eventID = await ctx.readEventID(itemID);

  await waitFor(async () => {
    await ctx.runMemoryEncodeWork();

    const vectors = await ctx.readVectorKinds(eventID);

    expect(vectors).toStrictEqual({ texts: 'present', phrases: 'present' });
  });

  await ctx.forgetItem(itemID);

  const second = buildScriptedEncoder();

  const reopened = await ctx.restart(second.encoder);

  await reopened.runMemoryEncodeWork();
  await reopened.runMemoryEncodeWork();

  const traces = await reopened.readItemTraces(itemID, eventID);

  expect({ traces, encoded: second.encodedDocuments }).toStrictEqual({
    traces: {
      textsByWords: { hits: [], mode: 'hybrid' },
      textsByMeaning: { hits: [], mode: 'hybrid' },
      phrasesByWords: { hits: [], mode: 'hybrid' },
      phrasesByMeaning: { hits: [], mode: 'hybrid' },
      vectors: { texts: 'missing', phrases: 'missing' },
      keys: [],
    },
    encoded: [],
  });
});

test.each([
  { turn: 'Is the early train to Leeds running?', triggered: ['Takes the early train to Leeds'] },
  { turn: 'Is the early train late?', triggered: [] },
])(
  'it brings into a turn only a memory item whose phrase scores at least 6.4 on the real keyword index: $turn',
  async (row) => {
    const ctx = await setupTest(null);

    for (const phrase of [
      'oat milk coffee',
      'sister Bristol',
      'penicillin allergy',
      'Thursday football',
      'window seat flights',
      'dentist Mill Road',
      'car insurance renewal',
      'chillies windowsill',
      'bees allotment',
      'favourite band Elbow',
      'reading before bed',
      'cello lessons',
      'grey cat Moss',
      'geology degree',
      'sourdough weekends',
      'old maps Scotland',
      'food bank volunteer',
      'lido summer swims',
      'garden shed key',
      'passport renewal',
    ]) {
      await ctx.remember(`Remembers the ${phrase}`, [phrase]);
    }

    await ctx.remember('Takes the early train to Leeds', ['early train to Leeds']);

    const found = await ctx.readContext(row.turn);

    expect(found).toStrictEqual([...row.triggered]);
  },
);
