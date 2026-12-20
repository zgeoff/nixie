import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { withSecrets } from '../sealed/with-secrets.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { buildPurse } from '../test-utils/build-purse.ts';
import { createStandInBrowser } from '../test-utils/create-stand-in-browser.ts';
import type { Network } from '../use/types.ts';
import { secrets } from './secrets.ts';

async function setupTest() {
  const browser = createStandInBrowser();

  browser.goTo('t1', { origin: 'https://shop.test', text: 'Paid with {E4}' });

  const sent: string[] = [];

  // Answers the provider's end of an account. Set it to a promise that never ends to cut nixie
  // there.
  const provider = { told: 0, answer: () => Promise.resolve(new Response('')) };

  const network: Network = {
    fetch: (url, init) => {
      if (url === 'https://accounts.test/revoke') {
        provider.told += 1;

        return provider.answer();
      }

      const auth = new Headers(init.headers).get('authorization') ?? '';

      sent.push(auth);

      return Promise.resolve(new Response(`You sent ${auth}`));
    },
    connect: () => Promise.reject(new Error('the test opens no socket')),
  };

  const build = () => {
    const service = secrets.create({ send: network.fetch });
    const purse = buildPurse(browser.takeSecrets(service.unsealing));

    const kit = defineFeature<object>()({
      name: 'post',
      subjects: {},
      migrations: [],
      uses: {
        signIn: secrets.use({
          type: 'sign-in',
          sites: {
            origins: ['https://mail.test'],
            methods: ['GET'],
            placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
          },
          signIn: {
            tokenURL: 'https://accounts.test/token',
            revokeURL: 'https://accounts.test/revoke',
            origins: ['https://accounts.test'],
            clientID: 'nixie-garden',
            clientSecret: {
              read: () => Promise.resolve({ kind: 'present', value: 'client-secret-marrow' }),
            },
          },
        }),
        account: secrets.use({
          type: 'account',
          sites: {
            origins: ['https://mail.test'],
            methods: ['GET'],
            placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
          },
        }),
      },
    });

    return {
      purse,
      account: kit.uses.account,
      signIn: kit.uses.signIn,
      service,
      web: withSecrets(network, service.unsealing),
      features: [purse.feature, kit.feature({ operations: {} })],
    };
  };

  const first = build();

  const host = await startTestHost({ features: first.features, services: [first.service] });

  return { ...first, host, build, browser, sent, provider };
}

test('it sends a secret the feature never sees, and scrubs it from the answer', async () => {
  const ctx = await setupTest();

  const ref = await ctx.host.host.writePorts((wired) =>
    ctx.account.put({ wired }, { value: 'token-turnip-1', label: 'post' }),
  );

  const reply = await ctx.web.fetch('https://mail.test/inbox', {
    secret: ctx.account.seal(ref),
  });

  const text = await reply.text();

  expect({ text, sent: ctx.sent }).toStrictEqual({
    text: 'You sent Bearer [secret removed]',
    sent: ['Bearer token-turnip-1'],
  });
});

test("it refuses a feature another one's secret, and lists only its own", async () => {
  const ctx = await setupTest();

  const ref = await ctx.host.host.writePorts((wired) =>
    ctx.account.put({ wired }, { value: 'token-turnip-1', label: 'post' }),
  );

  const paid = await ctx.host
    .capability()
    .actUnchecked('purse.pay', { card: ref, tab: 't1', total: 4 }, {});

  const listed = await ctx.host.host.readPorts((wired) => ctx.purse.cards.list({ wired }));

  expect(() => ctx.purse.cards.seal(ref)).toThrow(new SecretRefusedError('there is no such card'));

  expect({ listed, paid: paid.kind, typed: ctx.browser.typed }).toStrictEqual({
    listed: { kept: [], removed: [] },
    paid: 'refused',
    typed: [],
  });
});

test('it keeps a card from an action whose record never holds it, then forgets the card', async () => {
  const ctx = await setupTest();

  const you = ctx.host.capability();

  const added = await you.actUnchecked(
    'purse.add',
    { value: '4000001234567899', label: 'the card' },
    {},
  );

  invariant(added.kind === 'done', `the card ended ${JSON.stringify(added)}`);

  const forgot = await you.actUnchecked('purse.forget', added.value, {});
  const again = await you.actUnchecked('purse.forget', added.value, {});
  const listed = await ctx.host.host.readPorts((wired) => ctx.purse.cards.list({ wired }));

  expect({ forgot: forgot.kind, again: again.kind, listed }).toStrictEqual({
    forgot: 'done',
    again: 'refused',
    listed: {
      kept: [],
      removed: [{ ref: expect.stringContaining('purse/card/'), outcome: 'pending' }],
    },
  });
});

test('it scrubs every kept value and client secret as soon as a restart is ready', async () => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts(async (wired) => {
    await ctx.account.put({ wired }, { value: 'token-turnip-1', label: 'post' });

    return ctx.purse.cards.put({ wired }, { value: '4000001234567899', label: 'the card' });
  });

  const next = ctx.build();

  await ctx.host.restart(next.features, [next.service]);

  const scrubbed = next.service.scrubText('token-turnip-1 and 4000 0012 3456 7899');

  expect(scrubbed).toBe('[secret removed] and [secret removed]');
});

test("it lists a card's code and expiry as too short to scrub, and its number as long enough", async () => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts(async (wired) => {
    await ctx.purse.cards.put({ wired }, { value: '4000001234567899', label: 'number' });

    await ctx.purse.cards.put(
      { wired },
      {
        value: '12/29',
        label: 'expiry',
        sites: {
          origins: ['https://shop.test'],
          methods: [],
          placement: { kind: 'typed', cardPart: 'expiry' },
        },
      },
    );

    return ctx.purse.cards.put(
      { wired },
      {
        value: '581',
        label: 'code',
        sites: {
          origins: ['https://shop.test'],
          methods: [],
          placement: { kind: 'typed', cardPart: 'security-code' },
        },
      },
    );
  });

  const listed = await ctx.host.host.readPorts((wired) => ctx.purse.cards.list({ wired }));

  expect(listed).toStrictEqual({
    kept: [
      {
        ref: expect.stringContaining('purse/card/'),
        label: 'number',
        sites: {
          origins: ['https://shop.test'],
          methods: [],
          placement: { kind: 'typed', cardPart: 'number' },
        },
        isEnded: false,
        isTooShortToScrub: false,
      },
      {
        ref: expect.stringContaining('purse/card/'),
        label: 'expiry',
        sites: {
          origins: ['https://shop.test'],
          methods: [],
          placement: { kind: 'typed', cardPart: 'expiry' },
        },
        isEnded: false,
        isTooShortToScrub: true,
      },
      {
        ref: expect.stringContaining('purse/card/'),
        label: 'code',
        sites: {
          origins: ['https://shop.test'],
          methods: [],
          placement: { kind: 'typed', cardPart: 'security-code' },
        },
        isEnded: false,
        isTooShortToScrub: true,
      },
    ],
    removed: [],
  });
});

test('it refuses two uses of one type in one feature before anything starts', async () => {
  const service = secrets.create({ send: () => Promise.reject(new Error('nothing to send')) });

  const kit = defineFeature<object>()({
    name: 'twice',
    subjects: {},
    migrations: [],
    uses: {
      first: secrets.use({ type: 'token' }),
      second: secrets.use({ type: 'token' }),
    },
  });

  const starting = startTestHost({
    features: [kit.feature({ operations: {} })],
    services: [service],
  });

  await Promise.allSettled([starting]);

  expect(starting).rejects.toThrow('two uses are named twice/token; give each its own type');
});

test('it tells a provider of a removal once, and erases a sign-in that it never answers for', async () => {
  const ctx = await setupTest();

  const ref = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  await ctx.host.host.writePorts((wired) => ctx.signIn.remove({ wired }, ref));

  const reached = Promise.withResolvers<void>();

  ctx.provider.answer = () => {
    reached.resolve();

    return new Promise(() => {});
  };

  const removing = ctx.host.runWorker('secrets.remove-secrets');

  await reached.promise;

  ctx.host.clock.advance(30_000);

  await removing;

  await ctx.host.runWorker('secrets.remove-secrets');

  const list = await ctx.host.host.readPorts((wired) => ctx.signIn.list({ wired }));
  const again = await ctx.host.host.writePorts((wired) => ctx.signIn.remove({ wired }, ref));

  expect({ list, told: ctx.provider.told, again }).toStrictEqual({
    list: { kept: [], removed: [{ ref, outcome: 'unknown' }] },
    told: 1,
    again: false,
  });
});

test('it goes on removing a sign-in after nixie died while the provider was told', async () => {
  const ctx = await setupTest();

  const ref = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  await ctx.host.host.writePorts((wired) => ctx.signIn.remove({ wired }, ref));

  const reached = Promise.withResolvers<void>();

  ctx.provider.answer = () => {
    reached.resolve();

    return new Promise(() => {});
  };

  void ctx.host.runWorker('secrets.remove-secrets');

  await reached.promise;

  const next = ctx.build();

  const restarted = await ctx.host.restart(next.features, [next.service]);

  ctx.provider.answer = () => Promise.resolve(new Response(''));

  await restarted.runWorker('secrets.remove-secrets');

  const list = await restarted.host.readPorts((wired) => next.signIn.list({ wired }));

  expect({ list, told: ctx.provider.told }).toStrictEqual({
    list: { kept: [], removed: [{ ref, outcome: 'confirmed' }] },
    told: 2,
  });
});
