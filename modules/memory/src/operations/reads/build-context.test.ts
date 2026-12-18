import { expect, test } from 'bun:test';
import { readDone, readDoneValue } from '../../test-utils/read-done.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

function setupTest() {
  return startMemoryHost({ startMs: 1_000_000 });
}

test('it brings every pinned item and each item that matches the turn closely', async () => {
  const ctx = await setupTest();

  const pinned = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Name is Robin',
      subject: 'owner',
      isPinned: true,
    }),
  );

  const train = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Takes the early train to Leeds',
      subject: 'owner',
    }),
  );

  await ctx.owner.act('memory.remember', { text: 'Allergic to hazelnuts', subject: 'owner' });

  const context = await ctx.assistant.act('memory.context', {
    threadID: 'thread-1',
    text: 'Is the early train to Leeds running?',
    given: [],
  });

  expect(readDone(context)).toMatchObject({
    pinned: [{ itemID: pinned.itemID, version: 1 }],
    triggered: [{ itemID: train.itemID, version: 1 }],
    searchMode: 'keyword',
  });
});

test('it brings 3 pinned and 3 matching items in as many reads as 1 of each', async () => {
  const ctx = await setupTest();

  const remember = (text: string, isPinned: boolean) =>
    readDoneValue(ctx.owner.act('memory.remember', { text, subject: 'owner', isPinned }));

  // Reads the context, with how many reads the store ran for it.
  const readCounted = async () => {
    const statements = ctx.store.recordStatements();

    const context = await ctx.assistant.act('memory.context', {
      threadID: 'thread-1',
      text: 'Is the early train to Leeds running?',
      given: [],
    });

    const reads = statements.filter((statement) => statement.sql.startsWith('select'));

    return { context: readDone(context), reads: reads.length };
  };

  await remember('Name is Robin', true);
  await remember('Takes the early train to Leeds', false);

  const one = await readCounted();

  await remember('Has a cat', true);
  await remember('Is tall', true);
  await remember('Books the early train to Leeds', false);
  await remember('Likes the early train to Leeds', false);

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

test('it leaves out an item that shares only one word with the turn', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.remember', {
    text: 'Takes the early train to Leeds',
    subject: 'owner',
  });

  const context = await ctx.assistant.act('memory.context', {
    threadID: 'thread-1',
    text: 'Any news from Leeds?',
    given: [],
  });

  expect(readDone(context).triggered).toStrictEqual([]);
});

test('it brings pinned items into a turn with no text', async () => {
  const ctx = await setupTest();

  const pinned = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Name is Robin',
      subject: 'owner',
      isPinned: true,
    }),
  );

  const context = await ctx.assistant.act('memory.context', {
    threadID: 'thread-1',
    text: '',
    given: [],
  });

  expect(readDone(context)).toMatchObject({ pinned: [{ itemID: pinned.itemID }], triggered: [] });
});

test('it leaves out a pinned item the next request still carries at its version', async () => {
  const ctx = await setupTest();

  const pinned = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Name is Robin',
      subject: 'owner',
      isPinned: true,
    }),
  );

  const context = await ctx.assistant.act('memory.context', {
    threadID: 'thread-1',
    text: 'hello',
    given: [`memory:${pinned.itemID}@1`],
  });

  expect(readDone(context).pinned).toStrictEqual([]);
});

test('it brings an edited pinned item again at its new version', async () => {
  const ctx = await setupTest();

  const pinned = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Name is Robin',
      subject: 'owner',
      isPinned: true,
    }),
  );

  await ctx.owner.act('memory.edit', {
    item: pinned.itemID,
    version: 1,
    text: 'Name is Robin Ash',
  });

  const context = await ctx.assistant.act('memory.context', {
    threadID: 'thread-1',
    text: 'hello',
    given: [`memory:${pinned.itemID}@1`],
  });

  expect(readDone(context).pinned).toMatchObject([{ version: 2, text: 'Name is Robin Ash' }]);
});

test('it leaves out a matching item the next request still carries at its version', async () => {
  const ctx = await setupTest();

  const train = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Takes the early train to Leeds',
      subject: 'owner',
    }),
  );

  const context = await ctx.assistant.act('memory.context', {
    threadID: 'thread-1',
    text: 'Is the early train to Leeds running?',
    given: [`memory:${train.itemID}@1`],
  });

  expect(readDone(context).triggered).toStrictEqual([]);
});

test('it brings a pinned item once in the pinned list, never also as a match', async () => {
  const ctx = await setupTest();

  const train = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Takes the early train to Leeds',
      subject: 'owner',
      isPinned: true,
    }),
  );

  const context = await ctx.assistant.act('memory.context', {
    threadID: 'thread-1',
    text: 'Is the early train to Leeds running?',
    given: [],
  });

  expect(readDone(context)).toMatchObject({ pinned: [{ itemID: train.itemID }], triggered: [] });
});

test('it leaves out a retired pinned item and one whose end time has passed', async () => {
  const ctx = await setupTest();

  const retired = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Name is Robin',
      subject: 'owner',
      isPinned: true,
    }),
  );

  await ctx.owner.act('memory.retire', { item: retired.itemID, version: 1 });

  await ctx.owner.act('memory.remember', {
    text: 'Is in Lisbon this week',
    subject: 'owner',
    isPinned: true,
    until: 1_060_000,
  });

  ctx.clock.advance(60_000);

  const context = await ctx.assistant.act('memory.context', {
    threadID: 'thread-1',
    text: 'hello',
    given: [],
  });

  expect(readDone(context).pinned).toStrictEqual([]);
});

test('it gives the same context after a restart', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.remember', {
    text: 'Name is Robin',
    subject: 'owner',
    isPinned: true,
  });

  await ctx.owner.act('memory.remember', {
    text: 'Takes the early train to Leeds',
    subject: 'owner',
  });

  const input = { threadID: 'thread-1', text: 'Is the early train to Leeds running?', given: [] };

  const before = await ctx.assistant.act('memory.context', input);
  const restarted = await ctx.restart();
  const after = await restarted.assistant.act('memory.context', input);

  expect(readDone(after)).toStrictEqual(readDone(before));
});
