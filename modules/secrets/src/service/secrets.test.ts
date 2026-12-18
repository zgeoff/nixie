import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { buildPurse } from '../test-utils/build-purse.ts';
import { createLockKey } from '../test-utils/create-lock-key.ts';
import { createStandInBrowser } from '../test-utils/create-stand-in-browser.ts';
import { lockValue } from '../use/lock-value.ts';
import { secret } from './secret.ts';
import { secrets } from './secrets.ts';

async function setupTest() {
  const browser = createStandInBrowser();

  browser.goTo('t1', { origin: 'https://shop.test', text: 'Paid with {E4}' });

  const sent: string[] = [];

  // Answers the provider's end of an account. Set it to a promise that never ends to cut nixie there.
  const provider = { told: 0, answer: () => Promise.resolve(new Response('')) };

  const build = () => {
    const purse = buildPurse();

    const kit = defineFeature<object>()({
      name: 'post',
      subjects: {},
      migrations: [],
      uses: {
        signIn: secret({
          type: 'sign-in',
          binding: {
            origins: ['https://mail.test'],
            methods: ['GET'],
            placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
          },
          grant: {
            tokenURL: 'https://accounts.test/token',
            revokeURL: 'https://accounts.test/revoke',
            origins: ['https://accounts.test'],
            clientID: 'nixie-garden',
            clientSecret: {
              read: () => Promise.resolve({ kind: 'present', value: 'client-secret-marrow' }),
            },
          },
        }),
        account: secret({
          type: 'account',
          binding: {
            origins: ['https://mail.test'],
            methods: ['GET'],
            placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
          },
        }),
      },
    });

    const service = secrets({
      network: {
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
      },
      openBrowser: browser.openBrowser,
    });

    return {
      purse,
      account: kit.uses.account,
      signIn: kit.uses.signIn,
      service,
      features: [purse.feature, kit.feature({ operations: {} })],
    };
  };

  const first = build();

  const host = await startTestHost({ features: first.features, services: [first.service] });

  return { ...first, host, build, browser, sent, provider };
}

test('it sends a secret the feature never sees, and cuts it from the answer', async () => {
  const ctx = await setupTest();

  const head = await ctx.host.host.writePorts((wired) =>
    ctx.account.add(wired, { value: 'token-turnip-1', label: 'post' }),
  );

  const reply = await ctx.account.fetch(head.ref, 'https://mail.test/inbox');
  const text = await reply.text();

  expect({ text, sent: ctx.sent }).toStrictEqual({
    text: 'You sent Bearer [secret removed]',
    sent: ['Bearer token-turnip-1'],
  });
});

test("it refuses a feature another one's secret, and lists only its own", async () => {
  const ctx = await setupTest();

  const head = await ctx.host.host.writePorts((wired) =>
    ctx.account.add(wired, { value: 'token-turnip-1', label: 'post' }),
  );

  const paid = await ctx.host
    .capability()
    .actUnchecked('purse.pay', { card: head.ref, tab: 't1', total: 4 }, {});

  const listed = await ctx.host.host.readPorts((wired) => ctx.purse.cards.list(wired));

  const filling = ctx.purse.cards.fillPage({
    tab: 't1',
    fields: [{ control: 'E4', ref: head.ref }],
    submit: 'E9',
    actionID: 'a1',
    signal: new AbortController().signal,
  });

  await expect(filling).rejects.toThrow(new SecretRefusedError('purse has no such card'));

  expect({ listed, paid: paid.kind, typed: ctx.browser.typed }).toStrictEqual({
    listed: [],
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
  const listed = await ctx.host.host.readPorts((wired) => ctx.purse.cards.list(wired));

  expect({ forgot: forgot.kind, again: again.kind, listed }).toStrictEqual({
    forgot: 'done',
    again: 'refused',
    listed: [],
  });
});

test('it cuts every kept value after a restart, and opens a locked one with a tap', async () => {
  const ctx = await setupTest();
  const key = await createLockKey();
  const locked = await lockValue('4000001234567899', key);

  const head = await ctx.host.host.writePorts(async (wired) => {
    await ctx.account.add(wired, { value: 'token-turnip-1', label: 'post' });

    return ctx.purse.cards.add(wired, { value: locked, label: 'the card' });
  });

  const next = ctx.build();

  const restarted = await ctx.host.restart(next.features, [next.service]);

  const cut = await waitFor(() => {
    const text = next.service.scrubText('token-turnip-1');

    invariant(text !== 'token-turnip-1', 'the kept values are not read yet');

    return text;
  });

  const held = await restarted
    .capability()
    .actUnchecked('purse.pay', { card: head.ref, tab: 't1', total: 4 });

  const actionID = 'actionID' in held ? (held.actionID ?? '') : '';

  await next.service.answerWithTap({ actionID, ref: head.ref, key }, () => Promise.resolve(true));

  await waitFor(() => {
    expect(ctx.browser.typed).toStrictEqual([{ control: 'E4', value: '4000001234567899' }]);
  });

  expect(cut).toBe('[secret removed]');
});

test('it cuts an ended sign-in at once, then tells the provider and erases it', async () => {
  const ctx = await setupTest();

  const head = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.add(wired, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  const isEnded = await ctx.host.host.writePorts((wired) => ctx.signIn.end(wired, head.ref));

  const used = ctx.signIn.fetch(head.ref, 'https://mail.test/inbox');

  await expect(used).rejects.toThrow(SecretRefusedError);

  const toldBefore = ctx.provider.told;

  await ctx.host.runWorker('secrets.end-secrets');
  await ctx.host.runWorker('secrets.end-secrets');

  const again = await ctx.host.host.writePorts((wired) => ctx.signIn.end(wired, head.ref));

  expect({ isEnded, toldBefore, told: ctx.provider.told, again }).toStrictEqual({
    isEnded: true,
    toldBefore: 0,
    told: 1,
    again: false,
  });
});

test('it goes on ending a sign-in after nixie died while the provider was told', async () => {
  const ctx = await setupTest();

  const head = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.add(wired, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  await ctx.host.host.writePorts((wired) => ctx.signIn.end(wired, head.ref));

  const reached = Promise.withResolvers<void>();

  ctx.provider.answer = () => {
    reached.resolve();

    return new Promise(() => {});
  };

  void ctx.host.runWorker('secrets.end-secrets');

  await reached.promise;

  const next = ctx.build();

  const restarted = await ctx.host.restart(next.features, [next.service]);

  const used = next.signIn.fetch(head.ref, 'https://mail.test/inbox');

  await expect(used).rejects.toThrow(SecretRefusedError);

  ctx.provider.answer = () => Promise.resolve(new Response(''));

  await restarted.runWorker('secrets.end-secrets');
  await restarted.runWorker('secrets.end-secrets');

  expect(ctx.provider.told).toBe(2);
});

test('it erases an ended sign-in when the provider never answers', async () => {
  const ctx = await setupTest();

  const head = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.add(wired, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  await ctx.host.host.writePorts((wired) => ctx.signIn.end(wired, head.ref));

  const reached = Promise.withResolvers<void>();

  ctx.provider.answer = () => {
    reached.resolve();

    return new Promise(() => {});
  };

  const ending = ctx.host.runWorker('secrets.end-secrets');

  await reached.promise;

  ctx.host.clock.advance(30_000);

  await ending;

  const listed = await ctx.host.host.readPorts((wired) => ctx.signIn.list(wired));

  await ctx.host.runWorker('secrets.end-secrets');

  expect({ listed, told: ctx.provider.told }).toStrictEqual({ listed: [], told: 1 });
});
