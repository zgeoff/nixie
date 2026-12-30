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

  const closed = await ctx.start('home');
  const kept = await ctx.start('home');

  await ctx.readAs(null, 'coding.stop', { codingID: closed });
  await ctx.readAs(null, 'coding.stop', { codingID: kept });
  await ctx.readAs(null, 'coding.close', { codingID: closed });

  const listed = await ctx.readAs(null, 'coding.list', { ended: true });

  expect(listed).toStrictEqual({ sessions: [expect.objectContaining({ codingID: kept })] });
});
