import { expect, test } from 'bun:test';
import { startWebHost } from './start-web-host.ts';

test('it answers each URL that a test writes, and no other', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'High at 6.');

  const written = await ctx.fetch({ url: 'https://tides.test/spring' });
  const other = await ctx.fetch({ url: 'https://tides.test/neap' });

  expect([written, other, ctx.requests]).toMatchObject([
    { value: { status: 200, text: 'High at 6.' } },
    { value: { status: 404 } },
    ['https://tides.test/spring', 'https://tides.test/neap'],
  ]);
});
