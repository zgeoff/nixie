import { expect, test } from 'bun:test';
import { buildTestClient, createTestAuthenticator } from '@heynixie/api/test-utils';
import { systemClock } from '@heynixie/clock';
import { readEntryFacts } from '@heynixie/vault/test-utils';
import { seedPurchase } from '@heynixie/wallet/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTestClient } from '../test-utils/create-test-client';
import { runHostCommand } from '../test-utils/run-host-command';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startDataLog } from '../test-utils/start-data-log';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

async function setupTest(extraConfig: readonly string[]) {
  const origin = 'https://nixie.example.org';

  const first = await startInProcessNixie({ extraConfig });
  const api = await createTestClient(first);

  // the nixie that serves the tool calls, which a restart replaces
  const running = { nixie: first, api };
  const client = buildTestClient(api.url, api.token, origin);

  const authenticator = await createTestAuthenticator();

  const sign = async (binding: Parameters<typeof client.passkeys.challenge>[0]['for']) => {
    const issued = await client.passkeys.challenge({ for: binding });

    return authenticator.assert(issued.options, { origin });
  };

  const card = {
    kind: 'card' as const,
    label: 'travel card of the garden club',
    secret: { number: '4929111122223333', expiry: '12/31', code: '58173' },
  };

  return {
    client,
    sign,
    card,

    // the client of the nixie that runs now, which a restart replaces
    current: () => running.api.client,
    registerPasskey: async () => {
      const issued = await runHostCommand(first.configPath, ['passkey-code']);

      const code = issued.stdout.split('\n')[0] ?? '';

      const registration = await client.passkeys.registrationOptions({ code });
      const response = await authenticator.register(registration.options, { origin });

      await client.passkeys.register({ clientActionID: crypto.randomUUID(), response });
    },
    addCard: async (fields: Omit<typeof card, 'kind'>) => {
      const request = { ...fields, kind: 'card' as const };

      return client.vault.add({
        ...request,
        passkey: await sign({ kind: 'vault_write', request: { op: 'add', fields: request } }),
      });
    },
    callTool: async (name: string, input: Record<string, unknown>) => {
      running.nixie.guest.addReplies({ toolUse: { name, input } }, { text: 'Done.' });

      await sendClientMessage(running.api.client, { text: `Please run ${name}.` }, 'Done.');

      const result = running.nixie.toolResults.at(-1);

      invariant(result);

      return z
        .object({ structuredContent: z.record(z.string(), z.unknown()).optional() })
        .parse(JSON.parse(result.result)).structuredContent;
    },

    // each file of the data folder whose raw bytes hold the text, and the server's log when a line
    // of it does
    readClearPlaces: async (text: string) => {
      const files = await running.nixie.readDataFiles();

      const events = running.nixie.readLogEvents().map((event) => JSON.stringify(event));

      return [
        ...files.filter((file) => file.text.includes(text)).map((file) => file.name),
        ...(events.some((line) => line.includes(text)) ? ['server log'] : []),
      ];
    },

    // Stops nixie, then writes 2 purchases of the card: one that a rule allowed for 12 US dollars, and
    // one that the user approved for 20.50 US dollars, and starts nixie again. No tool writes a
    // purchase until the wallet pays.
    seed: {
      cardSpend: async (account: string) => {
        running.nixie.signalStop();

        await running.nixie.waitForExit();

        const data = await startDataLog({
          dataDir: running.nixie.dataDir,
          deploymentKey: running.nixie.deploymentKey,
          clock: systemClock,
        });

        try {
          const facts = await readEntryFacts(data.writer.db, account);

          invariant(typeof facts?.fingerprint === 'string', 'the card entry keeps its fingerprint');

          await seedPurchase(data.context, {
            purchase: 'lk7m2x9c4b',
            allowedBy: { kind: 'rule', rule: 'allow-spending', revision: 1 },
            card: facts.fingerprint,
            chargedMicros: 12_000_000,
          });

          await seedPurchase(data.context, {
            purchase: 'ap5r8t1w6q',
            item: 'one year of a seed catalogue',
            allowedBy: { kind: 'approval', approval: 'approval-ap5r8t1w6q' },
            card: facts.fingerprint,
            chargedMicros: 20_500_000,
          });

          await seedPurchase(data.context, {
            purchase: 'um4k7d2s9x',
            item: 'a payment the page never confirmed',
            status: 'unconfirmed',
            card: facts.fingerprint,
            chargedMicros: 3_000_000,
          });
        } finally {
          await data.writer.stop();
        }

        const again = running.nixie.startAgain();

        running.api = await createTestClient(again, { token: api.token });

        running.nixie = again;
      },
    },
  };
}

test('it seals an added card and shows it to wallet.read with nothing spent', async () => {
  const ctx = await setupTest(['vault: {}', 'wallet: {}']);

  await ctx.registerPasskey();

  const added = await ctx.addCard(ctx.card);
  const read = await ctx.callTool('wallet.read', {});
  const listed = await ctx.client.vault.list({});

  expect({
    clearNumber: await ctx.readClearPlaces(ctx.card.secret.number),
    clearCode: await ctx.readClearPlaces(ctx.card.secret.code),
    card: listed.entries.map((entry) => entry.kind),
    read,
  }).toStrictEqual({
    clearNumber: [],
    clearCode: [],
    card: ['card'],
    read: {
      cards: [
        {
          card: added.account,
          label: ctx.card.label,
          group: 'default',
          isLocked: false,
          spent: '0.00',
        },
      ],
      purchases: [],
      subscriptions: [],
      next: null,
    },
  });
});

test('it refuses a card entry with WALLET_OFF where there is no wallet section', async () => {
  const ctx = await setupTest(['vault: {}']);

  await ctx.registerPasskey();

  const added = ctx.addCard(ctx.card);

  await Promise.allSettled([added]);

  expect(added).rejects.toMatchObject({ code: 'WALLET_OFF' });
});

test('it shows what a rule and an approval spent, and the purchase nixie could not confirm, on the wallet page', async () => {
  const ctx = await setupTest(['vault: {}', 'wallet: {}']);

  await ctx.registerPasskey();

  const added = await ctx.addCard(ctx.card);

  await ctx.seed.cardSpend(added.account);

  const month = new Date().toISOString().slice(0, 7);

  const spending = await ctx.current().wallet.spending({ month });
  const page = await ctx.current().wallet.purchases({ before: null });

  expect({ spending, purchases: page.purchases.map((purchase) => purchase.shortID) }).toStrictEqual(
    {
      spending: {
        cards: [
          { shortID: added.account, label: ctx.card.label, spent: '35.50' },
          { shortID: null, label: 'Forgotten cards', spent: '0.00' },
        ],
        merchants: [{ merchant: 'fonts.example.com', spent: '35.50', purchases: 3 }],
        unpriced: 0,
      },
      purchases: ['um4k7d2s9x', 'ap5r8t1w6q', 'lk7m2x9c4b'],
    },
  );
});

test('it stops counting an unconfirmed purchase once the user marks it as never charged', async () => {
  const ctx = await setupTest(['vault: {}', 'wallet: {}']);

  await ctx.registerPasskey();

  const added = await ctx.addCard(ctx.card);

  await ctx.seed.cardSpend(added.account);
  await ctx.current().wallet.markNotCharged({ purchase: 'um4k7d2s9x' });

  const spending = await ctx
    .current()
    .wallet.spending({ month: new Date().toISOString().slice(0, 7) });

  expect(spending.cards[0]?.spent).toBe('32.50');
});

test('it refuses to mark a purchase that is not unconfirmed as never charged', async () => {
  const ctx = await setupTest(['vault: {}', 'wallet: {}']);

  await ctx.registerPasskey();

  const added = await ctx.addCard(ctx.card);

  await ctx.seed.cardSpend(added.account);

  const marked = ctx.current().wallet.markNotCharged({ purchase: 'lk7m2x9c4b' });

  await Promise.allSettled([marked]);

  expect(marked).rejects.toMatchObject({ code: 'NOT_UNCONFIRMED' });
});

test('it answers the wallet procedures with FEATURE_OFF while the wallet is off', async () => {
  const ctx = await setupTest(['vault: {}']);

  await ctx.registerPasskey();

  const spending = ctx.current().wallet.spending({ month: '2026-12' });

  await Promise.allSettled([spending]);

  expect(spending).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'wallet' } });
});
