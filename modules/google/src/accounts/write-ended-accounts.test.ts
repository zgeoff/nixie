import { expect, test } from 'bun:test';
import { DAY_MS, GOOGLE } from '../constants.ts';
import { startGoogleHost } from '../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  const robin = { subject: '1001', address: 'robin@library.example' };

  return {
    ...host,
    robin,
    readAccount: async () => {
      const listed = await host.listAccounts();

      return listed.accounts.map((account) => ({
        state: account.state,
        brokenSinceMs: account.brokenSinceMs,
      }));
    },

    // The first sentence of each piece of news.
    readTopics: async () => {
      const news = await host.readNews();

      return news.map((words) => words.split('. ')[0]);
    },
  };
}

test('it ends an account at the end of its sign-in, and tells of it once, though Google still renews it', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin, { lastsMs: 60 * 60_000 });
  await ctx.advance(60 * 60_000 - 1);

  const before = await ctx.readAccount();

  await ctx.advance(1);

  const after = await ctx.readAccount();

  await ctx.advance(DAY_MS);

  const news = await ctx.readNews();

  expect({ before, after }).toStrictEqual({
    before: [{ state: 'working', brokenSinceMs: null }],
    after: [{ state: 'ended', brokenSinceMs: Date.parse('2027-03-01T10:00:00Z') }],
  });

  expect(news).toHaveLength(2);

  expect(news[1]).toStartWith(
    'A Google account stopped working. Google ended its sign-in, so only a new sign-in helps. It broke at 2027-03-01T10:00:00.000Z.',
  );
});

test.each([
  ['google.mail-search', { query: 'pears' }],
  ['google.calendar-list-events', { from: '2027-03-01T00:00:00Z', to: '2027-03-02T00:00:00Z' }],
  ['google.drive-search', { query: 'pears' }],
  ['google.drive-create', { name: 'Pears', text: 'Prune them.', as: 'text' }],
])(
  'it refuses %s once the sign-in ended, and asks Google for nothing',
  async (operation, input) => {
    const ctx = await setupTest();
    const accountID = await ctx.connect(ctx.robin, { lastsMs: 60 * 60_000 });

    await ctx.advance(60 * 60_000);

    const sent = ctx.google.requests.length;

    const refused = await ctx.act(operation, input);

    await ctx.advance(DAY_MS);

    expect(refused).toMatchObject({
      kind: 'refused',
      refusal: { kind: 'sign-in-again', accountID },
    });

    expect(ctx.google.requests.slice(sent)).toStrictEqual([]);
  },
);

test('it notes an end that came while nixie was down, from the time of the end', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin, { lastsMs: 60 * 60_000 });

  ctx.clock.advance(5 * 60 * 60_000);

  await ctx.crash();
  await ctx.crash();

  const account = await ctx.readAccount();
  const topics = await ctx.readTopics();

  expect(account).toStrictEqual([
    { state: 'ended', brokenSinceMs: Date.parse('2027-03-01T10:00:00Z') },
  ]);

  expect(topics.filter((topic) => topic === 'A Google account stopped working')).toHaveLength(1);
});

test('it tells once more after 2 days, and of the return with your next sign-in', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin, { lastsMs: 60 * 60_000 });

  await ctx.advance(60 * 60_000);
  await ctx.advance(2 * DAY_MS);
  await ctx.connect(ctx.robin, { accountID });
  await ctx.advance(DAY_MS);

  const account = await ctx.readAccount();
  const topics = await ctx.readTopics();

  expect(account).toStrictEqual([{ state: 'working', brokenSinceMs: null }]);

  expect(topics.slice(1)).toStrictEqual([
    'A Google account stopped working',
    "A Google account still doesn't work after 2 days",
    'A Google account works again',
  ]);
});

test('it refuses a change that waited for your yes past the end, and writes nothing', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin, { lastsMs: 60 * 60_000 });

  ctx.asks.add('google.drive-create');

  await ctx.act('google.drive-create', { name: 'Pears', text: 'Prune them.', as: 'text' });
  await ctx.advance(60 * 60_000);

  const sent = ctx.google.requests.length;

  await ctx.approve();

  expect(ctx.listNotices()).toMatchObject([
    { kind: 'refused', refusal: { kind: 'sign-in-again' } },
  ]);

  expect(ctx.google.requests.slice(sent)).toStrictEqual([]);
});

test('it keeps one that failed before its end as one break, and never as working again', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin, { lastsMs: DAY_MS + 4 * 60 * 60_000 });

  ctx.google.answers.set(GOOGLE.tokenURL, () => new Response('', { status: 503 }));

  await ctx.advance(DAY_MS);
  await ctx.advance(60 * 60_000);
  await ctx.advance(60 * 60_000);
  await ctx.advance(60 * 60_000);

  const failing = await ctx.readAccount();

  await ctx.advance(60 * 60_000);

  ctx.google.answers.delete(GOOGLE.tokenURL);

  await ctx.advance(60 * 60_000);
  await ctx.advance(DAY_MS);

  const ended = await ctx.readAccount();
  const topics = await ctx.readTopics();

  expect(failing).toMatchObject([{ state: 'failing' }]);
  expect(ended).toMatchObject([{ state: 'ended', brokenSinceMs: failing[0]?.brokenSinceMs }]);
  expect(topics).not.toContain('A Google account works again');
});

test('it keeps the news of an end for the time you turn the account on', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin, { lastsMs: 60 * 60_000 });

  await ctx.act('google.turn-off', { accountID });
  await ctx.advance(60 * 60_000);

  const whileOff = await ctx.readTopics();

  await ctx.act('google.turn-on', { accountID });
  await ctx.settle();

  const topics = await ctx.readTopics();

  expect(whileOff).not.toContain('A Google account stopped working');

  expect(topics.slice(whileOff.length)).toStrictEqual([
    'Wren turned a Google account on again',
    'A Google account stopped working',
  ]);
});
