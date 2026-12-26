import { expect, test } from 'bun:test';
import { DAY_MS } from '../constants.ts';
import { startGoogleHost } from '../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  return {
    ...host,
    robin: { subject: '1001', address: 'robin@library.example' },

    // The first sentence of each piece of news.
    readTopics: async () => {
      const news = await host.readNews();

      return news.map((words) => words.split('. ')[0]);
    },
  };
}

test('it tells of a long break that fell due while the account was off, as you turn it on', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  ctx.google.endGrants(ctx.robin.address);

  await ctx.advance(DAY_MS);
  await ctx.act('google.turn-off', { accountID });
  await ctx.advance(3 * DAY_MS);

  const whileOff = await ctx.readTopics();

  await ctx.act('google.turn-on', { accountID });

  const topics = await ctx.readTopics();

  expect(whileOff).toStrictEqual([
    'A Google account stopped working',
    'Wren turned a Google account off',
  ]);

  expect(topics.slice(2)).toStrictEqual([
    'Wren turned a Google account on again',
    'A Google account stopped working',
    "A Google account still doesn't work after 2 days",
  ]);
});

test('it tells of an end that came near while the account was off, as you turn it on', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin, { lastsMs: 7 * DAY_MS });

  await ctx.act('google.turn-off', { accountID });
  await ctx.advance(5 * DAY_MS);
  await ctx.act('google.turn-on', { accountID });

  const topics = await ctx.readTopics();

  expect(topics).toStrictEqual([
    'Wren turned a Google account off',
    'Wren turned a Google account on again',
    'The sign-in of a Google account ends at 2027-03-08T09:00:00.000Z',
  ]);
});

test('it repeats nothing that it told before you turned the account off', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin, { lastsMs: 7 * DAY_MS });

  await ctx.advance(5 * DAY_MS);
  await ctx.act('google.turn-off', { accountID });
  await ctx.act('google.turn-on', { accountID });

  const topics = await ctx.readTopics();

  expect(topics).toStrictEqual([
    'The sign-in of a Google account ends at 2027-03-08T09:00:00.000Z',
    'Wren turned a Google account off',
    'Wren turned a Google account on again',
  ]);
});

test('it tells nothing of an end that is still far off', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin, { lastsMs: 7 * DAY_MS });

  await ctx.act('google.turn-off', { accountID });
  await ctx.advance(DAY_MS);
  await ctx.act('google.turn-on', { accountID });

  const topics = await ctx.readTopics();

  expect(topics).toStrictEqual([
    'Wren turned a Google account off',
    'Wren turned a Google account on again',
  ]);
});
