import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startGoogleHost } from '../../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  const robin = { subject: '1001', address: 'robin@library.example' };
  const kit = { subject: '1002', address: 'kit@example.org' };

  return {
    ...host,
    robin,
    kit,
    mailbox: host.google.gmail.open(robin.address),
    kitMailbox: host.google.gmail.open(kit.address),

    // One round of the poll, 2 minutes on.
    poll: () => host.advance(120_000),

    // Sets a wait of the thread home.
    wait: async (match: object) => {
      const result = await host.actInHome('threads.wait', {
        when: { on: 'google.mail-arrived', match },
      });

      invariant(result.kind === 'done', `the wait ended ${JSON.stringify(result)}`);
    },

    // The requests of the poll for an account since the last call, by the end of each address.
    takePolled: (() => {
      let seen = 0;

      return (address: string) => {
        const fresh = host.google.requests.slice(seen);

        seen = host.google.requests.length;

        return fresh
          .filter((one) => one.account === address)
          .map((one) => one.address.split('/users/me/')[1] ?? '')
          .filter((path) => /^(?:history|profile|messages|threads)/u.test(path));
      };
    })(),
  };
}

test('it reads no old mail as you connect an account, and wakes for what comes after', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver({ subject: 'Before' });

  const accountID = await ctx.connect(ctx.robin);

  await ctx.wait({ accountID });

  ctx.mailbox.deliver({ subject: 'After' });

  await ctx.poll();

  const wakes = await ctx.readWakes();

  expect(wakes).toStrictEqual(['After']);
});

test('it wakes a wait only for the sender, the domain and the subject it asks for', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.wait({ accountID, from: ['@seeds.example', 'sam@example.org'], subject: 'ladder' });

  ctx.mailbox.deliver({ from: 'Ann <ANN@Seeds.example>', subject: 'A Ladder for you' });
  ctx.mailbox.deliver({ from: 'sam@example.org', subject: 'The ladder' });
  ctx.mailbox.deliver({ from: 'sam@example.org', subject: 'The spade' });
  ctx.mailbox.deliver({ from: 'ann@old.seeds.example', subject: 'Another ladder' });

  await ctx.poll();

  const wakes = await ctx.readWakes();

  expect(wakes).toStrictEqual(['A Ladder for you', 'The ladder']);
});

test('it wakes a wait that asks for 21 senders and a subject of 201 characters', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  const subject = `${'a'.repeat(194)} ladder`;

  await ctx.wait({
    accountID,
    from: [
      ...Array.from({ length: 20 }, (_, index) => `reader-${String(index)}@example.org`),
      'sam@example.org',
    ],
    subject,
  });

  ctx.mailbox.deliver({ from: 'sam@example.org', subject });

  await ctx.poll();

  const wakes = await ctx.readWakes();

  expect(wakes).toStrictEqual([subject]);
});

test('it wakes at once for a mail that comes 18 minutes after two mails of one look', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.act('chores.create', {
    brief: 'Read them.',
    ongoing: true,
    when: { on: 'google.mail-arrived', match: { accountID, from: ['sam@example.org'] } },
    windowMs: 15 * 60_000,
  });

  ctx.mailbox.deliver({ from: 'sam@example.org', subject: 'First' });
  ctx.mailbox.deliver({ from: 'sam@example.org', subject: 'Second' });

  await ctx.poll();
  await ctx.advance(16 * 60_000);

  const before = await ctx.getHost().readKindPayloads('chores.run-began');

  ctx.mailbox.deliver({ from: 'sam@example.org', subject: 'Third' });

  await ctx.poll();

  const after = await ctx.getHost().readKindPayloads('chores.run-began');

  expect({ before: before.length, after: after.length }).toStrictEqual({ before: 1, after: 2 });
});

test('it keeps nothing of a mail that nobody waits for', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.wait({ accountID, subject: 'ladder' });

  ctx.mailbox.deliver({ subject: 'The spade' });

  await ctx.poll();

  const kept = await ctx.countEvents('google.seen');

  ctx.mailbox.deliver({ subject: 'The ladder' });

  await ctx.poll();

  const after = await ctx.countEvents('google.seen');

  // The mail and its thread.
  expect([kept, after]).toStrictEqual([0, 2]);
});

test('it moves its place only when the mailbox changed', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin);
  await ctx.poll();
  await ctx.poll();

  const quiet = await ctx.countEvents('google.polled');

  ctx.mailbox.deliver();

  await ctx.poll();

  const moved = await ctx.countEvents('google.polled');

  expect([quiet, moved]).toStrictEqual([1, 2]);
});

test.each([['SENT'], ['DRAFT'], ['SPAM'], ['TRASH']])(
  'it wakes nobody for a mail that Gmail labels %s',
  async (label) => {
    const ctx = await setupTest();
    const accountID = await ctx.connect(ctx.robin);

    await ctx.wait({ accountID });

    ctx.mailbox.deliver({ labels: [label] });

    await ctx.poll();

    const wakes = await ctx.readWakes();

    expect(wakes).toStrictEqual([]);
  },
);

test('it reads every page of the history', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.wait({ accountID });

  ctx.google.gmail.settings.mostOnPage = 1;

  ctx.mailbox.deliver({ subject: 'One' });
  ctx.mailbox.deliver({ subject: 'Two' });
  ctx.mailbox.deliver({ subject: 'Three' });

  await ctx.poll();

  const wakes = await ctx.readWakes();

  expect(wakes).toStrictEqual(['One', 'Two', 'Three']);
});

test('it reads the recent mail, over every page, once Gmail dropped the history', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.wait({ accountID });

  ctx.mailbox.deliver({ subject: 'Heard' });

  await ctx.poll();

  ctx.google.gmail.settings.mostOnPage = 1;

  ctx.mailbox.deliver({ subject: 'One' });
  ctx.mailbox.deliver({ subject: 'Two' });
  ctx.mailbox.dropHistory();

  await ctx.poll();

  // The next poll goes on from the new place.
  ctx.mailbox.deliver({ subject: 'Three' });

  await ctx.poll();

  const wakes = await ctx.readWakes();

  expect(wakes.toSorted()).toStrictEqual(['Heard', 'One', 'Three', 'Two']);
});

test('it misses no mail that comes while it reads the recent mail', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.wait({ accountID });

  ctx.mailbox.dropHistory();

  const late = { isSent: false };

  ctx.google.hooks.onRequest = (request) => {
    if (!late.isSent && request.address.endsWith('/users/me/messages')) {
      late.isSent = true;

      ctx.mailbox.deliver({ subject: 'In between' });
    }

    return Promise.resolve();
  };

  await ctx.poll();
  await ctx.poll();

  const wakes = await ctx.readWakes();

  expect(wakes).toStrictEqual(['In between']);
});

test('it leaves out a mail that is gone before it is read', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.wait({ accountID });

  const gone = ctx.mailbox.deliver({ subject: 'Gone' });

  ctx.mailbox.deliver({ subject: 'Here' });
  ctx.mailbox.messages.delete(gone);

  await ctx.poll();

  const wakes = await ctx.readWakes();

  expect(wakes).toStrictEqual(['Here']);
});

test('it reads the same mail again a minute after a failed poll, then after 2', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.wait({ accountID });

  const id = ctx.mailbox.deliver({ subject: 'The ladder' });
  const address = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}`;

  ctx.google.answers.set(address, () => new Response('', { status: 503 }));

  await ctx.poll();

  ctx.takePolled(ctx.robin.address);

  await ctx.advance(59_999);

  const early = ctx.takePolled(ctx.robin.address);

  await ctx.advance(1);

  const second = ctx.takePolled(ctx.robin.address);

  ctx.google.answers.delete(address);

  await ctx.advance(119_999);

  const waiting = ctx.takePolled(ctx.robin.address);

  await ctx.advance(1);

  expect({ early, second, waiting, wakes: await ctx.readWakes() }).toStrictEqual({
    early: [],
    second: ['history', `messages/${id}`],
    waiting: [],
    wakes: ['The ladder'],
  });
});

test('it waits as long as Google asks, for that account alone', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin);

  const kitID = await ctx.connect(ctx.kit);

  await ctx.wait({ accountID: kitID });

  const failing = { isOver: false };
  const history = 'https://gmail.googleapis.com/gmail/v1/users/me/history';

  // Google limits the account whose turn comes first.
  ctx.google.answers.set(history, () => {
    ctx.google.answers.delete(history);

    failing.isOver = true;

    return new Response('', { status: 429, headers: { 'retry-after': '3600' } });
  });

  await ctx.poll();

  ctx.takePolled(ctx.robin.address);
  ctx.kitMailbox.deliver({ subject: 'For Kit' });

  await ctx.poll();

  const waiting = ctx.takePolled(ctx.robin.address);

  await ctx.advance(3_600_000);

  const after = ctx.takePolled(ctx.robin.address);

  expect({ failing, waiting, wakes: await ctx.readWakes() }).toStrictEqual({
    failing: { isOver: true },
    waiting: [],
    wakes: ['For Kit'],
  });

  expect(after).toContain('history');
});

test('it tells the health of nixie which account keeps failing, until a poll succeeds', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin);

  const check = () => ctx.getFeature().check.check(new AbortController().signal);
  const history = 'https://gmail.googleapis.com/gmail/v1/users/me/history';

  ctx.google.answers.set(history, () => new Response('', { status: 503 }));

  await ctx.poll();
  await ctx.advance(60_000);

  const second = await check();

  await ctx.advance(120_000);

  const third = await check();

  ctx.google.answers.delete(history);

  await ctx.advance(240_000);

  const mended = await check();
  const listed = await ctx.listAccounts();

  expect([second, third, mended]).toStrictEqual([
    { isReady: true },
    {
      isReady: false,
      reason: `Google keeps failing the look for new mail of ${String(listed.accounts[0]?.shortID)}.`,
    },
    { isReady: true },
  ]);
});

test('it asks nothing for an account that is off, and hears its mail once it is on', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.wait({ accountID });
  await ctx.act('google.turn-off', { accountID });

  ctx.takePolled(ctx.robin.address);
  ctx.mailbox.deliver({ subject: 'While off' });

  await ctx.poll();

  const whileOff = ctx.takePolled(ctx.robin.address);

  await ctx.act('google.turn-on', { accountID });
  await ctx.settle();

  expect({ whileOff, wakes: await ctx.readWakes() }).toStrictEqual({
    whileOff: [],
    wakes: ['While off'],
  });
});

test('it polls no account that you gave no Gmail', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin, { leftOut: ['gmail'] });
  await ctx.poll();

  expect(ctx.takePolled(ctx.robin.address)).toStrictEqual([]);
});

test('it wakes nobody for the mail of an account that you connect later', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.wait({ accountID });
  await ctx.connect(ctx.kit);

  ctx.kitMailbox.deliver({ subject: 'For Kit' });
  ctx.mailbox.deliver({ subject: 'For Robin' });

  await ctx.poll();

  const wakes = await ctx.readWakes();

  expect(wakes).toStrictEqual(['For Robin']);
});

test('it wakes a wait on a forgotten thread after a search gives that thread another ID', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  const threadID = 't-plans';

  ctx.mailbox.deliver({ subject: 'The first mail', threadID });

  await ctx.poll();

  const readThreadID = async () => {
    const found = await ctx.actInHome('google.mail-search', { query: 'first' });

    invariant(found.kind === 'done', 'the search found the thread');

    const first = z.object({ threadID: z.string() });

    return z.object({ messages: z.tuple([first]) }).parse(found.value).messages[0].threadID;
  };

  const original = await readThreadID();

  await ctx.wait({ accountID, threadID: original });

  const forgotten = await ctx.act('kernel.forget', {
    subject: { type: 'google.thread', id: original },
  });

  invariant(forgotten.kind === 'done', 'the thread was forgotten');

  const current = await readThreadID();

  ctx.mailbox.deliver({ subject: 'Another thread' });
  ctx.mailbox.deliver({ subject: 'Re: The first mail', threadID });

  await ctx.poll();

  const wakes = await ctx.readWakes();

  expect(current).not.toBe(original);
  expect(wakes).toStrictEqual(['Re: The first mail']);
});

test('it wakes whoever sent a mail for an answer to it, and for nothing older', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin);

  const threadID = 't-plans';

  ctx.mailbox.deliver({ subject: 'The first mail', threadID });

  await ctx.advance(1000);
  await ctx.actInHome('google.mail-search', { query: 'mail' });

  const found = await ctx.actInHome('google.mail-search', { query: 'first' });

  invariant(found.kind === 'done', 'the search found it');

  const shown = /"messageID":"(?<id>[^"]+)"/u.exec(JSON.stringify(found.value));
  const messageID = shown?.groups?.['id'];

  const replied = await ctx.actInHome('google.mail-reply', { messageID, text: 'Ten works.' });

  await ctx.advance(1000);

  ctx.mailbox.deliver({ subject: 'Re: The first mail', threadID });
  ctx.mailbox.deliver({ subject: 'Another thread' });

  await ctx.poll();

  expect({ replied: replied.kind, wakes: await ctx.readWakes() }).toStrictEqual({
    replied: 'done',
    wakes: ['Re: The first mail'],
  });
});

test('it wakes whoever sent a mail for an answer that came before nixie knew that the mail went', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin);

  ctx.google.hooks.isSilent = (request, when) =>
    when === 'after' && request.address.endsWith('/messages/send');

  await ctx.actOverTime(
    'google.mail-send',
    { to: ['sam@example.org'], subject: 'The ladder', text: 'Is it free?' },
    [{ type: 'threads.thread', id: 'home' }],
  );

  const [sent] = ctx.mailbox.listSent();

  ctx.mailbox.deliver({ subject: 'Re: The ladder', threadID: sent?.threadID ?? '' });

  await ctx.poll();

  const before = await ctx.readWakes();

  // nixie finds the mail after 5 minutes.
  await ctx.advance(300_000);
  await ctx.poll();
  await ctx.poll();

  expect({ before, after: await ctx.readWakes() }).toStrictEqual({
    before: [],
    after: ['Re: The ladder'],
  });
});

test('it hears each mail once when nixie stops before the poll is written', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.wait({ accountID });

  ctx.mailbox.deliver({ subject: 'The ladder' });

  await ctx.poll();
  await ctx.crash();
  await ctx.poll();

  ctx.mailbox.deliver({ subject: 'The spade' });

  await ctx.poll();

  const wakes = await ctx.readWakes();

  expect(wakes).toStrictEqual(['The ladder', 'The spade']);
});

test('it only reads', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.wait({ accountID });

  ctx.mailbox.deliver();

  await ctx.poll();

  const methods = ctx.google.requests
    .filter((request) => request.address.startsWith('https://gmail.googleapis.com/'))
    .map((request) => request.method);

  expect([...new Set(methods)]).toStrictEqual(['GET']);
});
