import { expect, test } from 'bun:test';
import type { Encoder } from '@heynixie/search';
import type { ToldPin } from '../../inputs/context-input.ts';
import { buildMeaningEncoder } from '../../test-utils/build-meaning-encoder.ts';
import { readDone, readDoneValue } from '../../test-utils/read-done.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';
import type { MemoryHostOptions } from '../../test-utils/start-memory-host.ts';

async function setupTest(options: MemoryHostOptions = {}) {
  const host = await startMemoryHost({ startMs: 1_000_000, ...options });

  return {
    ...host,
    remember: (text: string, triggers: readonly string[], isPinned = false) =>
      readDoneValue(
        host.owner.act('memory.remember', {
          ...host.labels,
          text,
          subject: 'owner',
          triggers: [...triggers],
          isPinned,
        }),
      ),
    readContext: async (
      text: string,
      given: readonly string[] = [],
      told: readonly ToldPin[] = [],
    ) => {
      const read = await host.assistant.act('memory.context', {
        threadID: 'thread-1',
        epoch: 'start',
        opens: false,
        text,
        given: [...given],
        told: [...told],
      });

      return readDone(read);
    },
    runPhraseEncodeWork: () => host.runWorker('search.memory-encode-search-phrases'),
  };
}

test('it brings every pinned item and each item whose phrase matches the turn closely', async () => {
  const ctx = await setupTest();
  const pinned = await ctx.remember('Name is Robin', [], true);
  const train = await ctx.remember('Takes the early train to Leeds', ['early train']);

  await ctx.remember('Allergic to hazelnuts', ['hazelnut allergy']);

  const context = await ctx.readContext('Is the early train to Leeds running?');

  expect(context).toMatchObject({
    pinned: [{ itemID: pinned.itemID, version: 1 }],
    triggered: [{ itemID: train.itemID, version: 1 }],
    searchMode: 'keyword',
  });
});

test('it gives one key for all the elements of a transcript, and another for each transcript', async () => {
  const ctx = await setupTest();

  const input = { threadID: 'thread-1', epoch: 'start', opens: true, text: '', given: [] };

  const readKey = async (query: typeof input) => {
    const context = await readDoneValue(ctx.assistant.act('memory.context', query));

    return context.key;
  };

  const key = await readKey(input);
  const again = await readKey({ ...input, opens: false });
  const later = await readKey({ ...input, epoch: 'compaction-1' });
  const other = await readKey({ ...input, threadID: 'thread-2' });

  expect({ key, again, distinct: new Set([key, later, other]).size }).toStrictEqual({
    key: expect.stringMatching(/^[\da-f]{12}$/u),
    again: key,
    distinct: 3,
  });
});

test("it keeps none of the turn's text in the log, though an item matches it", async () => {
  const ctx = await setupTest();
  const train = await ctx.remember('Takes the early train to Leeds', ['early train']);
  const context = await ctx.readContext('Is the early train to Leeds on platform 41?');
  const started = await ctx.readKindPayloads('kernel.action-started');

  expect({
    triggered: context.triggered.map((item) => item.itemID),
    holdsText: JSON.stringify(started).includes('platform 41'),
  }).toStrictEqual({ triggered: [train.itemID], holdsText: false });
});

test('it answers a repeat of a turn under its key with what the turn got', async () => {
  const ctx = await setupTest();

  await ctx.remember('Takes the early train to Leeds', ['early train']);

  const input = {
    threadID: 'thread-1',
    epoch: 'start',
    opens: false,
    text: 'Is the early train to Leeds running?',
    given: [],
  };

  const first = await ctx.assistant.act('memory.context', input, { once: 'turn-1' });

  await ctx.remember('Books the early train to Leeds', ['train to Leeds']);

  const repeat = await ctx.assistant.act('memory.context', input, { once: 'turn-1' });

  expect(repeat).toStrictEqual(first);
});

test('it answers another text under the key of a turn with what the turn got, since the log keeps no text', async () => {
  const ctx = await setupTest();

  await ctx.remember('Takes the early train to Leeds', ['early train']);

  const input = {
    threadID: 'thread-1',
    epoch: 'start',
    opens: false,
    text: 'Is the early train to Leeds running?',
    given: [],
  };

  const first = await ctx.assistant.act('memory.context', input, { once: 'turn-1' });

  const repeat = await ctx.assistant.act(
    'memory.context',
    { ...input, text: 'Good morning!' },
    { once: 'turn-1' },
  );

  expect(repeat).toStrictEqual(first);
});

test('it brings 3 pinned and 3 matching items in as many reads as 1 of each', async () => {
  const ctx = await setupTest();

  // Reads the context, with how many reads the store ran for it.
  const readCounted = async () => {
    const statements = ctx.store.recordStatements();

    const context = await ctx.readContext('Is the early train to Leeds running?');

    // Each matching item adds one record that counts it, which reads the short IDs once more.
    const reads = statements.filter(
      (statement) =>
        statement.sql.startsWith('select') && !statement.sql.includes('from "events_short_ids"'),
    );

    return { context, reads: reads.length };
  };

  await ctx.remember('Name is Robin', [], true);
  await ctx.remember('Takes the early train to Leeds', ['early train']);

  const one = await readCounted();

  await ctx.remember('Has a cat', [], true);
  await ctx.remember('Is tall', [], true);
  await ctx.remember('Books the early train to Leeds', ['train to Leeds']);
  await ctx.remember('Likes the early train to Leeds', ['early Leeds train']);

  const three = await readCounted();

  expect(three.context.pinned.map((item) => item.text)).toIncludeSameMembers([
    'Name is Robin',
    'Has a cat',
    'Is tall',
  ]);

  expect(three.context.triggered.map((item) => item.text)).toIncludeSameMembers([
    'Takes the early train to Leeds',
    'Books the early train to Leeds',
    'Likes the early train to Leeds',
  ]);

  expect([one.context.pinned, one.context.triggered]).toMatchObject([[{}], [{}]]);
  expect(three.reads).toBe(one.reads);
});

test('it brings an item once when two of its phrases match', async () => {
  const ctx = await setupTest();
  const piano = await ctx.remember('Piano is tuned in spring', ['piano tuning', 'tuning fork']);

  await ctx.remember('Bins go out on Tuesday', ['bin day']);

  const context = await ctx.readContext('piano tuning fork');

  expect(context.triggered.map((item) => item.itemID)).toStrictEqual([piano.itemID]);
});

test('it keeps the best phrase of an item so its other phrases never fill the cap', async () => {
  const ctx = await setupTest();

  const piano = await ctx.remember('Piano is tuned in spring', [
    'piano tuning',
    'piano tuning day',
    'piano tuning visit',
  ]);

  const organ = await ctx.remember('The organ needs tuning', ['organ piano tuning']);
  const stool = await ctx.remember('The stool wobbles', ['stool piano tuning']);
  const context = await ctx.readContext('piano tuning');

  expect(context.triggered.map((item) => item.itemID)).toIncludeSameMembers([
    piano.itemID,
    organ.itemID,
    stool.itemID,
  ]);
});

test('it brings up to the cap of items whose phrase matches', async () => {
  const ctx = await setupTest();

  await ctx.remember('Piano is tuned in spring', ['piano tuning']);
  await ctx.remember('Piano lessons are on Friday', ['piano tuning lessons']);
  await ctx.remember('Piano stool is broken', ['piano tuning stool']);
  await ctx.remember('Piano lid sticks', ['piano tuning lid']);

  const context = await ctx.readContext('is the piano tuning due?');

  expect(context.triggered).toHaveLength(3);
});

test('it matches each phrase alone, so words from two phrases bring nothing', async () => {
  const ctx = await setupTest();

  await ctx.remember('Piano is tuned in spring', ['piano', 'spring']);

  const context = await ctx.readContext('piano in spring');

  expect(context.triggered).toStrictEqual([]);
});

test('it never brings an item with no phrase, by the item text', async () => {
  const ctx = await setupTest();

  await ctx.remember('Piano is tuned in spring', []);

  const context = await ctx.readContext('piano tuned in spring');

  expect(context.triggered).toStrictEqual([]);
});

test('it finds nothing by the item text when no phrase matches', async () => {
  const ctx = await setupTest();

  await ctx.remember('Takes the early train to Leeds', ['morning commute']);

  const context = await ctx.readContext('Is the early train to Leeds running?');

  expect(context.triggered).toStrictEqual([]);
});

test('it replaces the old phrases of an item when an edit sets new ones', async () => {
  const ctx = await setupTest();
  const piano = await ctx.remember('Piano is tuned in spring', ['piano tuning']);

  await ctx.owner.act('memory.edit', {
    itemID: piano.itemID,
    version: 1,
    triggers: ['organ pedals'],
  });

  const old = await ctx.readContext('piano tuning');
  const current = await ctx.readContext('organ pedals');

  expect({
    old: old.triggered,
    current: current.triggered.map((item) => item.itemID),
  }).toStrictEqual({ old: [], current: [piano.itemID] });
});

test('it never brings a forgotten item, by words or by meaning', async () => {
  const ctx = await setupTest({ encoder: buildMeaningEncoder({ sister: 1, sibling: 1 }).encoder });
  const family = await ctx.remember('Calls her sister on Sundays', ['sister birthday']);

  await ctx.runPhraseEncodeWork();
  await ctx.runPhraseEncodeWork();

  await ctx.owner.act('memory.forget', {
    items: [{ itemID: family.itemID, version: 1, state: 'active' }],
  });

  const byWords = await ctx.readContext('sister birthday');
  const byMeaning = await ctx.readContext('call my sibling');

  expect([byWords.triggered, byMeaning.triggered]).toStrictEqual([[], []]);
});

test('it leaves a match below the floor out', async () => {
  const ctx = await setupTest();

  await ctx.remember('Takes the early train to Leeds', ['early train to Leeds']);

  const context = await ctx.readContext('Any news from Leeds?');

  expect(context.triggered).toStrictEqual([]);
});

test('it brings a phrase that scores 6.4 and leaves out one that scores just under', async () => {
  const ctx = await setupTest({ wordScores: { ferry: 6.39, tram: 6.4 } });
  const tram = await ctx.remember('Takes the tram to work', ['tram']);

  await ctx.remember('Takes the ferry on Fridays', ['ferry']);

  const context = await ctx.readContext('Is the tram or the ferry running?');

  expect(context.triggered.map((item) => item.itemID)).toStrictEqual([tram.itemID]);
});

test('it ignores a name word that search leaves out', async () => {
  const ctx = await setupTest({ excludedWords: ['Robin', 'Ash'] });

  await ctx.remember('Robin Ash has a birthday in May', ['Robin Ash birthday']);

  const context = await ctx.readContext('Robin Ash');

  expect(context.triggered).toStrictEqual([]);
});

test('it matches a phrase by meaning once its vectors are built', async () => {
  const ctx = await setupTest({ encoder: buildMeaningEncoder({ sister: 1, sibling: 1 }).encoder });
  const family = await ctx.remember('Calls her sister on Sundays', ['sister birthday']);

  await ctx.runPhraseEncodeWork();
  await ctx.runPhraseEncodeWork();

  const context = await ctx.readContext('call my sibling');

  expect({
    triggered: context.triggered.map((item) => item.itemID),
    searchMode: context.searchMode,
    fallback: context.fallback,
  }).toStrictEqual({ triggered: [family.itemID], searchMode: 'hybrid', fallback: undefined });
});

test('it falls back to keywords and says so while the vectors are not built', async () => {
  const ctx = await setupTest({ encoder: buildMeaningEncoder({ sister: 1, sibling: 1 }).encoder });
  const family = await ctx.remember('Calls her sister on Sundays', ['sister birthday']);
  const context = await ctx.readContext('sister birthday');

  expect({
    triggered: context.triggered.map((item) => item.itemID),
    searchMode: context.searchMode,
    fallback: context.fallback,
  }).toStrictEqual({ triggered: [family.itemID], searchMode: 'keyword', fallback: 'rebuilding' });
});

test('it says keywords are rebuilding when nothing matches while the vectors are not built', async () => {
  const ctx = await setupTest({ encoder: buildMeaningEncoder({ sister: 1, sibling: 1 }).encoder });

  await ctx.remember('Calls her sister on Sundays', ['sister birthday']);

  const context = await ctx.readContext('tractor parts');

  expect(context).toMatchObject({ triggered: [], searchMode: 'keyword', fallback: 'rebuilding' });
});

test('it falls back to keywords and says so when the encoder fails on the turn', async () => {
  const meaning = buildMeaningEncoder({ sister: 1, sibling: 1 });

  const failing: Encoder = {
    id: meaning.encoder.id,
    open: async (signal) => {
      const session = await meaning.encoder.open(signal);

      return {
        ...session,
        encode: (texts, kind) =>
          kind === 'query'
            ? Promise.reject(new Error('the encoder is down'))
            : session.encode(texts, kind),
      };
    },
  };

  const ctx = await setupTest({ encoder: failing });
  const family = await ctx.remember('Calls her sister on Sundays', ['sister birthday']);

  await ctx.runPhraseEncodeWork();
  await ctx.runPhraseEncodeWork();

  const context = await ctx.readContext('sister birthday');

  expect({
    triggered: context.triggered.map((item) => item.itemID),
    searchMode: context.searchMode,
    fallback: context.fallback,
    reported: ctx.reported,
  }).toStrictEqual({
    triggered: [family.itemID],
    searchMode: 'keyword',
    fallback: 'encoder-failed',
    reported: [{ kind: 'query-encode', owner: 'memory', detail: 'Error' }],
  });
});

test('it brings pinned items into a turn with no text', async () => {
  const ctx = await setupTest();
  const pinned = await ctx.remember('Name is Robin', [], true);
  const context = await ctx.readContext('');

  expect(context).toMatchObject({ pinned: [{ itemID: pinned.itemID }], triggered: [] });
});

test('it leaves out a pinned item that the thread was told of at its version', async () => {
  const ctx = await setupTest();
  const pinned = await ctx.remember('Name is Robin', [], true);
  const context = await ctx.readContext('hello', [], [{ itemID: pinned.itemID, version: 1 }]);

  expect(context.pinned).toStrictEqual([]);
});

test('it brings an item that a match showed before it was pinned, so the thread hears of the pin', async () => {
  const ctx = await setupTest();
  const pinned = await ctx.remember('Name is Robin', [], true);
  const context = await ctx.readContext('hello', [`memory:${pinned.itemID}@1`]);

  expect(context.pinned.map((item) => item.itemID)).toStrictEqual([pinned.itemID]);
});

test('it names each told item that is pinned no more, and never one that was forgotten', async () => {
  const ctx = await setupTest();
  const unpinned = await ctx.remember('Name is Robin', [], true);
  const retired = await ctx.remember('Has a cat', [], true);
  const forgotten = await ctx.remember('Is tall', [], true);

  const told = [unpinned, retired, forgotten].map((item) => ({ itemID: item.itemID, version: 1 }));

  await ctx.owner.act('memory.pin', { itemID: unpinned.itemID, version: 1, isPinned: false });
  await ctx.owner.act('memory.retire', { itemID: retired.itemID, version: 1 });

  await ctx.owner.act('memory.forget', {
    items: [{ itemID: forgotten.itemID, version: 1, state: 'active' }],
  });

  const context = await ctx.readContext('hello', [], told);

  expect({
    unpinned: context.unpinned.map((item) => item.shortID).toSorted(),
    core: context.core,
  }).toStrictEqual({
    unpinned: [unpinned.shortID, retired.shortID].toSorted(),
    core: { items: 0, tokens: 0, budgetTokens: 2000 },
  });
});

test('it brings an edited pinned item again at its new version', async () => {
  const ctx = await setupTest();
  const pinned = await ctx.remember('Name is Robin', [], true);

  await ctx.owner.act('memory.edit', {
    itemID: pinned.itemID,
    version: 1,
    text: 'Name is Robin Ash',
  });

  const context = await ctx.readContext('hello', [], [{ itemID: pinned.itemID, version: 1 }]);

  expect(context.pinned).toMatchObject([{ version: 2, text: 'Name is Robin Ash' }]);
});

test('it never brings an item whose current version the thread holds', async () => {
  const ctx = await setupTest();
  const train = await ctx.remember('Takes the early train to Leeds', ['early train']);
  const bus = await ctx.remember('Takes the early bus to York', ['early train']);

  const context = await ctx.readContext('Is the early train to Leeds running?', [
    `memory:${train.itemID}@1`,
  ]);

  expect(context.triggered.map((item) => item.itemID)).toStrictEqual([bus.itemID]);
});

test('it never brings a pinned item as a match, only once in the pinned list', async () => {
  const ctx = await setupTest();
  const train = await ctx.remember('Takes the early train to Leeds', ['early train'], true);
  const context = await ctx.readContext('Is the early train to Leeds running?');

  expect(context).toMatchObject({ pinned: [{ itemID: train.itemID }], triggered: [] });
});

test('it matches a restored item again and no retired one', async () => {
  const ctx = await setupTest();
  const piano = await ctx.remember('Piano is tuned in spring', ['piano tuning']);

  await ctx.owner.act('memory.retire', { itemID: piano.itemID, version: 1 });

  const retired = await ctx.readContext('piano tuning');

  await ctx.owner.act('memory.restore', { itemID: piano.itemID, version: 1 });

  const restored = await ctx.readContext('piano tuning');

  expect([retired.triggered, restored.triggered.map((item) => item.itemID)]).toStrictEqual([
    [],
    [piano.itemID],
  ]);
});

test('it leaves out a retired pinned item and one whose end time has passed', async () => {
  const ctx = await setupTest();
  const retired = await ctx.remember('Name is Robin', [], true);

  await ctx.owner.act('memory.retire', { itemID: retired.itemID, version: 1 });

  await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Is in Lisbon this week',
    subject: 'owner',
    isPinned: true,
    until: 1_060_000,
  });

  ctx.clock.advance(60_000);

  const context = await ctx.readContext('hello');

  expect(context.pinned).toStrictEqual([]);
});

test('it gives the same context after a restart', async () => {
  const ctx = await setupTest();

  await ctx.remember('Name is Robin', [], true);
  await ctx.remember('Takes the early train to Leeds', ['early train']);

  const input = {
    threadID: 'thread-1',
    epoch: 'start',
    opens: false,
    text: 'Is the early train to Leeds running?',
    given: [],
  };

  const before = await ctx.assistant.act('memory.context', input);
  const restarted = await ctx.restart();
  const after = await restarted.assistant.act('memory.context', input);

  // The first read counted that the item came up, so its usage and the place in the log moved on.
  expect(readDone(after)).toStrictEqual({
    ...readDone(before),
    seq: expect.toBePositive(),
    triggered: [
      expect.objectContaining({
        text: 'Takes the early train to Leeds',
        usage: 'came up 1 time (1 by itself), last just now',
      }),
    ],
  });
});

test('it never brings an item that the thread wrote or recalled since its transcript opened', async () => {
  const ctx = await setupTest();
  const train = await ctx.remember('Takes the early train to Leeds', ['early train']);

  await ctx.inThread('thread-1').act('memory.recall', { itemIDs: [train.itemID] });

  const held = await ctx.readContext('Is the early train running?');

  const other = await readDoneValue(
    ctx.assistant.act('memory.context', {
      threadID: 'thread-2',
      epoch: 'start',
      opens: false,
      text: 'Is the early train running?',
      given: [],
    }),
  );

  expect([held.triggered, other.triggered.map((item) => item.itemID)]).toStrictEqual([
    [],
    [train.itemID],
  ]);
});

test('it names a forgotten item in the news by its short ID alone, and not when you turned that off', async () => {
  const ctx = await setupTest();
  const quiet = await setupTest({ tellsForgets: false });
  const written = await ctx.remember('Likes rain', []);
  const hidden = await quiet.remember('Likes rain', []);
  const before = await ctx.readContext('');
  const quietBefore = await quiet.readContext('');

  await ctx.owner.act('memory.forget', {
    items: [{ itemID: written.itemID, version: 1, state: 'active' }],
  });

  await quiet.owner.act('memory.forget', {
    items: [{ itemID: hidden.itemID, version: 1, state: 'active' }],
  });

  const input = { threadID: 'thread-1', epoch: 'start', opens: false, text: '', given: [] };

  const told = await readDoneValue(
    ctx.assistant.act('memory.context', { ...input, toldSeq: before.seq }),
  );

  const untold = await readDoneValue(
    quiet.assistant.act('memory.context', { ...input, toldSeq: quietBefore.seq }),
  );

  expect([told.news, untold.news]).toStrictEqual([
    [
      {
        itemID: written.itemID,
        shortID: written.shortID,
        change: 'forgotten',
        wordsVersion: null,
        text: null,
        provenance: null,
        by: 'owner',
        threadID: null,
      },
    ],
    [],
  ]);
});

test('it gives no news of a change to labels alone', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('Likes rain', []);
  const before = await ctx.readContext('');

  await readDoneValue(
    ctx.owner.act('memory.edit', { itemID: written.itemID, version: 1, gist: 'likes wet days' }),
  );

  const after = await readDoneValue(
    ctx.assistant.act('memory.context', {
      threadID: 'thread-1',
      epoch: 'start',
      opens: false,
      text: '',
      given: [],
      toldSeq: before.seq,
    }),
  );

  expect(after.news).toStrictEqual([]);
});
