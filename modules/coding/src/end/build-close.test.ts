import { expect, test } from 'bun:test';
import { startCodingHost } from '../test-utils/start-coding-host.ts';

test('it closes an ended session, and keeps its history', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  await ctx.readAs(null, 'coding.stop', { codingID });
  await ctx.readAs(null, 'coding.close', { codingID });

  const page = await ctx.readAs(null, 'coding.open', { codingID });

  expect(page).toMatchObject({
    brief: 'Make the gate close.',
    isClosed: true,
    history: [{ what: 'ended' }],
  });
});

test('it takes a closed session off the list of the ones that ended', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const gate = await ctx.start('home');

  await ctx.readAs(null, 'coding.stop', { codingID: gate });

  const before = await ctx.readAs(null, 'coding.list', { ended: true });

  await ctx.readAs(null, 'coding.close', { codingID: gate });

  const after = await ctx.readAs(null, 'coding.list', { ended: true });

  expect({ before, after }).toMatchObject({
    before: { sessions: [{ codingID: gate }] },
    after: { sessions: [] },
  });
});
