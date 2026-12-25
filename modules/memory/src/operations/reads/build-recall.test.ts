import { expect, test } from 'bun:test';
import { toItemID } from '../../items/to-item-id.ts';
import { readDone, readDoneValue } from '../../test-utils/read-done.ts';
import { readRecalled } from '../../test-utils/read-recalled.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

function setupTest() {
  return startMemoryHost({ startMs: 1_000_000 });
}

test('it recalls an item by the words of a query, with its sources, labels and score', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'The Elm Street library closes at six on Sundays',
      subject: 'owner',
      sourceIDs: [letter],
      gist: 'library hours',
      topic: 'town/library',
      triggers: ['library'],
    }),
  );

  await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Allergic to hazelnuts',
    subject: 'owner',
  });

  const recalled = await ctx.assistant.act('memory.recall', {
    query: 'When does the library close on Sundays?',
  });

  expect(readDone(recalled)).toStrictEqual({
    kind: 'recalled',
    items: [
      {
        itemID: written.itemID,
        shortID: written.shortID,
        version: 1,
        wordsVersion: 1,
        writtenBy: 'owner',
        threadID: null,
        model: null,
        usage: 'never came up',
        state: 'active',
        subject: 'owner',
        provenance: 'owner',
        labelsProvenance: 'owner',
        text: 'The Elm Street library closes at six on Sundays',
        gist: 'library hours',
        topic: 'town/library',
        triggers: ['library'],
        isPinned: false,
        untilMs: null,
        createdAtMs: 1_000_000,
        editedAtMs: 1_000_000,
        sources: [{ source: letter, isForgotten: false, words: 'the letters.letter' }],
        search: { score: expect.toBePositive() },
      },
    ],
    missing: [],
    searchMode: 'keyword',
    after: null,
  });
});

test('it reads named items in the order named, and lists a name it cannot find as missing', async () => {
  const ctx = await setupTest();

  const first = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const second = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes snow', subject: 'owner' }),
  );

  const unknown = toItemID(crypto.randomUUID());

  const recalled = await ctx.owner.act('memory.recall', {
    itemIDs: [second.itemID, unknown, first.itemID],
  });

  expect({
    texts: readRecalled(recalled).items.map((item) => item.text),
    missing: readRecalled(recalled).missing,
  }).toStrictEqual({ texts: ['Likes snow', 'Likes rain'], missing: [unknown] });
});

test('it recalls the best match first, with each match under its own score', async () => {
  const ctx = await setupTest();

  const remember = (text: string) =>
    ctx.owner.act('memory.remember', { ...ctx.labels, text, subject: 'owner' });

  await remember('The library sells old maps');
  await remember('The Elm Street library closes at six');

  const recalled = await ctx.owner.act('memory.recall', { query: 'Elm Street library' });

  const [best, weak] = readRecalled(recalled).items;

  expect([best?.text, weak?.text]).toStrictEqual([
    'The Elm Street library closes at six',
    'The library sells old maps',
  ]);

  expect(best?.search?.score).toBeGreaterThan(weak?.search?.score ?? Number.POSITIVE_INFINITY);
});

test("it gives an edited item its current version's provenance", async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  await ctx.assistant.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Likes heavy rain',
  });

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  expect(readRecalled(recalled).items).toMatchObject([
    { version: 2, text: 'Likes heavy rain', provenance: 'untrusted' },
  ]);
});

test('it reads 3 named items in as many reads as 1', async () => {
  const ctx = await setupTest();

  const remember = (text: string) =>
    readDoneValue(ctx.owner.act('memory.remember', { ...ctx.labels, text, subject: 'owner' }));

  const rain = await remember('Likes rain');
  const snow = await remember('Likes snow');
  const fog = await remember('Likes fog');

  // Recalls the items, with how many reads the store ran for it.
  const recallCounted = async (items: readonly (typeof rain.itemID)[]) => {
    const statements = ctx.store.recordStatements();

    const recalled = await ctx.owner.act('memory.recall', { itemIDs: [...items] });

    const reads = statements.filter((statement) => statement.sql.startsWith('select'));

    return { texts: readRecalled(recalled).items.map((item) => item.text), reads: reads.length };
  };

  const one = await recallCounted([rain.itemID]);
  const three = await recallCounted([fog.itemID, rain.itemID, snow.itemID]);

  expect(three).toStrictEqual({
    texts: ['Likes fog', 'Likes rain', 'Likes snow'],
    reads: one.reads,
  });
});

test('it lists only the subjects a recall asks for', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' });

  await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Answers in short sentences',
    subject: 'self',
  });

  const recalled = await ctx.owner.act('memory.recall', { subjects: ['self'] });

  expect(readRecalled(recalled).items.map((item) => item.text)).toStrictEqual([
    'Answers in short sentences',
  ]);
});

test('it lists at most the limit a recall asks for', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' });
  await ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes snow', subject: 'owner' });

  const recalled = await ctx.owner.act('memory.recall', { limit: 1 });

  expect(readRecalled(recalled).items).toHaveLength(1);
});

test('it finds items by their gist, topic and triggers as well as their text', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Opens at nine',
    subject: 'owner',
    gist: 'library hours',
    topic: 'town/library',
    triggers: ['Saturday'],
  });

  const byGist = await ctx.assistant.act('memory.recall', { query: 'hours' });
  const byTrigger = await ctx.assistant.act('memory.recall', { query: 'saturday' });

  expect(
    [readRecalled(byGist).items, readRecalled(byTrigger).items].map((items) => items.length),
  ).toStrictEqual([1, 1]);
});

test('it names each recalled item as a source of the result', async () => {
  const ctx = await setupTest();

  const first = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const second = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes snow', subject: 'owner' }),
  );

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [second.itemID, first.itemID] });

  expect(recalled).toMatchObject({
    kind: 'done',
    sources: [
      { type: 'memory.item', id: second.itemID },
      { type: 'memory.item', id: first.itemID },
    ],
  });
});

test('it opens a topic as one line for each item, its sub-topics too, and lists every topic with its count', async () => {
  const ctx = await setupTest();

  const cafe = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'The cafe opens at eight',
      gist: 'cafe hours',
      topic: 'Places/Cafe',
      subject: 'owner',
    }),
  );

  await ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'shared' });

  const topic = await ctx.assistant.act('memory.recall', { topic: 'places' });
  const topics = await ctx.assistant.act('memory.recall', { topics: true });

  expect([readDone(topic), readDone(topics)]).toStrictEqual([
    {
      kind: 'topic',
      lines: [
        {
          itemID: cafe.itemID,
          shortID: cafe.shortID,
          provenance: 'owner',
          gist: 'cafe hours',
          topic: 'Places/Cafe',
          subject: 'owner',
          isPinned: false,
          version: 1,
        },
      ],
      total: 1,
      after: null,
    },
    {
      kind: 'topics',
      topics: [
        { topic: 'Places/Cafe', subject: 'owner', provenance: 'owner', count: 1 },
        { topic: 'Misc', subject: 'shared', provenance: 'owner', count: 1 },
      ],
      total: 2,
      after: null,
    },
  ]);
});

test('it opens a topic by its name as the index shows it, with its marks replaced', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Opens at nine',
      subject: 'owner',
      topic: 'Cafe \u{201C}Fern\u{201D}',
    }),
  );

  const opened = await ctx.assistant.act('memory.recall', { topic: "Cafe 'Fern'" });

  expect(readDone(opened)).toMatchObject({ lines: [{ itemID: written.itemID }] });
});

test('it counts what the assistant found, and nothing that you read', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  await ctx.owner.act('memory.recall', { query: 'rain' });
  await ctx.assistant.act('memory.recall', { query: 'rain' });

  const read = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  expect(readRecalled(read).items.map((item) => item.usage)).toStrictEqual([
    'came up 1 time (1 in searches), last just now',
  ]);
});

test('it returns every item a recall names, and names those that an asked limit leaves out', async () => {
  const ctx = await setupTest();

  const rain = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const snow = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes snow', subject: 'owner' }),
  );

  const itemIDs = [rain.itemID, snow.itemID];

  const whole = await ctx.assistant.act('memory.recall', { itemIDs });
  const cut = await ctx.assistant.act('memory.recall', { itemIDs, limit: 1 });

  expect([whole, cut].map((recalled) => readRecalled(recalled))).toMatchObject([
    { items: [{ itemID: rain.itemID }, { itemID: snow.itemID }] },
    { items: [{ itemID: rain.itemID }], leftOut: [snow.shortID] },
  ]);
});
