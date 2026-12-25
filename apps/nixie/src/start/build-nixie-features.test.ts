import { expect, expectTypeOf, test } from 'bun:test';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { createDevices } from '@heynixie/devices';
import type { VaultOptions } from '@heynixie/vault';
import { waitFor } from '@zgeoff/testing';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { listSessionKinds } from './list-session-kinds.ts';
import { buildMockActors } from './test-utils/build-mock-actors.ts';
import { startNotifiedNixie } from './test-utils/start-notified-nixie.ts';

async function setupTest() {
  const testHost = await startAssistantTestHost();

  const nixie = testHost.nixie;

  const conversation = nixie.host.capability(nixie.actors.assistant, ['rules.propose-mandate'], {
    cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
  });

  return {
    proposeMandate: (until: number) =>
      conversation.act('rules.propose-mandate', {
        title: 'Garden notes',
        rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
        until,
      }),
  };
}

test('it refuses a mandate the conversation proposes past 24 hours', async () => {
  const ctx = await setupTest();
  const proposed = await ctx.proposeMandate(Date.parse('2100-01-01T00:00:00Z'));

  expect(proposed).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      code: 'expires_beyond_max',
      message: expect.stringContaining('at most 24 hours'),
    },
  });
});

test('it gives the vault no passkey reads of devices until devices is given the hooks of the vault', () => {
  type PasskeyReads = Pick<VaultOptions, 'isPasskeyLive' | 'hasPasskeyEnded'>;

  const plan = {
    sessionKinds: listSessionKinds(buildMockActors(), false),
    origin: 'https://nixie.example',
    transport: 'http',
  };

  const alone = createDevices(plan);

  const connected = createDevices({
    ...plan,
    passkeyHooks: {
      onAdded: () => Promise.resolve(),
      onEnd: () => Promise.resolve(),
      readNeeds: () => Promise.resolve([]),
    },
  });

  expectTypeOf(alone).not.toExtend<PasskeyReads>();
  expectTypeOf(connected).toExtend<PasskeyReads>();
});

test('it tells a browser of a waiting card, unasked, once no page was on screen for 2 minutes', async () => {
  const notified = await startNotifiedNixie();
  const phone = await notified.addBrowser('Potting shed phone');

  const shownAtMs = notified.clock.now();

  notified.page.shownAtMs = shownAtMs;

  await notified.raiseCard();

  notified.clock.advance(90_000);

  await notified.passUntil(() => phone.listReceived().length > 0);

  const waitedMs = (notified.posted[0]?.atMs ?? 0) - shownAtMs;

  expect([phone.listReceived(), waitedMs >= 120_000]).toStrictEqual([
    [
      {
        text: 'nixie has 1 thing for you.',
        link: 'https://nixie.example/approvals',
        isLoud: true,
      },
    ],
    true,
  ]);
});

test('it sends nothing to a browser that signed out', async () => {
  const notified = await startNotifiedNixie();
  const laptop = await notified.addBrowser('Seed ledger laptop');
  const phone = await notified.addBrowser('Potting shed phone');
  const signedOut = await laptop.you.act('devices.sign-out', {});

  await notified.raiseCard();
  await notified.passUntil(() => phone.listReceived().length > 0);

  expect([signedOut.kind, laptop.listReceived()]).toStrictEqual(['done', []]);
});

test('it asks the rules before the network it was given sees a push', async () => {
  const notified = await startNotifiedNixie();

  await notified.addBrowser('Potting shed phone');

  const written = await notified.nixie.you.act('rules.change', {
    kind: 'write',
    body: { name: 'no pushes', ruling: 'deny', effects: ['notifications.push'] },
  });

  await notified.raiseCard();

  await waitFor(
    async () => {
      notified.clock.advance(5000);

      const activity = await notified.nixie.you.act('kernel.activity', { newestFirst: true });

      expect(activity).toMatchObject({
        kind: 'done',
        value: {
          records: expect.arrayContaining([
            expect.objectContaining({ operation: 'notifications.push', result: 'denied' }),
          ]),
        },
      });
    },
    { intervalMs: 100 },
  );

  expect([written.kind, notified.posted]).toStrictEqual(['done', []]);
});
