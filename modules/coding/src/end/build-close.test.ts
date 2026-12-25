import { expect, test } from 'bun:test';
import { startCodingHost } from '../test-utils/start-coding-host.ts';

test('it takes an ended session off the work that the tasks page shows, and keeps its history', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  await ctx.readAs(null, 'coding.stop', { codingID });

  const before = await ctx.readWork();

  await ctx.readAs(null, 'coding.close', { codingID });

  const after = await ctx.readWork();
  const page = await ctx.readAs(null, 'coding.open', { codingID });

  expect({ before, after, page }).toMatchObject({
    before: [{ name: 'Fix the gate', state: 'Ended', href: `/coding/${codingID}` }],
    after: [],
    page: { brief: 'Make the gate close.', isClosed: true, history: [{ what: 'ended' }] },
  });
});
