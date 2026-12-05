import { expect, test } from 'bun:test';
import { buildTestClient, createTestAuthenticator } from '@heynixie/api/test-utils';
import { chargeBudgetsInTransaction } from '@heynixie/budgets';
import { systemClock } from '@heynixie/clock';
import { withWriteTransaction } from '@heynixie/log/records';
import { featureBudgets } from '@heynixie/policy/budget';
import { readEntryFacts } from '@heynixie/vault/test-utils';
import { createCardBudgets } from '@heynixie/wallet';
import { seedPurchase } from '@heynixie/wallet/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { readDeploymentConfig } from '../deployment/read-deployment-config';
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
    currency: 'AUD',
    secret: { number: '4929111122223333', expiry: '12/31', code: '58173' },
    frameOrigins: [],
  };

  return {
    client,
    sign,
    card,
    registerPasskey: async () => {
      const issued = await runHostCommand(first.configPath, ['passkey-code']);

      const code = issued.stdout.split('\n')[0] ?? '';

      const registration = await client.passkeys.registrationOptions({ code });
      const response = await authenticator.register(registration.options, { origin });

      await client.passkeys.register({ clientActionID: crypto.randomUUID(), response });
    },
    addCard: async (fields: Omit<typeof card, 'kind'> & { readonly monthlyBudget?: string }) => {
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

    // Stops nixie, then writes a lift's charge of 12 US dollars to the card's budget, the purchase
    // that the lift paid and a purchase of 20.50 US dollars that the user approved, and starts
    // nixie again. No tool writes a purchase until the wallet pays.
    seed: {
      cardSpend: async (account: string) => {
        running.nixie.signalStop();

        await running.nixie.waitForExit();

        const deployment = await readDeploymentConfig(running.nixie.configPath);

        const data = await startDataLog({
          dataDir: running.nixie.dataDir,
          deploymentKey: running.nixie.deploymentKey,
          clock: systemClock,
        });

        const cardBudgets = createCardBudgets(data.writer.db);

        await cardBudgets.refresh();

        featureBudgets.add('wallet', cardBudgets.source);

        try {
          const budgets = {
            log: data.context.log,
            clock: systemClock,
            zone: deployment.config.time.default_zone,
            definitions: data.context.definitions,
            builtIn: () => [],
          };

          const charged = await withWriteTransaction(data.writer, (tx) =>
            chargeBudgetsInTransaction(tx, budgets, {
              budgetIDs: [`card-${account}`],
              amountMicros: 12_000_000,
              for: { kind: 'action', id: 'action-lk7m2x9c4b' },
            }),
          );

          invariant('chargeIDs' in charged, 'the card budget has room for the seeded charge');

          const facts = await readEntryFacts(data.writer.db, account);

          invariant(typeof facts?.fingerprint === 'string', 'the card entry keeps its fingerprint');

          await seedPurchase(data.context, {
            purchase: 'lk7m2x9c4b',
            approval: 'lift',
            card: facts.fingerprint,
            chargedMicros: 12_000_000,
          });

          await seedPurchase(data.context, {
            purchase: 'ap5r8t1w6q',
            item: 'one year of a seed catalogue',
            approval: 'approval-ap5r8t1w6q',
            card: facts.fingerprint,
            chargedMicros: 20_500_000,
          });
        } finally {
          featureBudgets.remove('wallet', cardBudgets.source);

          await data.writer.stop();
        }

        const again = running.nixie.startAgain();

        running.api = await createTestClient(again, { token: api.token });

        running.nixie = again;
      },
    },
  };
}

test('it seals an added card, budgets it at 65 US dollars a month and shows it to wallet.read', async () => {
  const ctx = await setupTest(['vault: {}', 'wallet: {}']);

  await ctx.registerPasskey();

  const added = await ctx.addCard(ctx.card);
  const read = await ctx.callTool('wallet.read', {});
  const listed = await ctx.client.vault.list({});

  expect({
    clearNumber: await ctx.readClearPlaces(ctx.card.secret.number),
    clearCode: await ctx.readClearPlaces(ctx.card.secret.code),
    card: listed.entries.map((entry) => [entry.kind, entry.monthlyBudget, entry.currency]),
    read,
  }).toStrictEqual({
    clearNumber: [],
    clearCode: [],
    card: [['card', '65.00', 'AUD']],
    read: {
      cards: [
        {
          card: added.account,
          label: ctx.card.label,
          group: 'default',
          isLocked: false,
          month: {
            liftBudget: '65.00 USD',
            liftSpent: '0.00 USD',
            left: '65.00 USD',
            approvedSpent: '0.00 USD',
          },
        },
      ],
      lifts: [],
      purchases: [],
      subscriptions: [],
      next: null,
    },
  });
});

test('it lists the budget of an added card for the rule parser and gives a changed limit to wallet.read', async () => {
  const ctx = await setupTest(['vault: {}', 'wallet: {}']);

  await ctx.registerPasskey();

  const added = await ctx.addCard({ ...ctx.card, monthlyBudget: '20.00' });

  const fields = { account: added.account, monthlyBudget: '30.50' };

  await ctx.client.vault.update({
    ...fields,
    passkey: await ctx.sign({ kind: 'vault_write', request: { op: 'update', fields } }),
  });

  const read = await ctx.callTool('wallet.read', {});

  const budgets = featureBudgets.list().map((budget) => [budget.id, budget.limitMicros]);

  expect({
    budgets,
    cards: read?.['cards'],
  }).toMatchObject({
    budgets: [[`card-${added.account}`, 30_500_000]],
    cards: [{ month: { liftBudget: '30.50 USD' } }],
  });
});

test('it refuses a card with a monthly budget that is no amount above 0', async () => {
  const ctx = await setupTest(['vault: {}', 'wallet: {}']);

  await ctx.registerPasskey();

  const added = ctx.addCard({ ...ctx.card, monthlyBudget: '0' });

  await Promise.allSettled([added]);

  expect(added).rejects.toMatchObject({ code: 'BAD_BUDGET' });
});

test('it refuses a card entry with WALLET_OFF where there is no wallet section', async () => {
  const ctx = await setupTest(['vault: {}']);

  await ctx.registerPasskey();

  const added = ctx.addCard(ctx.card);

  await Promise.allSettled([added]);

  expect(added).rejects.toMatchObject({ code: 'WALLET_OFF' });
});

test('it takes a mandate whose lift names the budget of a card, and refuses one for a card that never was', async () => {
  const ctx = await setupTest(['vault: {}', 'wallet: {}']);

  await ctx.registerPasskey();

  const added = await ctx.addCard(ctx.card);

  const rule = (budget: string) =>
    ctx.client.rules.proposeMandate({
      title: 'Pay small amounts with the travel card',
      rules: [
        {
          outcome: 'allow',
          tools: ['shop.order'],
          lift: { perAction: 10, budget },
        },
      ],
      clientActionID: crypto.randomUUID(),
    });

  const unknown = rule('card-nosuchcard');

  await Promise.allSettled([unknown]);

  expect(unknown).rejects.toMatchObject({ code: 'INVALID' });

  const known = await rule(`card-${added.account}`);

  expect(known.mandateID).toStrictEqual(expect.any(String));
});

test('it shows wallet.read what lifts and approvals spent on a card, and the lift of an approved mandate that names its budget', async () => {
  const ctx = await setupTest(['vault: {}', 'wallet: {}']);

  await ctx.registerPasskey();

  const added = await ctx.addCard(ctx.card);

  const proposed = await ctx.client.rules.proposeMandate({
    title: 'Pay small amounts with the travel card',
    rules: [
      {
        outcome: 'allow',
        tools: ['shop.order'],
        destinations: ['fonts.example.com'],
        lift: { perAction: 10, budget: `card-${added.account}` },
      },
    ],
    clientActionID: crypto.randomUUID(),
  });

  const listed = await ctx.client.approvals.readProposals({
    proposalIDs: [proposed.proposalID],
  });

  const [item] = listed.proposals;

  invariant(item, 'the proposal is listed');

  await ctx.client.approvals.answerProposal({
    proposalID: proposed.proposalID,
    actionHash: item.proposal.actionHash,
    choice: 'approve',
    clientActionID: crypto.randomUUID(),
  });

  await ctx.seed.cardSpend(added.account);

  const read = await ctx.callTool('wallet.read', {});

  expect(read).toStrictEqual({
    cards: [
      {
        card: added.account,
        label: ctx.card.label,
        group: 'default',
        isLocked: false,
        month: {
          liftBudget: '65.00 USD',
          liftSpent: '12.00 USD',
          left: '53.00 USD',
          approvedSpent: '20.50 USD',
        },
      },
    ],
    lifts: [{ card: added.account, merchants: ['fonts.example.com'], perAction: '10.00 USD' }],
    purchases: [
      {
        purchase: 'ap5r8t1w6q',
        at: expect.any(String),
        merchant: 'fonts.example.com',
        amount: '8.00 EUR',
        charged: '20.50 USD',
        item: 'one year of a seed catalogue',
        approval: 'owner',
        repeats: null,
      },
      {
        purchase: 'lk7m2x9c4b',
        at: expect.any(String),
        merchant: 'fonts.example.com',
        amount: '8.00 EUR',
        charged: '12.00 USD',
        item: 'one font licence',
        approval: 'lift',
        repeats: null,
      },
    ],
    subscriptions: [],
    next: null,
  });
});

test('it drops the budget of a forgotten card, so no lift names it', async () => {
  const ctx = await setupTest(['vault: {}', 'wallet: {}']);

  await ctx.registerPasskey();

  const added = await ctx.addCard(ctx.card);

  await ctx.client.vault.forget({
    account: added.account,
    passkey: await ctx.sign({
      kind: 'vault_write',
      request: { op: 'forget', account: added.account },
    }),
  });

  const read = await ctx.callTool('wallet.read', {});

  expect({ budgets: featureBudgets.list(), cards: read?.['cards'] }).toStrictEqual({
    budgets: [],
    cards: [],
  });
});

test('it refuses a mandate whose lift names a card budget while the wallet is off', async () => {
  const ctx = await setupTest(['vault: {}']);

  await ctx.registerPasskey();

  const proposed = ctx.client.rules.proposeMandate({
    title: 'Pay small amounts with the travel card',
    rules: [
      {
        outcome: 'allow',
        tools: ['shop.order'],
        lift: { perAction: 10, budget: 'card-nosuchcard' },
      },
    ],
    clientActionID: crypto.randomUUID(),
  });

  await Promise.allSettled([proposed]);

  expect(proposed).rejects.toMatchObject({ code: 'INVALID' });
});
