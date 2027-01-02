import { expect, test } from 'bun:test';
import type { ContextBlock, ContextQuery } from '@heynixie/agent';
import { readDoneValue } from '../test-utils/read-done.ts';
import { startMemoryHost } from '../test-utils/start-memory-host.ts';
import type { MemoryHostOptions } from '../test-utils/start-memory-host.ts';
import { makeMemoryContext } from './make-memory-context.ts';

async function setupTest(options: Pick<MemoryHostOptions, 'index'> = {}) {
  const ctx = await startMemoryHost({ startMs: Date.parse('2027-05-08T00:00:00Z'), ...options });

  const acted: string[] = [];

  const readContext = makeMemoryContext({
    canRecall: true,
    relatedAfter: ['triggers.set'],
    nowMs: () => ctx.clock.now(),
    newID: () => 'fresh',
    ownerName: 'Robin',
  });

  // The loop's act for the thread, as the assistant.
  const act = (operation: string, input: unknown) => {
    acted.push(operation);

    return ctx.assistant.actByName(operation, input);
  };

  return {
    ...ctx,
    acted,

    // The context of a turn whose next request carries the blocks.
    readContext: (carried: readonly ContextBlock[], query: Partial<ContextQuery> = {}) =>
      readContext(
        {
          threadID: 'thread-1',
          text: 'hello',
          zone: 'UTC',
          changed: [],
          givenItems: carried.flatMap((block) => block.shownItems ?? []),
          contextWindow: 0,
          model: 'orchard-large',
          opening: null,
          act,
          ...query,
        },
        new AbortController().signal,
      ),
    remember: (text: string, triggers: readonly string[] = []) =>
      readDoneValue(
        ctx.owner.act('memory.remember', {
          ...ctx.labels,
          isSystem: true,
          text,
          subject: 'owner',
          triggers: [...triggers],
        }),
      ),
  };
}

test("it hands the model loop an index block whose shown item matches the loop's shown item form", async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('Name is Robin');
  const blocks = await ctx.readContext([], { opening: 'first' });

  expect(blocks).toStrictEqual([
    {
      title: 'Memory index',
      opensAs: 'memory-index',
      text: expect.stringContaining(`[${written.shortID}]`),
      shownItems: [expect.stringMatching(/^memory-news:all@\d+$/u)],
    },
  ]);
});

test.each([
  { name: 'memory is empty', options: {}, texts: [] },
  {
    name: 'the index is turned off',
    options: { index: { tokens: 0, openTopicItems: 25, topicPage: 200 } },
    texts: ['Waters the ferns on Mondays'],
  },
])(
  'it tells a thread that takes news of a change made since its transcript opened while $name',
  async (row) => {
    const ctx = await setupTest(row.options);

    await Promise.all(row.texts.map((text) => ctx.remember(text)));

    const opened = await ctx.readContext([], { opening: 'first' });

    await ctx.remember('Waters the herbs on Sundays');

    const changed = await ctx.readContext(opened);
    const after = await ctx.readContext([...opened, ...changed]);

    expect({
      opened: opened.map((block) => block.text),
      changed: changed.map((block) => block.title),
      after,
    }).toStrictEqual({ opened: [''], changed: ['Memory news'], after: [] });
  },
);

test('it says again how far a thread was told once the next request no longer carries that', async () => {
  const ctx = await setupTest();
  const restarted = await ctx.readContext([]);

  await ctx.remember('Waters the herbs on Sundays');

  const changed = await ctx.readContext(restarted);

  expect({
    restarted: restarted.map((block) => [block.text, block.shownItems?.length]),
    changed: changed.map((block) => block.title),
  }).toStrictEqual({ restarted: [['', 1]], changed: ['Memory news'] });
});

test('it sends a matched item once while the loop says the next request still carries it', async () => {
  const ctx = await setupTest();

  await ctx.remember('Takes the early train to Leeds', ['early train']);

  const query = { threadID: 'thread-2', text: 'the early train' };

  const first = await ctx.readContext([], query);
  const second = await ctx.readContext(first, query);

  expect([first.map((block) => block.title), second]).toStrictEqual([
    ['Memory index', 'Memory that may bear on this turn'],
    [],
  ]);
});

test('it tells a lapsed item in the news once', async () => {
  const ctx = await setupTest();
  const opened = await ctx.readContext([], { opening: 'first' });

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      isSystem: true,
      text: 'Is in Lisbon this week',
      subject: 'owner',
      until: ctx.clock.now() + 60_000,
    }),
  );

  const added = await ctx.readContext(opened);

  ctx.clock.advance(60_000);

  await ctx.runWorker('memory.lapse');

  const lapsed = await ctx.readContext([...opened, ...added]);
  const after = await ctx.readContext([...opened, ...added, ...lapsed]);

  expect({ lapsed: lapsed.map((block) => block.text), after }).toStrictEqual({
    lapsed: [
      expect.stringMatching(
        new RegExp(
          `\\n- Lapsed from memory \\[${written.shortID}\\], set to last until [^\\n]+: <memory-text fence="[^"]+">\\nIs in Lisbon this week\\n`,
          'u',
        ),
      ),
    ],
    after: [],
  });
});

test('it fails when memory could not be read', async () => {
  const ctx = await setupTest();

  await expect(
    ctx.readContext([], {
      act: () => Promise.resolve({ kind: 'unreachable', operation: 'memory.context' }),
    }),
  ).rejects.toThrowWithMessage(
    Error,
    'memory context ended unreachable, so your memory could not be read',
  );
});

test("it keeps reading memory for a thread that carries more shown items than the cap, of its own and of others', and resends nothing it still carries", async () => {
  const ctx = await setupTest();

  await ctx.remember('Takes the early train to Leeds', ['early train']);

  const first = await ctx.readContext([], { threadID: 'thread-2', text: 'the early train' });

  const carried = Array.from({ length: 1500 }, (_unused, index) => [
    `notebook:n${index}@1`,
    `memory:old-${index}@1`,
  ]);

  const blocks = await ctx.readContext([], {
    threadID: 'thread-2',
    text: 'the early train',
    givenItems: [...carried.flat(), ...first.flatMap((block) => block.shownItems ?? [])],
  });

  expect([first.map((block) => block.title), blocks]).toStrictEqual([
    ['Memory index', 'Memory that may bear on this turn'],
    [],
  ]);
});

test('it reads nothing when it is asked only about what an action changed', async () => {
  const ctx = await setupTest();

  await ctx.remember('Name is Robin');

  const blocks = await ctx.readContext([], {
    text: '',
    changed: [{ operation: 'notes.write', text: 'The gate code is with Robin' }],
  });

  expect({ blocks, acted: ctx.acted }).toStrictEqual({ blocks: [], acted: [] });
});

test('it tells the conversation once of a change that you made on the page', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.inThread('thread-1').act('memory.remember', {
      ...ctx.labels,
      text: 'Waters the ferns on Mondays',
      subject: 'owner',
    }),
  );

  const opened = await ctx.readContext([], { opening: 'first' });

  await readDoneValue(
    ctx.owner.act('memory.edit', {
      itemID: written.itemID,
      version: 1,
      text: 'Waters the ferns on Fridays',
    }),
  );

  const changed = await ctx.readContext(opened);
  const after = await ctx.readContext([...opened, ...changed]);

  expect({ changed: changed.map((block) => block.text), after }).toStrictEqual({
    changed: [
      expect.stringContaining(
        `- Changed in memory by Robin [${written.shortID}], which now reads: <memory-text fence="`,
      ),
    ],
    after: [],
  });
});

test('it tells a transcript that replaces an older one of a change that the older one never heard', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('Waters the ferns on Mondays');
  const older = await ctx.readContext([], { opening: 'first' });

  await readDoneValue(
    ctx.owner.act('memory.edit', {
      itemID: written.itemID,
      version: 1,
      text: 'Waters the ferns on Fridays',
    }),
  );

  const opened = await ctx.readContext([], {
    opening: 'model',
    heardItems: older.flatMap((block) => block.shownItems ?? []),
  });

  const after = await ctx.readContext(opened);

  expect({ opened: opened.map((block) => block.text), after }).toStrictEqual({
    opened: [
      expect.stringContaining(`[${written.shortID}]`),
      expect.stringContaining('Waters the ferns on Fridays'),
    ],
    after: [],
  });
});

test('it tells a summarised transcript of a change once, when it still carries the news', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('Waters the ferns on Mondays');
  const older = await ctx.readContext([], { opening: 'first' });

  await readDoneValue(
    ctx.owner.act('memory.edit', {
      itemID: written.itemID,
      version: 1,
      text: 'Waters the ferns on Fridays',
    }),
  );

  const news = await ctx.readContext(older);

  const opened = await ctx.readContext(news, {
    opening: 'compaction',
    heardItems: older.flatMap((block) => block.shownItems ?? []),
  });

  expect(opened.map((block) => block.title)).toStrictEqual(['Memory index']);
});

test('it brings an item that bears on what a step changed, and only once', async () => {
  const ctx = await setupTest();

  await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      isSystem: true,
      text: 'The balcony ferns need rainwater',
      subject: 'owner',
    }),
  );

  const query = {
    text: '',
    changed: [{ operation: 'triggers.set', text: 'Water the balcony ferns' }],
  };

  const related = await ctx.readContext([], query);
  const after = await ctx.readContext(related, query);

  expect({ related: related.map((block) => block.text), after }).toStrictEqual({
    related: [expect.stringContaining('The balcony ferns need rainwater')],
    after: [],
  });
});
