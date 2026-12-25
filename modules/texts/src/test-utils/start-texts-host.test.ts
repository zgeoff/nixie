import { expect, test } from 'bun:test';
import { startTextsHost } from './start-texts-host.ts';

test('it starts with no number, and connects one that takes the texts it is given', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.deliver({ providerID: 'SM1' });

  await ctx.advance(20_000);

  const listed = await ctx.listTexts();

  expect(listed).toMatchObject({ number: '+15550100002', texts: [{ from: '+15550100001' }] });
});
