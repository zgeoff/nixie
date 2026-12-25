import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { ContactPlace } from '@heynixie/kernel';
import { createNetworkPass, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { PutSites, SignIn } from '../service/attach-use.ts';
import { secrets } from '../service/secrets.ts';
import { buildPlainNetwork } from '../test-utils/build-plain-network.ts';
import type { Binding } from '../types.ts';
import { withSecrets } from './with-secrets.ts';

// A mail account that signs in, on the real kernel, over a network that answers as each test says.
async function setupTest(change: Partial<Binding> = {}) {
  const sent: string[] = [];
  const asked: unknown[] = [];

  const answers = new Map<string, () => Promise<Response> | Response>([
    [
      'https://accounts.test/token',
      () => Response.json({ access_token: 'access-turnip-1', expires_in: 3600 }),
    ],
    ['https://accounts.test/revoke', () => new Response('')],
  ]);

  const network = buildPlainNetwork({
    localOrigins: ['http://localhost:9100'],
    send: (url, init) => {
      const signal = new Request(url, init).signal;

      sent.push(url);

      const cut = Promise.withResolvers<never>();

      signal.addEventListener('abort', () => {
        cut.reject(new Error('the connection was cut'));
      });

      const answer = answers.get(url)?.() ?? new Response('fine');

      return Promise.race([answer, cut.promise]);
    },
  });

  const sites: Binding = {
    origins: ['https://mail.test', 'https://files.mail.test'],
    methods: ['GET'],
    placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
    ...change,
  };

  const signIn: SignIn = {
    tokenURL: 'https://accounts.test/token',
    revokeURL: 'https://accounts.test/revoke',
    origins: ['https://accounts.test'],
    clientID: 'nixie-garden',
  };

  const service = secrets.create({ alsoKnown: new Set() });
  const web = withSecrets(network, service.unsealing);
  const PROVIDER = z.object({ provider: z.string() });
  const REF = z.object({ ref: z.string() });
  const URLS = z.array(z.string());
  const GET = REF.extend({ urls: URLS, within: z.string().optional() });

  const kit = defineFeature<object>()({
    name: 'mail',
    subjects: {},
    migrations: [],
    uses: { account: secrets.use({ type: 'account', sites }) },
  });

  const account = kit.uses.account;

  const feature = kit.feature({
    operations: {
      'mail.connect': kit.operation({
        description: 'Signs in to a mailbox.',
        input: PROVIDER,
        output: REF,
        impact: (input) => ({
          changesData: true,
          undoable: false,
          widensAccess: true,
          destinations: [],
          contacts: ['https://mail.test', input.provider],
        }),
        describe: () => ({ sentence: 'Sign in', fields: [] }),
        apply: async (tx) => {
          const added = await account.put(tx, { value: 'refresh-leek-1', label: 'mail', signIn });

          return done({ ref: added.ref });
        },
      }),
      'mail.leave-files': kit.operation({
        description: 'Keeps the account from the files site.',
        input: REF,
        output: z.null(),
        impact: () => ({
          changesData: true,
          undoable: false,
          widensAccess: false,
          destinations: [],
        }),
        describe: () => ({ sentence: 'Leave the files site', fields: [] }),
        apply: async (tx, input) => {
          await account.put(tx, {
            ref: input.ref,
            sites: { ...sites, origins: ['https://mail.test'] },
          });

          return done(null);
        },
      }),
      'mail.move': kit.operation({
        description: 'Signs in at another provider from now on.',
        input: REF,
        output: z.null(),
        impact: () => ({
          changesData: true,
          undoable: false,
          widensAccess: true,
          destinations: [],
          contacts: ['https://moved.test'],
        }),
        describe: () => ({ sentence: 'Move the sign-in', fields: [] }),
        apply: async (tx, input) => {
          await account.put(tx, {
            ref: input.ref,
            signIn: {
              ...signIn,
              tokenURL: 'https://moved.test/token',
              revokeURL: 'https://moved.test/revoke',
              origins: ['https://moved.test'],
            },
          });

          return done(null);
        },
      }),
      'mail.change': kit.operation({
        description: 'Asks each page in turn to change something.',
        input: GET,
        output: URLS,
        impact: (input) => ({
          changesData: true,
          undoable: false,
          widensAccess: false,
          destinations: [],
          contacts: input.urls.map((url) => {
            const origin = new URL(url).origin;

            return input.within === undefined ? origin : { origin, within: input.within };
          }),
          uses: [],
          price: 0,
        }),
        describe: () => ({ sentence: 'Change the pages', fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: GET,
          retry: { kind: 'never' },
          whenUnknown: 'fail',
          waitMs: 5000,
          tries: () => 1,
          attempt: async (intent, context) => {
            const texts: string[] = [];

            for (const url of intent.urls) {
              const reply = await context.network.fetch(url, { secret: account.seal(intent.ref) });
              const text = await reply.text();

              texts.push(text);
            }

            return texts;
          },
          record: (_tx, _intent, outcome) => {
            const texts = outcome.kind === 'done' ? outcome.sent : null;
            const answer = texts === null ? undefined : done(texts);

            return Promise.resolve(answer);
          },
        },
      }),
    },
  });

  const rules: { ofReaches: 'allow' | 'ask' | 'deny' } = { ofReaches: 'allow' };

  const host = await startTestHost({
    features: [feature],
    services: [service],
    network: web,
    policy: (_wired, input) => {
      const isReach = input.check.kind === 'reach';

      if (isReach) {
        asked.push({ work: input.operation, by: input.actor.id, contacts: input.impact.contacts });
      }

      return Promise.resolve({
        kind: isReach ? rules.ofReaches : 'allow',
        reason: { text: 'the test says so', credits: [] },
      });
    },
  });

  const you = host.capability();

  return {
    ...host,
    you,
    web,
    sent,
    asked,
    answers,
    rules,
    account,
    put: async (given: PutSites = {}) => {
      const added = await host.host.writePorts((wired) =>
        account.put({ wired }, { value: 'key-parsnip-1', label: 'mail', ...given }),
      );

      return added.ref;
    },
    connect: async (provider = 'https://accounts.test') => {
      const connected = await you.act('mail.connect', { provider });

      invariant(connected.kind === 'done', `the sign-in ended ${connected.kind}`);

      return connected.value.ref;
    },
    openPass: (places: readonly ContactPlace[]) =>
      createNetworkPass(places, new AbortController().signal),
    readTrouble: async () => {
      const list = await host.host.readPorts((wired) => account.list({ wired }));

      return list.kept.map((kept) => kept.trouble?.reason ?? null);
    },
  };
}

test('it sends a secret under a pass to its bound place', async () => {
  const ctx = await setupTest();
  const ref = await ctx.put();
  const changed = await ctx.you.act('mail.change', { ref, urls: ['https://mail.test/read'] });

  expect({ changed, sent: ctx.sent }).toStrictEqual({
    changed: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: ['fine'],
      changed: expect.any(String),
    },
    sent: ['https://mail.test/read'],
  });
});

test('it refuses a place off the pass before it opens the secret', async () => {
  const ctx = await setupTest();

  const opened: string[] = [];

  const web = withSecrets(buildPlainNetwork({ send: () => Promise.resolve(new Response('')) }), {
    fetch: () => {
      opened.push('a request');

      return Promise.resolve(new Response(''));
    },
    connect: () => {
      opened.push('a socket');

      return Promise.reject(new Error('the test opens no socket'));
    },
  });

  const pass = ctx.openPass([{ origin: 'https://mail.test', within: null }]);

  const ref = await ctx.put();

  const secret = ctx.account.seal(ref);
  const sending = web.fetch(pass.pass, 'https://files.mail.test/', { secret });
  const connecting = web.connect(pass.pass, 'wss://files.mail.test/', { secret });

  await expect(sending).rejects.toMatchObject({ name: 'PlaceRefusedError' });
  await expect(connecting).rejects.toMatchObject({ name: 'PlaceRefusedError' });

  expect({ opened, hasLeft: pass.hasLeft() }).toStrictEqual({ opened: [], hasLeft: false });
});

test('it keeps the kind of a refusal by the network under it', async () => {
  const ctx = await setupTest();

  const pass = ctx.openPass([{ origin: 'https://mail.test', within: null }]);

  const ref = await ctx.put();

  const secret = ctx.account.seal(ref);

  const strict = withSecrets(
    {
      ...buildPlainNetwork({ send: () => Promise.resolve(new Response('')) }),

      // the adapter's own check, on a pass whose work has ended by then
      fetch: (_pass, url) => ctx.web.fetch(createNetworkPass([], AbortSignal.abort()).pass, url),
    },
    {
      fetch: (_secret, url, init, out) => out.send(url, init),
      connect: () => Promise.reject(new Error('the test opens no socket')),
    },
  );

  const sending = strict.fetch(pass.pass, 'https://mail.test/', { secret });

  await expect(sending).rejects.toMatchObject({
    name: 'PlaceRefusedError',
    place: 'https://mail.test',
  });
});

test.each([
  { name: 'a local origin', url: 'http://localhost:9100/v1', within: undefined, kind: 'done' },
  {
    name: 'one private address',
    url: 'http://192.168.1.20:8080/v1',
    within: '192.168.1.20/32',
    kind: 'done',
  },
  {
    name: 'a range of private addresses',
    url: 'http://192.168.1.20:8080/v1',
    within: '192.168.1.0/24',
    kind: 'sent',
  },
  { name: 'a public site', url: 'http://mail.test/v1', within: undefined, kind: 'sent' },
])('it lets a secret go over plain http to $name as $kind', async (row) => {
  const ctx = await setupTest({
    origins: ['http://localhost:9100', 'http://192.168.1.20:8080', 'http://mail.test'],
  });

  const ref = await ctx.put();

  const changed = await ctx.you.act('mail.change', {
    ref,
    urls: [row.url],
    ...(row.within === undefined ? {} : { within: row.within }),
  });

  expect({ kind: changed.kind, sent: ctx.sent }).toStrictEqual({
    kind: row.kind,
    sent: row.kind === 'done' ? [row.url] : [],
  });
});

test('it renews a sign-in through a network that the rules judged, in the name of its feature', async () => {
  const ctx = await setupTest();
  const ref = await ctx.connect();

  ctx.rules.ofReaches = 'ask';

  const changed = await ctx.you.act('mail.change', { ref, urls: ['https://mail.test/read'] });

  expect({ kind: changed.kind, sent: ctx.sent, asked: ctx.asked[0] }).toStrictEqual({
    kind: 'done',
    sent: ['https://accounts.test/token', 'https://mail.test/read'],
    asked: {
      work: 'secrets.renew',
      by: 'system/mail',
      contacts: [{ origin: 'https://accounts.test', within: null }],
    },
  });
});

test('it keeps the cover of the action that signed in when the provider replaces the token', async () => {
  const ctx = await setupTest();
  const ref = await ctx.connect();

  ctx.rules.ofReaches = 'ask';

  ctx.answers.set('https://accounts.test/token', () =>
    Response.json({
      access_token: 'access-turnip-1',
      refresh_token: 'refresh-leek-2',
      expires_in: 3600,
    }),
  );

  const first = await ctx.you.act('mail.change', { ref, urls: ['https://mail.test/first'] });

  ctx.clock.advance(3_600_000);

  const second = await ctx.you.act('mail.change', { ref, urls: ['https://mail.test/second'] });

  expect({ kinds: [first.kind, second.kind], sent: ctx.sent }).toStrictEqual({
    kinds: ['done', 'done'],
    sent: [
      'https://accounts.test/token',
      'https://mail.test/first',
      'https://accounts.test/token',
      'https://mail.test/second',
    ],
  });
});

test('it sends no token when the rules ask and the sign-in never named the provider', async () => {
  const ctx = await setupTest();
  const ref = await ctx.connect('https://elsewhere.test');

  ctx.rules.ofReaches = 'ask';

  const changed = await ctx.you.act('mail.change', { ref, urls: ['https://mail.test/read'] });
  const trouble = await ctx.readTrouble();

  expect({ changed, sent: ctx.sent, trouble }).toStrictEqual({
    changed: {
      kind: 'sent',
      actionID: expect.any(String),
      sources: [],
      outcome: { kind: 'failed', reason: expect.stringContaining('nixie may not contact') },
    },
    sent: [],
    trouble: ['denied'],
  });
});

test('it tells a provider that a grant ended through a network that the rules judged', async () => {
  const ctx = await setupTest();
  const ref = await ctx.connect();

  await ctx.host.writePorts((wired) => ctx.account.remove({ wired }, ref));

  ctx.rules.ofReaches = 'deny';

  await ctx.runWorker('secrets.remove-secrets');

  const list = await ctx.host.readPorts((wired) => ctx.account.list({ wired }));

  expect({ asked: ctx.asked, sent: ctx.sent, removed: list.removed }).toStrictEqual({
    asked: [
      {
        work: 'secrets.revoke',
        by: 'system/mail',
        contacts: [{ origin: 'https://accounts.test', within: null }],
      },
    ],
    sent: [],
    removed: [{ ref, outcome: 'unknown' }],
  });
});

test('it renews for a request while a restored store waits for the user, and never for a worker', async () => {
  const ctx = await setupTest();
  const ref = await ctx.connect();

  await ctx.writeRestored({ copyID: 'copy-1', takenAtMs: 0 });

  ctx.clock.advance(604_800_000);

  await ctx.runWorker('secrets.renew-sign-ins');

  const sentByWorker = [...ctx.sent];
  const pass = ctx.openPass([{ origin: 'https://mail.test', within: null }]);

  // A request that got past its own pass, such as a turn's to its model.
  await ctx.web.fetch(pass.pass, 'https://mail.test/read', { secret: ctx.account.seal(ref) });

  expect({ sentByWorker, sent: ctx.sent }).toStrictEqual({
    sentByWorker: [],
    sent: ['https://accounts.test/token', 'https://mail.test/read'],
  });
});

test('it leaves a change unknown when a renewal gets no answer after an earlier request', async () => {
  const ctx = await setupTest();
  const ref = await ctx.connect();

  ctx.answers.set('https://mail.test/second', () => {
    ctx.answers.set('https://accounts.test/token', () =>
      Promise.reject(new Error('the line went dead')),
    );

    return new Response('', { status: 401 });
  });

  const changed = await ctx.you.act('mail.change', {
    ref,
    urls: ['https://mail.test/first', 'https://mail.test/second'],
  });

  expect(changed).toStrictEqual({
    kind: 'sent',
    actionID: expect.any(String),
    sources: [],
    outcome: { kind: 'failed', reason: 'it got no answer', mayHaveGone: true },
  });
});

test('it refuses a change for good when its first renewal finds the sign-in ended', async () => {
  const ctx = await setupTest();
  const ref = await ctx.connect();

  ctx.answers.set('https://accounts.test/token', () =>
    Response.json({ error: 'invalid_grant' }, { status: 400 }),
  );

  const changed = await ctx.you.act('mail.change', { ref, urls: ['https://mail.test/first'] });

  expect(changed).toStrictEqual({
    kind: 'sent',
    actionID: expect.any(String),
    sources: [],
    outcome: { kind: 'failed', reason: 'the account must be signed in again' },
  });
});

test.each([
  ['its own token address', 'https://accounts.test/token'],
  ['its own revoke address', 'https://accounts.test/revoke'],
  ['a path under /oauth2/', 'https://mail.test/oauth2/v4/token'],
])("it sends a sign-in's token nowhere at %s", async (_name, url) => {
  const ctx = await setupTest({ origins: ['https://mail.test', 'https://accounts.test'] });
  const ref = await ctx.connect();
  const changed = await ctx.you.act('mail.change', { ref, urls: [url] });

  expect({ changed, sent: ctx.sent }).toStrictEqual({
    changed: {
      kind: 'sent',
      actionID: expect.any(String),
      sources: [],
      outcome: { kind: 'failed', reason: expect.stringContaining("only nixie's sign-in calls") },
    },
    sent: [],
  });
});

test('it cuts off a request on its way to a site that is taken away', async () => {
  const ctx = await setupTest();
  const ref = await ctx.put();

  ctx.answers.set('https://files.mail.test/slow', () => new Promise(() => {}));

  const changing = ctx.you.act('mail.change', { ref, urls: ['https://files.mail.test/slow'] });

  await waitForQuiet();

  const left = await ctx.you.act('mail.leave-files', { ref });
  const changed = await changing;

  expect({ left: left.kind, changed, sent: ctx.sent }).toStrictEqual({
    left: 'done',
    changed: {
      kind: 'sent',
      actionID: expect.any(String),
      sources: [],
      outcome: { kind: 'failed', reason: 'it got no answer', mayHaveGone: true },
    },
    sent: ['https://files.mail.test/slow'],
  });
});

test('it lets a request go on to a site that stays when another is taken away', async () => {
  const ctx = await setupTest();
  const ref = await ctx.put();

  const answered = Promise.withResolvers<Response>();

  ctx.answers.set('https://mail.test/slow', () => answered.promise);

  const changing = ctx.you.act('mail.change', { ref, urls: ['https://mail.test/slow'] });

  await waitForQuiet();

  await ctx.you.act('mail.leave-files', { ref });

  answered.resolve(new Response('fine'));

  const changed = await changing;

  expect(changed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: ['fine'],
    changed: expect.any(String),
  });
});

test('it ends a renewal at the provider before when the sign-in moves to another', async () => {
  const ctx = await setupTest();
  const ref = await ctx.connect();

  ctx.answers.set('https://accounts.test/token', () => new Promise(() => {}));

  ctx.answers.set('https://moved.test/token', () =>
    Response.json({ access_token: 'access-turnip-2', expires_in: 3600 }),
  );

  const changing = ctx.you.act('mail.change', { ref, urls: ['https://mail.test/first'] });

  await waitForQuiet();

  await ctx.you.act('mail.move', { ref });

  const changed = await changing;
  const again = await ctx.you.act('mail.change', { ref, urls: ['https://mail.test/second'] });

  expect({ kinds: [changed.kind, again.kind], sent: ctx.sent }).toStrictEqual({
    kinds: ['sent', 'done'],
    sent: ['https://accounts.test/token', 'https://moved.test/token', 'https://mail.test/second'],
  });
});

test('it renews a sign-in that no action replaced only where the rules allow it', async () => {
  const ctx = await setupTest();
  const ref = await ctx.connect();

  ctx.answers.set('https://accounts.test/token', () =>
    Response.json({
      access_token: 'access-turnip-1',
      refresh_token: 'refresh-leek-2',
      expires_in: 3600,
    }),
  );

  // The provider's own replacement leaves the action that signed in as it was.
  await ctx.you.act('mail.change', { ref, urls: ['https://mail.test/first'] });

  await ctx.host.writePorts((wired) =>
    ctx.account.put({ wired }, { ref, value: 'refresh-leek-3' }),
  );

  ctx.rules.ofReaches = 'ask';

  const asked = await ctx.you.act('mail.change', { ref, urls: ['https://mail.test/second'] });

  ctx.rules.ofReaches = 'allow';

  const allowed = await ctx.you.act('mail.change', { ref, urls: ['https://mail.test/third'] });

  expect({ kinds: [asked.kind, allowed.kind], sent: ctx.sent }).toStrictEqual({
    kinds: ['sent', 'done'],
    sent: [
      'https://accounts.test/token',
      'https://mail.test/first',
      'https://accounts.test/token',
      'https://mail.test/third',
    ],
  });
});

test('it renews a sign-in that a worker keeps under the action that asked for it', async () => {
  const ctx = await setupTest();
  const ref = await ctx.connect();
  const asking = await ctx.you.act('mail.connect', { provider: 'https://accounts.test' });

  invariant(asking.kind === 'done', 'the sign-in is kept');

  await ctx.host.writePorts((wired) =>
    ctx.account.put({ wired }, { ref, value: 'refresh-leek-3', signedInBy: asking.actionID }),
  );

  ctx.rules.ofReaches = 'ask';

  const changed = await ctx.you.act('mail.change', { ref, urls: ['https://mail.test/read'] });

  expect({ kind: changed.kind, sent: ctx.sent }).toStrictEqual({
    kind: 'done',
    sent: ['https://accounts.test/token', 'https://mail.test/read'],
  });
});

test('it stops a request before it sends when its site is taken away while it opens', async () => {
  const ctx = await setupTest();
  const ref = await ctx.connect();

  const renewing = Promise.withResolvers<Response>();

  // The token of the request is still being renewed when the site goes.
  ctx.answers.set('https://accounts.test/token', () => renewing.promise);

  const changing = ctx.you.act('mail.change', { ref, urls: ['https://files.mail.test/slow'] });

  await waitForQuiet();

  await ctx.you.act('mail.leave-files', { ref });

  renewing.resolve(Response.json({ access_token: 'access-turnip-1', expires_in: 3600 }));

  const changed = await changing;
  const again = await ctx.you.act('mail.change', { ref, urls: ['https://mail.test/read'] });

  expect({ changed, again: again.kind, sent: ctx.sent }).toStrictEqual({
    // nothing left, so nothing says that it may have gone
    changed: {
      kind: 'sent',
      actionID: expect.any(String),
      sources: [],
      outcome: { kind: 'failed', reason: 'nixie may no longer use this secret' },
    },
    again: 'done',
    sent: ['https://accounts.test/token', 'https://mail.test/read'],
  });
});
