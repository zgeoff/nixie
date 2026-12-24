import { expect, test } from 'bun:test';
import { SendRefusedError } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import type { Unsealing } from '../sealed/types.ts';
import { withSecrets } from '../sealed/with-secrets.ts';
import { secrets } from '../service/secrets.ts';
import { buildPlainNetwork } from './build-plain-network.ts';
import { buildPurse } from './build-purse.ts';
import { buildReadResponse } from './build-read-response.ts';
import { createMailFeature } from './create-mail-feature.ts';
import { createStandInBrowser } from './create-stand-in-browser.ts';
import { openWorkWeb } from './open-work-web.ts';

async function setupTest() {
  const sent: { readonly url: string; readonly auth: string; readonly body: string }[] = [];
  const browser = createStandInBrowser();

  browser.goTo('t1', { origin: 'https://shop.test', text: 'Paid with {E4}' });

  const abandoned: string[] = [];
  const swept: string[] = [];

  // Each request waits for its gate after the secret is in it, as a lookup makes a real one wait.
  const gates = new Map<string, PromiseWithResolvers<undefined>>();
  const answers = new Map<string, () => Response>();

  const network = buildPlainNetwork({
    send: async (url, init) => {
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
  });

  // A restart keeps the host's options, so the network opens secrets with the service built last.
  const latest: { unsealing: Unsealing | null } = { unsealing: null };

  const getUnsealing = (): Unsealing => {
    invariant(latest.unsealing !== null, 'a secrets service was built');

    return latest.unsealing;
  };

  const withLatest = withSecrets(network, {
    fetch: (...given) => getUnsealing().fetch(...given),
    connect: (...given) => getUnsealing().connect(...given),
  });

  const mountedSecrets = new Set<string>();

  const create = () => {
    const service = secrets.create({ alsoKnown: mountedSecrets });

    latest.unsealing = service.unsealing;

    return {
      service,
      web: openWorkWeb(withSecrets(network, service.unsealing), ['https://mail.test']),
      mail: createMailFeature({ abandoned, swept }),
      purse: buildPurse(browser.takeSecrets(service.unsealing)),
    };
  };

  const first = create();

  const testHost = await startTestHost({
    features: [first.mail.feature, first.purse.feature],
    services: [first.service],
    scrubText: first.service.scrubText,
    network: withLatest,
    workers: 'running',
  });

  answers.set('https://accounts.test/token', () =>
    Response.json({ access_token: 'access-token-turnip-1', expires_in: 3600 }),
  );

  answers.set('https://accounts.test/revoke', () => new Response(''));
  answers.set('https://mail.test/inbox', () => new Response('One letter about leeks'));

  type Running = Pick<typeof testHost, 'host' | 'capability'> & Pick<typeof first, 'mail'>;

  // What became of a disconnect once nixie has told the provider, or refused when nothing was
  // there.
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
    mountedSecrets,
    sent,
    gates,
    answers,
    browser,
    abandoned,
    swept,
    listSentTokens: () =>
      sent.map((request) => {
        const form = new URLSearchParams(request.body);

        return [request.url, form.get('refresh_token') ?? form.get('token') ?? request.auth];
      }),
    addCard: async (value: string) => {
      const added = await testHost.host.writePorts((wired) =>
        first.purse.cards.put({ wired }, { value, label: 'the card' }),
      );

      return added.ref;
    },
    disconnect: (account: string) => disconnect({ ...testHost, ...first }, account),
    disconnectOn: disconnect,
    connect: async () => {
      const added = await testHost.host.writePorts((wired) =>
        first.mail.accounts.put({ wired }, { value: 'refresh-token-parsnip-1', label: 'mail' }),
      );

      return added.ref;
    },
    readIsKept: async (ref: string) => {
      const list = await testHost.host.readPorts((wired) => first.mail.accounts.list({ wired }));

      return list.kept.some((entry) => entry.ref === ref);
    },

    startAgainAfter: async (end: 'restart' | 'crash') => {
      const next = create();

      const host = await testHost[end]([next.mail.feature, next.purse.feature], [next.service]);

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

test.each([
  {
    name: 'a reply repeats',
    answer: () => new Response('sandbox-token-thyme and root-key-sage'),
    expected: { kind: 'done', value: { text: '[secret removed] and [secret removed]' } },
  },
  {
    name: 'an error names',
    answer: () => {
      throw new SendRefusedError('no route for sandbox-token-thyme and root-key-sage');
    },
    expected: {
      kind: 'sent',
      outcome: { kind: 'failed', reason: 'no route for [secret removed] and [secret removed]' },
    },
  },
])(
  "it keeps the distribution's own secrets out of the result and the events when $name them",
  async (row) => {
    const ctx = await setupTest();
    const account = await ctx.connect();

    ctx.mountedSecrets.add('root-key-sage');

    // the host's scrub has run by now, and the token was read again after it
    ctx.service.scrubText('leeks');
    ctx.mountedSecrets.add('sandbox-token-thyme');
    ctx.answers.set('https://mail.test/inbox', row.answer);

    const result = await ctx.capability().act('mail.read', { account });
    const activity = await ctx.capability().act('kernel.activity', {});

    invariant('actionID' in result, `the read ended ${result.kind}`);

    const payloads = await ctx.readActionPayloads(result.actionID);

    const kept = JSON.stringify([result, payloads, activity]);

    expect(result).toMatchObject(row.expected);
    expect(kept).not.toMatch(/sandbox-token-thyme|root-key-sage/u);
  },
);

// v1: create-credential-store, with the reply split in two. This one names no content type.
test('it removes a value that the service sends split across stream chunks', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set(
    'https://mail.test/inbox',
    () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start: (controller) => {
            controller.enqueue(Buffer.from('before access-token'));
            controller.enqueue(Buffer.from('-turnip-1 after'));
            controller.close();
          },
        }),
      ),
  );

  const reply = await ctx.web.fetch('https://mail.test/inbox', {
    secret: ctx.mail.accounts.seal(account),
  });

  const text = await reply.text();

  expect(text).toBe('before [secret removed] after');
});

test('it runs one refresh per credential at a time', async () => {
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

  expect({
    kinds: results.map((result) => result.kind),
    urls: ctx.sent.map((request) => request.url),
  }).toStrictEqual({
    kinds: ['done', 'done'],
    urls: ['https://accounts.test/token', 'https://mail.test/inbox', 'https://mail.test/inbox'],
  });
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

// v1: create-held-credentials, whose request had no body. v2 sends the same one again.
test('it refreshes once and retries once on a rejected request', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  let tokens = 0;

  ctx.answers.set('https://accounts.test/token', () => {
    tokens += 1;

    return Response.json({ access_token: `access-token-turnip-${tokens}`, expires_in: 3600 });
  });

  ctx.answers.set('https://mail.test/inbox', () =>
    ctx.sent.at(-1)?.auth === 'Bearer access-token-turnip-1'
      ? new Response('denied', { status: 401 })
      : new Response('sent, not access-token-turnip-1 nor access-token-turnip-2'),
  );

  const reply = await ctx.web.fetch('https://mail.test/inbox', {
    method: 'POST',
    body: 'a letter about leeks',
    secret: ctx.mail.accounts.seal(account),
  });

  expect({
    status: reply.status,
    text: await reply.text(),
    posts: ctx.sent.filter((request) => request.url === 'https://mail.test/inbox'),
    tokens,
  }).toStrictEqual({
    status: 200,
    text: 'sent, not [secret removed] nor [secret removed]',
    posts: [
      {
        url: 'https://mail.test/inbox',
        auth: 'Bearer access-token-turnip-1',
        body: 'a letter about leeks',
      },
      {
        url: 'https://mail.test/inbox',
        auth: 'Bearer access-token-turnip-2',
        body: 'a letter about leeks',
      },
    ],
    tokens: 2,
  });
});

test('it hands a second refusal to the caller, and keeps the sign-in', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://mail.test/inbox', () => new Response('denied', { status: 401 }));

  const reply = await ctx.web.fetch('https://mail.test/inbox', {
    secret: ctx.mail.accounts.seal(account),
  });

  const list = await ctx.host.readPorts((wired) => ctx.mail.accounts.list({ wired }));

  expect({
    status: reply.status,
    urls: ctx.sent.map((request) => request.url),
    kept: list.kept,
  }).toStrictEqual({
    status: 401,
    urls: [
      'https://accounts.test/token',
      'https://mail.test/inbox',
      'https://accounts.test/token',
      'https://mail.test/inbox',
    ],
    kept: [expect.objectContaining({ ref: account, isEnded: false, trouble: null })],
  });
});

test('it renews without waiting for a refused reply to close', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://mail.test/inbox', () =>
    ctx.sent.length === 2
      ? new Response(new ReadableStream({ cancel: () => new Promise(() => {}) }), { status: 401 })
      : new Response('One letter'),
  );

  const reply = await ctx.web.fetch('https://mail.test/inbox', {
    secret: ctx.mail.accounts.seal(account),
  });

  const text = await reply.text();

  expect(text).toBe('One letter');
});

test('it renews nothing for a request that stopped when it was refused', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  const stop = new AbortController();

  ctx.answers.set('https://mail.test/inbox', () => {
    stop.abort(new Error('no longer needed'));

    return new Response('denied', { status: 401 });
  });

  const sent = ctx.web.fetch('https://mail.test/inbox', {
    secret: ctx.mail.accounts.seal(account),
    signal: stop.signal,
  });

  await expect(sent).rejects.toThrowWithMessage(Error, 'no longer needed');

  expect(ctx.sent.map((request) => request.url)).toStrictEqual([
    'https://accounts.test/token',
    'https://mail.test/inbox',
  ]);
});

test('it renews once for two requests that are refused together', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  const secret = ctx.mail.accounts.seal(account);
  let tokens = 0;

  ctx.answers.set('https://accounts.test/token', () => {
    tokens += 1;

    return Response.json({ access_token: `access-token-turnip-${tokens}`, expires_in: 3600 });
  });

  ctx.answers.set('https://mail.test/inbox', () =>
    ctx.sent.at(-1)?.auth === 'Bearer access-token-turnip-1'
      ? new Response('denied', { status: 401 })
      : new Response('ok'),
  );

  const replies = await Promise.all([
    ctx.web.fetch('https://mail.test/inbox', { secret }),
    ctx.web.fetch('https://mail.test/inbox', { secret }),
  ]);

  expect({ statuses: replies.map((reply) => reply.status), tokens }).toStrictEqual({
    statuses: [200, 200],
    tokens: 2,
  });
});

test.each([
  {
    name: 'a provider that is busy',
    answer: () => new Response('', { status: 503 }),
    why: 'renewal-failed',
    canClear: true,
    reason: 'busy',
  },
  {
    name: 'a provider that says no',
    answer: () => Response.json({ error: 'invalid_request' }, { status: 400 }),
    why: 'renewal-failed',
    canClear: true,
    reason: 'refused',
  },
  {
    name: 'a provider that never answers',
    answer: () => {
      throw new Error('connection reset by refresh-token-parsnip-1');
    },
    why: 'renewal-failed',
    canClear: true,
    reason: 'no-answer',
  },
  {
    name: 'a network that refuses the address',
    answer: () => {
      throw new SendRefusedError('accounts.test has a private address');
    },
    why: 'not-allowed',
    canClear: false,
    reason: 'denied',
  },
])('it says why a sign-in is in trouble with $name, until a renewal works', async (row) => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  const secret = ctx.mail.accounts.seal(account);

  const readTrouble = async () => {
    const list = await ctx.host.readPorts((wired) => ctx.mail.accounts.list({ wired }));

    return list.kept[0]?.trouble;
  };

  const answer = ctx.answers.get('https://accounts.test/token');

  invariant(answer !== undefined, 'the provider renews');

  ctx.answers.set('https://accounts.test/token', row.answer);

  const sinceMs = ctx.clock.now();

  const [first] = await Promise.allSettled([ctx.web.fetch('https://mail.test/inbox', { secret })]);

  ctx.clock.advance(60_000);

  await Promise.allSettled([ctx.web.fetch('https://mail.test/inbox', { secret })]);

  const during = await readTrouble();

  ctx.answers.set('https://accounts.test/token', answer);

  await ctx.web.fetch('https://mail.test/inbox', { secret });

  const after = await readTrouble();

  expect({ first, during, after }).toStrictEqual({
    first: {
      status: 'rejected',
      reason: expect.objectContaining({
        name: 'SecretRefusedError',
        why: row.why,
        canClear: row.canClear,
        message: expect.stringMatching(/^(?!.*parsnip)/u),
      }),
    },
    during: { sinceMs, reason: row.reason },
    after: null,
  });
});

test('it says that the provider ended a sign-in, which is no trouble', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://accounts.test/token', () =>
    Response.json({ error: 'invalid_grant' }, { status: 400 }),
  );

  const [refused] = await Promise.allSettled([
    ctx.web.fetch('https://mail.test/inbox', { secret: ctx.mail.accounts.seal(account) }),
  ]);

  const list = await ctx.host.readPorts((wired) => ctx.mail.accounts.list({ wired }));

  expect({ refused, kept: list.kept }).toMatchObject({
    refused: { status: 'rejected', reason: { why: 'ended', canClear: false } },
    kept: [{ isEnded: true, trouble: null }],
  });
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
  const isKept = await ctx.readIsKept(account);

  expect({ ended, read, isKept, urls: ctx.sent.map((request) => request.url) }).toMatchObject({
    ended: { kind: 'done', provider: 'confirmed' },
    read: { kind: 'sent', outcome: { kind: 'failed' } },
    isKept: false,
    urls: ['https://accounts.test/token', 'https://accounts.test/revoke'],
  });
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
  const isKept = await ctx.readIsKept(account);

  expect({ result, questions, isKept }).toMatchObject({
    result: { kind: 'done', provider: 'unknown' },
    questions: { kind: 'done', value: [] },
    isKept: false,
  });
});

test.each(['restart', 'crash'] as const)(
  'it erases the account and asks nobody when a %s cut the revocation',
  async (end) => {
    const ctx = await setupTest();
    const account = await ctx.connect();

    ctx.gates.set('https://accounts.test/revoke', Promise.withResolvers<undefined>());
    void ctx.capability().act('mail.disconnect', { account });

    await waitForQuiet();

    const next = await ctx.startAgainAfter(end);

    // nixie tells the provider again, and stops waiting for it after a while
    await waitForQuiet();

    next.clock.advance(60_000);

    await waitForQuiet();

    const questions = await next.capability().act('kernel.questions', { state: 'open' });
    const left = await next.host.readPorts((wired) => next.mail.accounts.list({ wired }));

    expect({ questions, left, sent: ctx.sent }).toMatchObject({
      questions: { kind: 'done', value: [] },
      left: { kept: [], removed: [{ ref: account, outcome: 'unknown' }] },
      sent: [],
    });
  },
);

test('it disconnects an abandoned account from a worker, as the feature itself', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.abandoned.push(account);
  ctx.clock.advance(60_000);

  await waitForQuiet();

  const activity = await ctx.capability().act('kernel.activity', {});

  expect({
    urls: ctx.sent.map((request) => request.url),
    swept: ctx.swept,
    activity,
  }).toMatchObject({
    urls: ['https://accounts.test/revoke'],
    swept: ['done'],
    activity: {
      value: {
        records: expect.arrayContaining([
          expect.objectContaining({ operation: 'mail.disconnect', actorID: 'system/mail' }),
        ]),
      },
    },
  });
});

test('it types a card into its own site, and returns the page without it', async () => {
  const ctx = await setupTest();
  const card = await ctx.addCard('4000001234567899');

  const result = await ctx
    .capability()
    .act('purse.pay', { card, tab: 't1', total: 4 }, { waitForOutcomeMs: 1000 });

  expect({ typed: ctx.browser.typed, result }).toMatchObject({
    typed: [{ control: 'E4', value: '4000001234567899' }],
    result: { kind: 'done', value: { page: 'Paid with [secret removed]' } },
  });
});

test('it ends a payment as refused when the tab shows another site', async () => {
  const ctx = await setupTest();
  const card = await ctx.addCard('4000001234567899');

  ctx.browser.goTo('t1', { origin: 'https://evil.test', text: 'Paid with {E4}' });

  const result = await ctx
    .capability()
    .act('purse.pay', { card, tab: 't1', total: 4 }, { waitForOutcomeMs: 1000 });

  expect({ typed: ctx.browser.typed, result }).toMatchObject({
    typed: [],
    result: { kind: 'sent', outcome: { kind: 'failed' } },
  });
});

test('it seals no secret of another feature, so its live token stays its own', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  await ctx.capability().act('mail.read', { account });

  expect(() => ctx.purse.cards.seal(account)).toThrow('there is no such card');
});

test('it leaves another feature’s secret in use when a disconnect names its ref', async () => {
  const ctx = await setupTest();
  const card = await ctx.addCard('4000001234567899');
  const ended = await ctx.disconnect(card);

  const paid = await ctx
    .capability()
    .act('purse.pay', { card, tab: 't1', total: 4 }, { waitForOutcomeMs: 1000 });

  expect({ ended, paid }).toMatchObject({ ended: { kind: 'refused' }, paid: { kind: 'done' } });
});

test.each([{ type: 'Text/Event-Stream' }, { type: 'application/json' }, { type: null }])(
  'it gives a stream of type $type as it comes, and nothing more of it after a disconnect',
  async (row) => {
    const ctx = await setupTest();
    const account = await ctx.connect();

    const feed = new TransformStream<Uint8Array, Uint8Array>();

    const writer = feed.writable.getWriter();

    ctx.answers.set(
      'https://mail.test/inbox',
      () =>
        new Response(feed.readable, {
          headers: row.type === null ? {} : { 'content-type': row.type },
        }),
    );

    const reply = await ctx.web.fetch('https://mail.test/inbox', {
      secret: ctx.mail.accounts.seal(account),
    });

    const reader = reply.body?.getReader();

    invariant(reader !== undefined, 'the reply has a body');
    void writer.write(Buffer.from('data: first letter\n\n'));

    const first = await reader.read();

    const chunk: unknown = first.value;

    await ctx.disconnect(account);

    void writer.write(Buffer.from('data: new mail\n\n'));
    const reading = reader.read();

    invariant(chunk instanceof Uint8Array, 'the stream passed on a chunk');

    expect(new TextDecoder().decode(chunk)).toBe('data: first letter\n\n');

    await expect(reading).rejects.toThrow('nixie may no longer use this secret');
  },
);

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

  expect({ first: ctx.sent[0]?.url, ended }).toMatchObject({
    first: 'https://accounts.test/token',
    ended: { kind: 'done', provider: 'unknown' },
  });
});

test('it still does not know after a restart that follows a lost answer', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://accounts.test/token', () => {
    throw new Error('connection reset after the provider replaced it');
  });

  void ctx.capability().act('mail.read', { account });

  await waitForQuiet();

  const next = await ctx.startAgainAfter('restart');
  const ended = await ctx.disconnectOn(next, account);

  expect(ended).toMatchObject({ kind: 'done', provider: 'unknown' });
});

test('it renews with the old token alone, and does not know, after a crash before it kept the new one', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  const crashed = Promise.withResolvers<Awaited<ReturnType<typeof ctx.startAgainAfter>>>();

  const renewal = JSON.stringify({
    access_token: 'access-token-turnip-1',
    refresh_token: 'refresh-token-parsnip-2',
  });

  ctx.answers.set('https://accounts.test/token', () =>
    buildReadResponse(renewal, () => {
      crashed.resolve(ctx.startAgainAfter('crash'));
    }),
  );

  void ctx.capability().act('mail.read', { account });

  const next = await crashed.promise;

  // the provider replaced the old token, so it takes it no more
  ctx.answers.set('https://accounts.test/token', () =>
    Response.json({ error: 'invalid_grant' }, { status: 400 }),
  );

  const read = await next.capability().act('mail.read', { account });
  const list = await next.host.readPorts((wired) => next.mail.accounts.list({ wired }));
  const ended = await ctx.disconnectOn(next, account);

  expect({
    read,
    isEnded: list.kept.map((kept) => kept.isEnded),
    ended,
    sent: ctx.listSentTokens(),
  }).toStrictEqual({
    read: expect.objectContaining({
      kind: 'sent',
      outcome: expect.objectContaining({
        kind: 'failed',
        reason: 'the account must be signed in again',
      }),
    }),
    isEnded: [true],
    ended: { kind: 'done', provider: 'unknown' },
    sent: [
      ['https://accounts.test/token', 'refresh-token-parsnip-1'],
      ['https://accounts.test/token', 'refresh-token-parsnip-1'],
      ['https://accounts.test/revoke', 'refresh-token-parsnip-1'],
    ],
  });
});

test('it renews with the new token it kept before a crash, and ends the account by the newest', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect();

  ctx.answers.set('https://accounts.test/token', () =>
    Response.json({
      access_token: 'access-token-turnip-1',
      refresh_token: 'refresh-token-parsnip-2',
    }),
  );

  // the crash comes while the first read waits for the inbox, once the new token is kept
  ctx.gates.set('https://mail.test/inbox', Promise.withResolvers<undefined>());
  void ctx.capability().act('mail.read', { account });

  await waitForQuiet();

  const next = await ctx.startAgainAfter('crash');

  ctx.gates.delete('https://mail.test/inbox');

  ctx.answers.set('https://accounts.test/token', () =>
    Response.json({
      access_token: 'access-token-turnip-2',
      refresh_token: 'refresh-token-parsnip-3',
    }),
  );

  const read = await next.capability().act('mail.read', { account });
  const ended = await ctx.disconnectOn(next, account);

  expect({ read: read.kind, ended, sent: ctx.listSentTokens() }).toStrictEqual({
    read: 'done',
    ended: { kind: 'done', provider: 'confirmed' },
    sent: [
      ['https://accounts.test/token', 'refresh-token-parsnip-1'],
      ['https://accounts.test/token', 'refresh-token-parsnip-2'],
      ['https://mail.test/inbox', 'Bearer access-token-turnip-2'],
      ['https://accounts.test/revoke', 'refresh-token-parsnip-3'],
    ],
  });
});

test.each(['restart', 'crash'] as const)(
  'it keeps the account, and still does not know, after a %s cut the renewal',
  async (end) => {
    const ctx = await setupTest();
    const account = await ctx.connect();

    ctx.gates.set('https://accounts.test/token', Promise.withResolvers<undefined>());
    void ctx.capability().act('mail.read', { account });

    await waitForQuiet();

    const next = await ctx.startAgainAfter(end);
    const list = await next.host.readPorts((wired) => next.mail.accounts.list({ wired }));
    const ended = await ctx.disconnectOn(next, account);

    expect({
      isEnded: list.kept.map((kept) => kept.isEnded),
      ended,
      sent: ctx.listSentTokens(),
    }).toStrictEqual({
      isEnded: [false],
      ended: { kind: 'done', provider: 'unknown' },
      sent: [['https://accounts.test/revoke', 'refresh-token-parsnip-1']],
    });
  },
);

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
