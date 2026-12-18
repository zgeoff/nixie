import { expect, test } from 'bun:test';
import type { QuestionID } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { toTagged } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { withKeys } from '../keys/with-keys.ts';
import { secrets } from '../service/secrets.ts';
import { lockValue } from '../use/lock-value.ts';
import type { Network } from '../use/types.ts';
import { buildPurse } from './build-purse.ts';
import { createLockKey } from './create-lock-key.ts';
import { createMailFeature } from './create-mail-feature.ts';
import { createStandInBrowser } from './create-stand-in-browser.ts';

async function setupTest() {
  const sent: { readonly url: string; readonly auth: string; readonly body: string }[] = [];
  const browser = createStandInBrowser();

  browser.goTo('t1', { origin: 'https://shop.test', text: 'Paid with {E4}' });

  const abandoned: string[] = [];
  const swept: string[] = [];

  // Each request waits for its gate after the secret is in it, as a lookup makes a real one wait.
  const gates = new Map<string, PromiseWithResolvers<undefined>>();
  const answers = new Map<string, () => Response>();

  const network: Network = {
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
  };

  const create = () => {
    const service = secrets({ send: network.fetch });
    const web = withKeys(network, service.keys);

    return {
      service,
      web,
      mail: createMailFeature({ fetch: web.fetch, abandoned, swept }),
      purse: buildPurse(browser.takeKeys(service.keys)),
    };
  };

  const first = create();

  const testHost = await startTestHost({
    features: [first.mail.feature, first.purse.feature],
    services: [first.service],
    workers: 'running',
  });

  answers.set('https://accounts.test/token', () =>
    Response.json({ access_token: 'access-token-turnip-1', expires_in: 3600 }),
  );

  answers.set('https://accounts.test/revoke', () => new Response(''));
  answers.set('https://mail.test/inbox', () => new Response('One letter about leeks'));

  const addCard = (value: string) =>
    testHost.host.writePorts((wired) =>
      first.purse.cards.put({ wired }, { value, label: 'the card' }),
    );

  type Running = Pick<typeof testHost, 'host' | 'capability'> & Pick<typeof first, 'mail'>;

  // What became of a disconnect once nixie has told the provider, or refused when nothing was there.
  const disconnect = async (on: Running, account: string) => {
    const ended = await on.capability().act('mail.disconnect', { account });

    await waitForQuiet();

    const list = await on.host.readPorts((wired) => on.mail.accounts.list({ wired }));

    return {
      kind: ended.kind,
      provider: list.removed.find((entry) => entry.ref === account)?.outcome ?? null,
    };
  };

  return {
    ...testHost,
    ...first,
    sent,
    gates,
    answers,
    browser,
    abandoned,
    swept,
    addCard,
    disconnect: (account: string) => disconnect({ ...testHost, ...first }, account),
    disconnectOn: disconnect,
    connect: () =>
      testHost.host.writePorts((wired) =>
        first.mail.accounts.put({ wired }, { value: 'refresh-token-parsnip-1', label: 'mail' }),
      ),
    addLockedCard: async (value: string, key: CryptoKey) => {
      const locked = await lockValue(value, key);

      return addCard(locked);
    },
    readIsKept: async (ref: string) => {
      const list = await testHost.host.readPorts((wired) => first.mail.accounts.list({ wired }));

      return list.kept.some((entry) => entry.ref === ref);
    },

    // a fresh start with nothing kept in memory, as after a restart
    restartFresh: async () => {
      const next = create();

      const host = await testHost.restart([next.mail.feature, next.purse.feature], [next.service]);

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

test('it sends nothing for a request that was about to leave when the account is disconnected', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  const gate = Promise.withResolvers<undefined>();

  ctx.gates.set('https://mail.test/inbox', gate);

  const reading = ctx.capability().act('mail.read', { account });

  await waitForQuiet();

  const ended = await ctx.disconnect(account);

  gate.resolve(undefined);

  const read = await reading;

  expect(ended).toMatchObject({ kind: 'done', provider: 'confirmed' });
  expect(read).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });

  expect(ctx.sent.map((request) => request.url)).toStrictEqual([
    'https://accounts.test/token',
    'https://accounts.test/revoke',
  ]);

  const isKept = await ctx.readIsKept(account);

  expect(isKept).toBe(false);
});

test('it refuses a read that starts after the disconnect, with nothing sent', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  await ctx.disconnect(account);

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

  const result = await ctx.disconnect(account);
  const questions = await ctx.capability().act('kernel.questions', {});

  expect(result).toMatchObject({ kind: 'done', provider: 'unknown' });
  expect(questions).toMatchObject({ kind: 'done', value: [] });

  const isKept = await ctx.readIsKept(account);

  expect(isKept).toBe(false);
});

test('it erases the account and asks nobody when a restart cut the revocation', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.gates.set('https://accounts.test/revoke', Promise.withResolvers<undefined>());
  void ctx.capability().act('mail.disconnect', { account });

  await waitForQuiet();

  const next = await ctx.restartFresh();

  // nixie tells the provider again, and stops waiting for it after a while
  await waitForQuiet();

  next.clock.advance(60_000);

  await waitForQuiet();

  const questions = await next.capability().act('kernel.questions', { state: 'open' });
  const left = await next.host.readPorts((wired) => next.mail.accounts.list({ wired }));

  expect(questions).toMatchObject({ kind: 'done', value: [] });
  expect(left).toStrictEqual({ kept: [], removed: [{ ref: account, outcome: 'unknown' }] });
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
    .act('purse.pay', { card, tab: 't1', total: 4 }, { waitForOutcomeMs: 1000 });

  expect(ctx.browser.typed).toStrictEqual([{ control: 'E4', value: '4000001234567899' }]);
  expect(result).toMatchObject({ kind: 'done', value: { page: 'Paid with [secret removed]' } });
});

test('it ends a payment as refused when the tab shows another site', async () => {
  const ctx = await setupTest();
  const card = await ctx.addCard('4000001234567899');

  ctx.browser.goTo('t1', { origin: 'https://evil.test', text: 'Paid with {E4}' });

  const result = await ctx
    .capability()
    .act('purse.pay', { card, tab: 't1', total: 4 }, { waitForOutcomeMs: 1000 });

  expect(result).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
  expect(ctx.browser.typed).toStrictEqual([]);
});

test('it asks again for an approved payment whose tap a restart lost, then pays once', async () => {
  const ctx = await setupTest();
  const key = await createLockKey();
  const card = await ctx.addLockedCard('4000001234567899', key);
  const held = await ctx.capability().act('purse.pay', { card, tab: 't1', total: 4 });

  const actionID = 'actionID' in held ? (held.actionID ?? '') : '';

  // the tap reached nixie, and nixie stopped before an attempt used it
  await ctx.service.answerWithTap({ actionID, ref: card, key }, () => Promise.resolve(true));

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

  await next.service.answerWithTap({ actionID, ref: card, key }, async () => {
    const answered = await approve();

    tapped.push(answered);

    return true;
  });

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
  const held = await ctx.capability().act('purse.pay', { card, tab: 't1', total: 4 });

  const actionID = 'actionID' in held ? (held.actionID ?? '') : '';

  await waitForQuiet();

  const asked = await ctx.capability().act('kernel.questions', { state: 'open' });

  const [question] = asked.kind === 'done' ? asked.value : [];
  const questionID = question?.id ?? toTagged<QuestionID>('none');

  const isApproved = await ctx.service.answerWithTap({ actionID, ref: card, key }, async () => {
    const answered = await ctx.capability().act('kernel.answer', {
      questionID,
      choice: 'approve',
      seenDescriptionVersion: 'the one before the total changed',
    });

    return answered.kind === 'done' && answered.value.kind === 'answered';
  });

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

test('it makes no key to another feature’s secret, so its live token stays its own', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  await ctx.capability().act('mail.read', { account });

  expect(() => ctx.purse.cards.key(account)).toThrow('there is no such card');
});

test('it leaves another feature’s secret in use when a disconnect names its ID', async () => {
  const ctx = await setupTest();
  const card = await ctx.addCard('4000001234567899');
  const ended = await ctx.disconnect(card);

  const paid = await ctx
    .capability()
    .act('purse.pay', { card, tab: 't1', total: 4 }, { waitForOutcomeMs: 1000 });

  expect(ended).toMatchObject({ kind: 'refused' });
  expect(paid).toMatchObject({ kind: 'done' });
});

test('it gives nothing more of a stream after a disconnect, however the service writes its type', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  const feed = new TransformStream<Uint8Array, Uint8Array>();

  const writer = feed.writable.getWriter();

  ctx.answers.set(
    'https://mail.test/inbox',
    () => new Response(feed.readable, { headers: { 'content-type': 'Text/Event-Stream' } }),
  );

  const reply = await ctx.web.fetch('https://mail.test/inbox', {
    key: ctx.mail.accounts.key(account),
  });

  await ctx.disconnect(account);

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

  const ended = await ctx.disconnect(account);

  await reading;

  expect(ended).toMatchObject({ kind: 'done', provider: 'unknown' });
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

  const ended = await ctx.disconnect(account);

  expect(ctx.sent[0]?.url).toBe('https://accounts.test/token');
  expect(ended).toMatchObject({ kind: 'done', provider: 'unknown' });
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
  const ended = await ctx.disconnectOn(next, account);

  expect(ended).toMatchObject({ kind: 'done', provider: 'unknown' });
});

test('it still does not know after a restart cut the renewal', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.gates.set('https://accounts.test/token', Promise.withResolvers<undefined>());
  void ctx.capability().act('mail.read', { account });

  await waitForQuiet();

  const next = await ctx.restartFresh();
  const ended = await ctx.disconnectOn(next, account);

  expect(ended).toMatchObject({ kind: 'done', provider: 'unknown' });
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

  const ended = await ctx.disconnect(account);

  expect(ended).toMatchObject({ kind: 'done', provider: 'confirmed' });
});

test('it says the account ended after the provider clearly refused to renew it', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://accounts.test/token', () =>
    Response.json({ error: 'invalid_grant' }, { status: 400 }),
  );

  await ctx.capability().act('mail.read', { account });

  const ended = await ctx.disconnect(account);

  expect(ended).toMatchObject({ kind: 'done', provider: 'confirmed' });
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

  const ended = await ctx.disconnect(account);

  expect(ended).toMatchObject({ kind: 'done', provider: 'unknown' });
});
