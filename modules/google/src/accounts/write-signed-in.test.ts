import { expect, test } from 'bun:test';
import { DAY_MS } from '../constants.ts';
import { startGoogleHost } from '../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  return { ...host, robin: { subject: '1001', address: 'robin@library.example' } };
}

test('it tells once, 3 days before a sign-in ends', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin, { lastsMs: 7 * DAY_MS });
  await ctx.advance(4 * DAY_MS - 1);

  const before = await ctx.readNews();

  await ctx.advance(1);
  await ctx.advance(DAY_MS);

  const news = await ctx.readNews();

  expect(before).toStrictEqual([]);

  expect(news).toStrictEqual([
    'The sign-in of a Google account ends at 2027-03-08T09:00:00.000Z. It works until then. Wren can sign in to it again on the Google page, at /google. The account: robin@library.example',
  ]);
});

test('it tells nothing of an end that a new sign-in put off', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin, { lastsMs: 7 * DAY_MS });

  await ctx.advance(2 * DAY_MS);
  await ctx.connect(ctx.robin, { accountID, lastsMs: 30 * DAY_MS });
  await ctx.advance(3 * DAY_MS);

  const news = await ctx.readNews();

  expect(news).toStrictEqual([]);
});

test('it tells nothing of the end of an account that you forgot', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin, { lastsMs: 7 * DAY_MS });

  await ctx.act('google.forget-account', { accountID });
  await ctx.advance(5 * DAY_MS);

  const news = await ctx.readNews();

  expect(news).toStrictEqual(['Wren removed a Google account from nixie.']);
});
