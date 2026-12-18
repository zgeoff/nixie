import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildStallFeature } from '../test-utils/build-stall-feature.ts';
import { createLockKey } from '../test-utils/create-lock-key.ts';
import { createStandInBrowser } from '../test-utils/create-stand-in-browser.ts';
import { lockValue } from '../use/lock-value.ts';
import { secret } from './secret.ts';
import { secrets } from './secrets.ts';

async function setupTest() {
  const browser = createStandInBrowser();

  browser.goTo('t1', { origin: 'https://shop.test', text: 'Paid with {E4}' });

  const sent: string[] = [];

  const build = () => {
    const stall = buildStallFeature();
    const kiosk = buildStallFeature('kiosk');

    const kit = defineFeature<object>()({
      name: 'post',
      subjects: {},
      migrations: [],
      uses: {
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
        fetch: (_url, init) => {
          const auth = new Headers(init.headers).get('authorization') ?? '';

          sent.push(auth);

          return Promise.resolve(new Response(`You sent ${auth}`));
        },
        connect: () => Promise.reject(new Error('the test opens no socket')),
      },
      openBrowser: browser.openBrowser,
    });

    return {
      stall,
      kiosk,
      account: kit.uses.account,
      service,
      features: [stall.feature, kiosk.feature, kit.feature({ operations: {} })],
    };
  };

  const first = build();

  const host = await startTestHost({ features: first.features, services: [first.service] });

  return { ...first, host, build, browser, sent };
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
    ctx.stall.cards.add(wired, { value: '4000001234567899', label: 'the card' }),
  );

  const paid = await ctx.host
    .capability()
    .actUnchecked('kiosk.pay', { card: head.ref, tab: 't1' }, { waitForOutcomeMs: 1000 });

  const listed = await ctx.host.host.readPorts((wired) => ctx.kiosk.cards.list(wired));

  expect({ listed, typed: ctx.browser.typed }).toStrictEqual({ listed: [], typed: [] });
  expect(paid).toMatchObject({ outcome: { kind: 'failed', reason: 'kiosk has no such card' } });
});

test('it cuts every kept value after a restart, and opens a locked one with a tap', async () => {
  const ctx = await setupTest();
  const key = await createLockKey();
  const locked = await lockValue('4000001234567899', key);

  const head = await ctx.host.host.writePorts(async (wired) => {
    await ctx.account.add(wired, { value: 'token-turnip-1', label: 'post' });

    return ctx.stall.cards.add(wired, { value: locked, label: 'the card' });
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
    .actUnchecked('stall.pay', { card: head.ref, tab: 't1' });

  const actionID = 'actionID' in held ? (held.actionID ?? '') : '';

  await next.service.answerWithTap({ actionID, ref: head.ref, key }, () => Promise.resolve(true));

  await waitFor(() => {
    expect(ctx.browser.typed).toStrictEqual([{ control: 'E4', value: '4000001234567899' }]);
  });

  expect(cut).toBe('[secret removed]');
});
