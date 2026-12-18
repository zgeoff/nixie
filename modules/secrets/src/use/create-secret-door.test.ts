import { expect, test } from 'bun:test';
import type { AnyFeature, QuestionID } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { toTagged } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { createLockKey } from '../test-utils/create-lock-key.ts';
import { createMailFeature } from '../test-utils/create-mail-feature.ts';
import type { MailOptions } from '../test-utils/create-mail-feature.ts';
import { createStandInBrowser } from '../test-utils/create-stand-in-browser.ts';
import { createTillFeature } from '../test-utils/create-till-feature.ts';
import { createSecretDoor } from './create-secret-door.ts';
import { lockValue } from './lock-value.ts';
import type { SecretUse } from './types.ts';

async function setupTest() {
  const scrub = createSecretScrub({ minChars: 8 });
  const sent: { readonly url: string; readonly auth: string; readonly body: string }[] = [];
  const browser = createStandInBrowser();

  browser.goTo('t1', { origin: 'https://shop.test', text: 'Paid with {E4}' });

  const abandoned: string[] = [];
  const swept: string[] = [];

  // Each request waits for its gate after the secret is in it, as a lookup makes a real one wait.
  const gates = new Map<string, PromiseWithResolvers<undefined>>();
  const answers = new Map<string, () => Response>();

  let access: ReturnType<MailOptions['access']> | null = null;

  const createFeatures = (clock: Parameters<typeof createSecretDoor>[0]['clock']) => {
    const door = createSecretDoor({
      clock,
      scrub,
      network: {
        fetch: async (url, init) => {
          const request = new Request(url, init);

          const gate = gates.get(url);

          if (gate !== undefined) {
            const cut = Promise.withResolvers<undefined>();

            request.signal.addEventListener('abort', () => {
              cut.resolve(undefined);
            });

            // a gated request ends with its signal, as a real one does
            await Promise.race([gate.promise, cut.promise]);
          }

          request.signal.throwIfAborted();

          sent.push({
            url,
            auth: request.headers.get('authorization') ?? '',
            body: await request.text(),
          });

          const answer = answers.get(url);

          return answer === undefined ? new Response('no such page', { status: 404 }) : answer();
        },
        connect: () => Promise.reject(new Error('the test opens no socket')),
      },
      openBrowser: browser.openBrowser,
    });

    const mail = createMailFeature({
      uses: door.forFeature({ feature: 'mail', type: 'grant' }),
      scrub,
      abandoned,
      swept,
      access: () => {
        if (access === null) {
          throw new Error('the host has not started');
        }

        return access;
      },
    });

    const till = createTillFeature({
      uses: door.forFeature({ feature: 'till', type: 'card' }),
      scrub,
    });

    return { door, mail, till };
  };

  // The clock the host hands out, which the secrets need before the host exists.
  const late: { clock: Parameters<typeof createSecretDoor>[0]['clock'] | null } = { clock: null };

  const lateClock = {
    now: () => late.clock?.now() ?? 0,
    sleep: (durationMs: number, signal: AbortSignal) =>
      late.clock?.sleep(durationMs, signal) ?? Promise.resolve(),
  };

  const first = createFeatures(lateClock);

  const testHost = await startTestHost({
    features: [first.mail.feature, first.till.feature],
    workers: 'running',
  });

  late.clock = testHost.clock;

  access = {
    read: (work) => testHost.read(first.mail.feature, work),
    write: (work) => testHost.write(first.mail.feature, work),
  };

  answers.set('https://accounts.test/token', () =>
    Response.json({ access_token: 'access-token-turnip-1', expires_in: 3600 }),
  );

  answers.set('https://accounts.test/revoke', () => new Response(''));
  answers.set('https://mail.test/inbox', () => new Response('One letter about leeks'));

  return {
    ...testHost,
    ...first,
    sent,
    gates,
    answers,
    browser,
    abandoned,
    swept,
    connect: async () => {
      const head = await testHost.write(first.mail.feature, (tx) =>
        first.mail.grants.create(tx, 'refresh-token-parsnip-1', { label: 'garden mail' }),
      );

      return head.ref;
    },
    addCard: async (value: string) => {
      const head = await testHost.write(first.till.feature, (tx) =>
        first.till.cards.create(tx, value, { label: 'the card' }),
      );

      return head.ref;
    },
    addLockedCard: async (value: string, key: CryptoKey) => {
      const locked = await lockValue(value, key);

      const head = await testHost.write(first.till.feature, (tx) =>
        first.till.cards.create(tx, locked, { label: 'the locked card' }),
      );

      return head.ref;
    },
    readGrant: (ref: Awaited<ReturnType<typeof first.mail.grants.create>>['ref']) =>
      testHost.read(first.mail.feature, async (tx) => {
        const list = await first.mail.grants.list(tx);

        return list.some((head) => head.ref === ref);
      }),

    // a fresh start with nothing kept in memory, as after a restart
    restartFresh: async () => {
      const next = createFeatures(testHost.clock);
      const features: readonly AnyFeature[] = [next.mail.feature, next.till.feature];

      const host = await testHost.restart(features);

      return { ...host, ...next };
    },
  };
}

test('it reads with a token the feature never holds, and no record, result or store file has one', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set(
    'https://mail.test/inbox',
    () => new Response(`You sent ${ctx.sent.at(-1)?.auth ?? ''}`),
  );

  const result = await ctx.capability().act('mail.read', { account });

  const actionID = result.kind === 'done' ? result.actionID : '';

  const payloads = await ctx.readActionPayloads(actionID);
  const activity = await ctx.capability().act('kernel.activity', {});

  const kept = JSON.stringify([result, payloads, activity]);

  const file = new TextDecoder('latin1').decode(ctx.store.readBytes());

  expect(ctx.sent.map((request) => request.auth)).toStrictEqual([
    '',
    'Bearer access-token-turnip-1',
  ]);

  expect(
    ['refresh-token-parsnip-1', 'access-token-turnip-1', 'client-secret-marrow'].filter(
      (value) => kept.includes(value) || file.includes(value),
    ),
  ).toStrictEqual([]);

  expect(result).toMatchObject({
    kind: 'done',
    value: { text: expect.stringContaining('You sent') },
  });
});

test('it renews a token once for two requests that wait for it together', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  const gate = Promise.withResolvers<undefined>();

  ctx.gates.set('https://accounts.test/token', gate);

  const reads = Promise.all([
    ctx.capability().act('mail.read', { account }),
    ctx.capability().act('mail.read', { account }),
  ]);

  await waitForQuiet();

  gate.resolve(undefined);

  const results = await reads;

  expect(results.map((result) => result.kind)).toStrictEqual(['done', 'done']);

  expect(ctx.sent.map((request) => request.url)).toStrictEqual([
    'https://accounts.test/token',
    'https://mail.test/inbox',
    'https://mail.test/inbox',
  ]);
});

test('it stores a new refresh token before it uses the token that came with it', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://accounts.test/token', () =>
    Response.json({
      access_token: 'access-token-turnip-1',
      refresh_token: 'refresh-token-parsnip-2',
      expires_in: 60,
    }),
  );

  await ctx.capability().act('mail.read', { account });
  await ctx.capability().act('mail.read', { account });

  const bodies = ctx.sent
    .filter((request) => request.url.endsWith('/token'))
    .map((request) => new URLSearchParams(request.body).get('refresh_token'));

  expect(bodies).toStrictEqual(['refresh-token-parsnip-1', 'refresh-token-parsnip-2']);
});

test('it ends a read for good when the provider no longer accepts the account', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://accounts.test/token', () =>
    Response.json({ error: 'invalid_grant' }, { status: 400 }),
  );

  const result = await ctx.capability().act('mail.read', { account });

  expect(result).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: 'the account must be signed in again' },
  });
});

test('it renews the live token once the site has refused one that is no longer new', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://mail.test/inbox', () => new Response('', { status: 401 }));

  await ctx.capability().act('mail.read', { account });

  ctx.clock.advance(6 * 60_000);

  await ctx.capability().act('mail.read', { account });
  await ctx.capability().act('mail.read', { account });

  const urls = ctx.sent.map((request) => request.url);

  expect(urls.filter((url) => url === 'https://accounts.test/token')).toHaveLength(2);
});

test('it reads a busy provider as no word on the account, whatever code it answers', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://accounts.test/token', () =>
    Response.json({ error: 'invalid_grant' }, { status: 429 }),
  );

  const use: SecretUse = {
    ref: account,
    source: { read: () => Promise.resolve({ kind: 'missing' }) },
    binding: {
      origins: ['https://mail.test'],
      methods: ['GET'],
      placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
    },
    grant: {
      tokenURL: 'https://accounts.test/token',
      origins: ['https://accounts.test'],
      clientID: 'nixie-garden',
      slot: {
        read: () =>
          Promise.resolve({ kind: 'present', value: 'refresh-1', version: 1, isUnsure: false }),
        write: () => Promise.resolve('saved'),
        mark: () => Promise.resolve(true),
      },
    },
  };

  const fetched = ctx.door
    .forFeature({ feature: 'mail', type: 'grant' })
    .fetch(use, 'https://mail.test/inbox');

  await Promise.allSettled([fetched]);

  expect(fetched).rejects.toThrow('the account service did not renew the sign-in');
});

test('it sends nothing for a request that was about to leave when the account is disconnected', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  const gate = Promise.withResolvers<undefined>();

  ctx.gates.set('https://mail.test/inbox', gate);

  const reading = ctx.capability().act('mail.read', { account });

  await waitForQuiet();

  const ended = await ctx.capability().act('mail.disconnect', { account });

  gate.resolve(undefined);

  const read = await reading;

  expect(ended).toMatchObject({ kind: 'done', value: { provider: 'ended' } });
  expect(read).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });

  expect(ctx.sent.map((request) => request.url)).toStrictEqual([
    'https://accounts.test/token',
    'https://accounts.test/revoke',
  ]);

  const isKept = await ctx.readGrant(account);

  expect(isKept).toBe(false);
});

test('it refuses a read that starts after the disconnect, with nothing sent', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  await ctx.capability().act('mail.disconnect', { account });

  const result = await ctx.capability().act('mail.read', { account });

  expect(result).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
  expect(ctx.sent.map((request) => request.url)).toStrictEqual(['https://accounts.test/revoke']);
});

test('it erases the account at once when the provider gives no answer, and asks nobody', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://accounts.test/revoke', () => {
    throw new Error('connection reset');
  });

  const result = await ctx.capability().act('mail.disconnect', { account });
  const questions = await ctx.capability().act('kernel.questions', {});

  expect(result).toMatchObject({ kind: 'done', value: { provider: 'unknown' } });
  expect(questions).toMatchObject({ kind: 'done', value: [] });

  const isKept = await ctx.readGrant(account);

  expect(isKept).toBe(false);
});

test('it erases the account and asks nobody when a restart cut the revocation', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.gates.set('https://accounts.test/revoke', Promise.withResolvers<undefined>());
  void ctx.capability().act('mail.disconnect', { account });

  await waitForQuiet();

  const next = await ctx.restartFresh();

  next.clock.advance(60_000);

  await waitForQuiet();

  const questions = await next.capability().act('kernel.questions', { state: 'open' });
  const left = await next.read(next.mail.feature, (tx) => next.mail.grants.list(tx));

  expect(questions).toMatchObject({ kind: 'done', value: [] });
  expect(left).toStrictEqual([]);
  expect(ctx.sent).toStrictEqual([]);
});

test('it disconnects an abandoned account from a worker, as the feature itself', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.abandoned.push(account);
  ctx.clock.advance(60_000);

  await waitForQuiet();

  const activity = await ctx.capability().act('kernel.activity', {});

  expect(ctx.sent.map((request) => request.url)).toStrictEqual(['https://accounts.test/revoke']);
  expect(ctx.swept).toStrictEqual(['done']);

  expect(activity).toMatchObject({
    value: {
      records: expect.arrayContaining([
        expect.objectContaining({ operation: 'mail.disconnect', actorID: 'system/mail' }),
      ]),
    },
  });
});

test('it types a card into its own site, and returns the page without it', async () => {
  const ctx = await setupTest();
  const card = await ctx.addCard('4000001234567899');

  const result = await ctx
    .capability()
    .act('till.pay', { card, tab: 't1' }, { waitForOutcomeMs: 1000 });

  expect(ctx.browser.typed).toStrictEqual([{ control: 'E4', value: '4000001234567899' }]);
  expect(result).toMatchObject({ kind: 'done', value: { page: 'Paid with [secret removed]' } });
});

test('it ends a payment as refused when the tab shows another site', async () => {
  const ctx = await setupTest();
  const card = await ctx.addCard('4000001234567899');

  ctx.browser.goTo('t1', { origin: 'https://evil.test', text: 'Paid with {E4}' });

  const result = await ctx
    .capability()
    .act('till.pay', { card, tab: 't1' }, { waitForOutcomeMs: 1000 });

  expect(result).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
  expect(ctx.browser.typed).toStrictEqual([]);
});

test('it asks again for an approved payment whose tap a restart lost, then pays once', async () => {
  const ctx = await setupTest();
  const key = await createLockKey();
  const card = await ctx.addLockedCard('4000001234567899', key);
  const held = await ctx.capability().act('till.pay', { card, tab: 't1' });

  const actionID = 'actionID' in held ? (held.actionID ?? '') : '';

  // the tap reached nixie, and nixie stopped before an attempt used it
  await ctx.door.answerWithTap(
    { actionID, owner: { feature: 'till', type: 'card' }, ref: card, key },
    () => Promise.resolve(true),
  );

  const next = await ctx.restartFresh();

  const approve = async () => {
    const asked = await next.capability().act('kernel.questions', { state: 'open' });

    const [question] = asked.kind === 'done' ? asked.value : [];

    await next.capability().act('kernel.answer', {
      questionID: question?.id ?? toTagged<QuestionID>('none'),
      choice: 'approve',
      seenDescriptionVersion:
        question?.description.kind === 'drawn' ? question.description.version : 'none',
    });

    await waitForQuiet();

    return question;
  };

  const first = await approve();

  const tapped: (typeof first)[] = [];

  await next.door.answerWithTap(
    { actionID, owner: { feature: 'till', type: 'card' }, ref: card, key },
    async () => {
      const answered = await approve();

      tapped.push(answered);

      return true;
    },
  );

  await waitFor(() => {
    expect(ctx.browser.typed).not.toStrictEqual([]);
  });

  const [second] = tapped;

  const left = await next.capability().act('kernel.questions', { state: 'open' });

  expect(second?.id).not.toBe(first?.id);

  expect(second?.reason).toMatchObject({
    reason: { text: 'it needs your passkey again before nixie can use a locked secret' },
  });

  expect(left).toMatchObject({ value: [] });
  expect(ctx.browser.typed).toStrictEqual([{ control: 'E4', value: '4000001234567899' }]);
});

test('it types nothing for a plain approval after the tap came with a stale answer', async () => {
  const ctx = await setupTest();
  const key = await createLockKey();
  const card = await ctx.addLockedCard('4000001234567899', key);
  const held = await ctx.capability().act('till.pay', { card, tab: 't1' });

  const actionID = 'actionID' in held ? (held.actionID ?? '') : '';

  await waitForQuiet();

  const asked = await ctx.capability().act('kernel.questions', { state: 'open' });

  const [question] = asked.kind === 'done' ? asked.value : [];
  const questionID = question?.id ?? toTagged<QuestionID>('none');

  const isApproved = await ctx.door.answerWithTap(
    { actionID, owner: { feature: 'till', type: 'card' }, ref: card, key },
    async () => {
      const answered = await ctx.capability().act('kernel.answer', {
        questionID,
        choice: 'approve',
        seenDescriptionVersion: 'the one before the total changed',
      });

      return answered.kind === 'done' && answered.value.kind === 'answered';
    },
  );

  await ctx.capability().act('kernel.answer', {
    questionID,
    choice: 'approve',
    seenDescriptionVersion:
      question?.description.kind === 'drawn' ? question.description.version : 'none',
  });

  await waitForQuiet();

  expect(isApproved).toBe(false);
  expect(ctx.browser.typed).toStrictEqual([]);
});

test('it never gives one feature the live token of another under the same ID', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  await ctx.capability().act('mail.read', { account });

  const use: SecretUse = {
    ref: account,
    source: { read: () => Promise.resolve({ kind: 'missing' }) },
    binding: {
      origins: ['https://other.test'],
      methods: ['GET'],
      placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
    },
    grant: {
      tokenURL: 'https://other.test/token',
      revokeURL: 'https://other.test/revoke',
      origins: ['https://other.test'],
      clientID: 'nixie-other',
      clientSecret: { read: () => Promise.resolve({ kind: 'missing' }) },
      slot: {
        read: () => Promise.resolve({ kind: 'missing' }),
        write: () => Promise.resolve('missing'),
        mark: () => Promise.resolve(false),
      },
    },
  };

  const fetched = ctx.door
    .forFeature({ feature: 'other', type: 'grant' })
    .fetch(use, 'https://other.test/api');

  await Promise.allSettled([fetched]);

  expect(fetched).rejects.toThrow('the bound fetch has no secret to send');

  expect(ctx.sent.map((request) => request.url)).toStrictEqual([
    'https://accounts.test/token',
    'https://mail.test/inbox',
  ]);
});

test('it leaves another feature’s secret in use when a disconnect names its ID', async () => {
  const ctx = await setupTest();
  const card = await ctx.addCard('4000001234567899');
  const ended = await ctx.capability().act('mail.disconnect', { account: card });

  const paid = await ctx
    .capability()
    .act('till.pay', { card, tab: 't1' }, { waitForOutcomeMs: 1000 });

  expect(ended).toMatchObject({ kind: 'refused' });
  expect(paid).toMatchObject({ kind: 'done' });
});

test.each([
  { answer: { kind: 'missing' as const } },
  { answer: { kind: 'stale' as const, current: 2 } },
])(
  'it leaves a secret in use when its store answers a withdrawal with $answer.kind',
  async (row) => {
    const ctx = await setupTest();
    const account = await ctx.connect();

    const uses = ctx.door.forFeature({ feature: 'mail', type: 'grant' });

    await ctx.write(ctx.mail.feature, (tx) =>
      uses.withdraw(tx, account, () => Promise.resolve(row.answer)),
    );

    const result = await ctx.capability().act('mail.read', { account });

    expect(result).toMatchObject({ kind: 'done' });
  },
);

test('it gives nothing more of a stream after a disconnect, however the service writes its type', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  const feed = new TransformStream<Uint8Array, Uint8Array>();

  const writer = feed.writable.getWriter();

  ctx.answers.set(
    'https://mail.test/inbox',
    () => new Response(feed.readable, { headers: { 'content-type': 'Text/Event-Stream' } }),
  );

  const use: SecretUse = {
    ref: account,
    source: { read: () => Promise.resolve({ kind: 'present', value: 'static-leek-9' }) },
    binding: {
      origins: ['https://mail.test'],
      methods: ['GET'],
      placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
    },
  };

  const reply = await ctx.door
    .forFeature({ feature: 'mail', type: 'grant' })
    .fetch(use, 'https://mail.test/inbox');

  await ctx.capability().act('mail.disconnect', { account });

  void writer.write(Buffer.from('data: new mail\n\n'));
  const reading = reply.text();

  await Promise.allSettled([reading]);

  expect(reading).rejects.toThrow('nixie may no longer use this secret');
});

test('it says it does not know when a disconnect cut a renewal', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.gates.set('https://accounts.test/token', Promise.withResolvers<undefined>());

  const reading = ctx.capability().act('mail.read', { account });

  await waitForQuiet();

  const ended = await ctx.capability().act('mail.disconnect', { account });

  await reading;

  expect(ended).toMatchObject({ kind: 'done', value: { provider: 'unknown' } });
});

test.each([
  {
    name: 'a lost answer',
    answer: () => {
      throw new Error('connection reset after the provider replaced it');
    },
  },
  { name: 'an answer it cannot read', answer: () => new Response('<html>') },
  { name: 'a service that failed', answer: () => new Response('', { status: 503 }) },
])('it says it does not know after $name to a renewal', async (row) => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://accounts.test/token', row.answer);
  void ctx.capability().act('mail.read', { account });

  await waitForQuiet();

  const ended = await ctx.capability().act('mail.disconnect', { account });

  expect(ctx.sent[0]?.url).toBe('https://accounts.test/token');
  expect(ended).toMatchObject({ kind: 'done', value: { provider: 'unknown' } });
});

test('it still does not know after a restart that follows a lost answer', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://accounts.test/token', () => {
    throw new Error('connection reset after the provider replaced it');
  });

  void ctx.capability().act('mail.read', { account });

  await waitForQuiet();

  const next = await ctx.restartFresh();
  const ended = await next.capability().act('mail.disconnect', { account });

  expect(ended).toMatchObject({ kind: 'done', value: { provider: 'unknown' } });
});

test('it still does not know after a restart cut the renewal', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.gates.set('https://accounts.test/token', Promise.withResolvers<undefined>());
  void ctx.capability().act('mail.read', { account });

  await waitForQuiet();

  const next = await ctx.restartFresh();
  const ended = await next.capability().act('mail.disconnect', { account });

  expect(ended).toMatchObject({ kind: 'done', value: { provider: 'unknown' } });
});

test.each([
  { name: 'kept the token', reply: { access_token: 'access-token-turnip-1' } },
  {
    name: 'gave a new one that nixie stored',
    reply: { access_token: 'access-token-turnip-1', refresh_token: 'refresh-token-parsnip-2' },
  },
])('it says the account ended when the last renewal $name', async (row) => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://accounts.test/token', () => Response.json(row.reply));

  await ctx.capability().act('mail.read', { account });

  const ended = await ctx.capability().act('mail.disconnect', { account });

  expect(ended).toMatchObject({ kind: 'done', value: { provider: 'ended' } });
});

test('it says the account ended after the provider clearly refused to renew it', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://accounts.test/token', () =>
    Response.json({ error: 'invalid_grant' }, { status: 400 }),
  );

  await ctx.capability().act('mail.read', { account });

  const ended = await ctx.capability().act('mail.disconnect', { account });

  expect(ended).toMatchObject({ kind: 'done', value: { provider: 'ended' } });
});

test('it takes a refusal after a lost answer as no proof', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://accounts.test/token', () => new Response('', { status: 503 }));
  void ctx.capability().act('mail.read', { account });

  await waitForQuiet();

  ctx.answers.set('https://accounts.test/token', () =>
    Response.json({ error: 'invalid_grant' }, { status: 400 }),
  );

  await ctx.capability().act('mail.read', { account });

  const ended = await ctx.capability().act('mail.disconnect', { account });

  expect(ended).toMatchObject({ kind: 'done', value: { provider: 'unknown' } });
});
