import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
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

    // Holds the answer to the daily check of Drive, so the round of the check stays open.
    holdCheck: () => {
      const out = Promise.withResolvers<undefined>();
      const answer = Promise.withResolvers<undefined>();

      host.google.hooks.onRequest = (request) => {
        if (request.address !== 'https://www.googleapis.com/drive/v3/files') {
          return Promise.resolve();
        }

        out.resolve(undefined);

        return answer.promise;
      };

      return {
        isOut: out.promise,
        release: () => {
          answer.resolve(undefined);
        },
      };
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

test.each([
  [
    'google.mail-send',
    { to: ['sam@example.org'], subject: 'The ladder', text: 'Is it free?' },
    ['sam@example.org', 'The ladder', 'Is it free?', 'robin@library.example'],
  ],
  [
    'google.drive-create',
    { name: 'Pears', text: 'Prune them.', as: 'text' },
    ['Pears', 'Prune them.', 'robin@library.example'],
  ],
])(
  'it still shows the whole of %s on a card that waits past the end, and refuses it at your yes',
  async (operation, input, words) => {
    const ctx = await setupTest();

    await ctx.connect(ctx.robin, { lastsMs: 60 * 60_000 });

    ctx.asks.add(operation);

    await ctx.act(operation, input);
    await ctx.advance(60 * 60_000);

    const [card] = await ctx.readCards();

    await ctx.approve();

    expect(JSON.stringify(card?.description)).toIncludeMultiple(words);

    expect(ctx.listNotices()).toMatchObject([
      { kind: 'refused', refusal: { kind: 'sign-in-again' } },
    ]);
  },
);

test('it shows the whole mail when it asks you, after the end, whether the mail went', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin, { lastsMs: 60 * 60_000 });
  await ctx.advance(60 * 60_000 - 1000);

  ctx.google.answers.set(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    () => new Response('', { status: 500 }),
  );

  await ctx.actOverTime('google.mail-send', {
    to: ['sam@example.org'],
    subject: 'The ladder',
    text: 'Is it free?',
  });

  await ctx.advance(60 * 60_000);

  const cards = await ctx.readCards();

  expect(cards).toHaveLength(1);

  expect(JSON.stringify(cards[0]?.description)).toIncludeMultiple([
    'sam@example.org',
    'The ladder',
    'Is it free?',
  ]);
});

test('it tells once of an end that you turn the account on after, while a check of another is out', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin, { lastsMs: DAY_MS + 5000 });

  await ctx.act('google.turn-off', { accountID });
  await ctx.connect({ subject: '1002', address: 'kit@example.org' });

  const check = ctx.holdCheck();

  ctx.clock.advance(DAY_MS);

  await check.isOut;

  ctx.clock.advance(5000);

  await ctx.act('google.turn-on', { accountID });

  check.release();

  await ctx.advance(60_000);

  const topics = await ctx.readTopics();

  expect(topics.filter((topic) => topic === 'A Google account stopped working')).toHaveLength(1);
});

test('it tells of no return when you sign in again before the end was told', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin, { lastsMs: DAY_MS + 5000 });

  const check = ctx.holdCheck();

  ctx.clock.advance(DAY_MS);

  await check.isOut;

  ctx.clock.advance(5000);

  const connecting = ctx.connect(ctx.robin, { accountID });

  // The check goes on only once the new sign-in is kept.
  await waitFor(async () => {
    const kept = await ctx.readAccount();

    expect(kept).toMatchObject([{ state: 'working' }]);
  });

  check.release();

  await connecting;

  await ctx.advance(60_000);

  const account = await ctx.readAccount();
  const topics = await ctx.readTopics();

  expect(account).toStrictEqual([{ state: 'working', brokenSinceMs: null }]);
  expect(topics).not.toContain('A Google account works again');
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
