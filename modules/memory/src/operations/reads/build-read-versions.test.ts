import { expect, test } from 'bun:test';
import { readDoneValue } from '../../test-utils/read-done.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

test('it reads an item as it was at a version, and gives no words once it is forgotten', async () => {
  const ctx = await startMemoryHost();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Opens at ten',
      subject: 'owner',
    }),
  );

  const edited = await readDoneValue(
    ctx.owner.act('memory.edit', { itemID: written.itemID, version: 1, text: 'Opens at nine' }),
  );

  const input = {
    versions: [{ itemID: written.itemID, version: 1 }],
    threadID: 'thread-1',
    untilMs: 0,
  };

  const before = await readDoneValue(ctx.owner.act('memory.read-versions', input));

  await ctx.owner.act('memory.forget', {
    items: [{ itemID: written.itemID, version: edited.version, state: 'active' }],
  });

  const after = await readDoneValue(ctx.owner.act('memory.read-versions', input));

  const base = {
    itemID: written.itemID,
    shortID: written.shortID,
    version: 1,
    score: null,
    agentID: null,
    isSystem: false,
  };

  expect([before.versions, after.versions]).toStrictEqual([
    [{ ...base, text: 'Opens at ten' }],
    [{ ...base, text: null }],
  ]);
});

test('it gives the score of the last time the thread was shown the item, up to the end of the turn', async () => {
  const ctx = await startMemoryHost({ startMs: 1000, wordScores: { ferns: 7 } });

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      isSystem: true,
      text: 'Waters ferns',
      subject: 'owner',
    }),
  );

  ctx.clock.advance(1000);

  await ctx.inThread('thread-1').act('memory.recall', { query: 'ferns' });

  ctx.clock.advance(1000);

  await ctx.inThread('thread-1').act('memory.recall', { itemIDs: [written.itemID] });

  const readScore = async (threadID: string, untilMs: number) => {
    const read = await readDoneValue(
      ctx.owner.act('memory.read-versions', {
        versions: [{ itemID: written.itemID, version: 1 }],
        threadID,
        untilMs,
      }),
    );

    return read.versions[0]?.score;
  };

  expect([
    await readScore('thread-1', 1999),
    await readScore('thread-1', 2000),
    await readScore('thread-1', 3000),
    await readScore('thread-2', 3000),
  ]).toStrictEqual([null, 7, null, null]);
});
