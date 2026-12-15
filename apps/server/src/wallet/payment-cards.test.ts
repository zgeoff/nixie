import { expect, test } from 'bun:test';
import { systemClock } from '@heynixie/clock';
import { withWriteTransaction } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { writeActionProposal } from '@heynixie/policy/action';
import type { PaymentCards } from '@heynixie/wallet';
import { seedPurchase } from '@heynixie/wallet/test-utils';
import invariant from 'tiny-invariant';
import { createSlot } from '../feature/create-slot';
import { serverProviders } from '../feature/server-providers';
import { serverPartDeclarations } from '../part/server-part-declarations';
import { bodyFieldReader } from '../server/body-field-reader';
import { createTestClient } from '../test-utils/create-test-client';
import { startDataLog } from '../test-utils/start-data-log';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';
import type { ServerDeclarations } from '../types';
import { paymentCards } from './payment-cards';

function setupTest() {
  const bindings: boolean[] = [];
  const entries: Awaited<ReturnType<PaymentCards['readEntries']>>[number][] = [];

  const cards: PaymentCards = {
    bindCards: (enabled) => {
      bindings.push(enabled);
    },
    readEntries: () => Promise.resolve(entries),
    probeCardChanged: () => Promise.resolve(false),
    readCardSummary: (_log, account) => {
      const card = entries.find((entry) => entry.account === account);
      const summary = card === undefined ? null : { ...card, isForgotten: false };

      return Promise.resolve(summary);
    },
    readEntryFacts: () => Promise.resolve(null),
    holdTap: (_id, run) => run(),
    fillCard: () => Promise.resolve({ kind: 'not_found' }),
    readScrubber: () => Promise.reject(new Error('unexpected fill')),
    writeFillFailure: () => Promise.reject(new Error('unexpected failure')),
  };

  const state = serverPartDeclarations.find((part) => part.name === 'state');

  invariant(state);

  const declarations: ServerDeclarations = [
    { ...state, offers: [paymentCards.from<unknown>(() => cards)] },
    ...serverPartDeclarations.filter((part) => part !== state),
  ];

  return { bindings, entries, declarations, cards };
}

test('it shows spending, purchases and an approval from a replacement provider without starting vault', async () => {
  const ctx = setupTest();

  ctx.entries.push({
    account: 'k6w7c3n2q9',
    label: 'Studio supplies',
    group: 'Workshop',
    fingerprint: 'studio-card',
    isLocked: false,
  });

  let proposalID = '';

  const nixie = await startInProcessNixie({
    declarations: ctx.declarations,
    features: ['computer'],
    extraConfig: ['wallet: {}'],
    beforeStart: async (files) => {
      const data = await startDataLog({ ...files, clock: systemClock });

      try {
        await seedPurchase(data.context, { card: 'studio-card' });

        proposalID = await withWriteTransaction(data.writer, (tx) =>
          writeActionProposal(tx, data.context, {
            definitions: data.context.definitions(),
            thread: 'conversation',
            callSequence: 1,
            tool: 'wallet.pay',
            effects: ['spend'],
            cause: 'always_ask',
            input: {
              tab: 'page',
              submit: 'buy',
              item: 'glaze',
              amount: { value: '3.00', currency: 'USD' },
            },
            expectWindow: {
              account: 'k6w7c3n2q9',
              origin: 'https://market.example.test',
              total: '3.00 USD',
            },
            destinations: [],
          }),
        );
      } finally {
        await data.writer.stop();
      }
    },
  });

  const api = await createTestClient(nixie);

  const spending = await api.client.wallet.spending({
    month: new Date().toISOString().slice(0, 7),
  });

  const purchases = await api.client.wallet.purchases({ before: null });
  const approval = await api.client.approvals.readProposals({ proposalIDs: [proposalID] });

  expect({
    spending: spending.cards,
    accounts: purchases.purchases.map((purchase) => purchase.card),
    label: approval.proposals[0]?.body?.fields?.['label'],
  }).toStrictEqual({
    spending: [
      { shortID: 'k6w7c3n2q9', label: 'Studio supplies', spent: '8.98' },
      { shortID: null, label: 'Forgotten cards', spent: '0.00' },
    ],
    accounts: ['k6w7c3n2q9'],
    label: 'Studio supplies',
  });
});

test('it unbinds the replacement provider if startup fails after the actions start', async () => {
  const ctx = setupTest();
  const metrics = createSlot<string>();

  const declarations: ServerDeclarations = [
    ...ctx.declarations.filter((part) => part.name !== 'ready'),
    {
      name: 'ready',
      needs: ['actions'],
      offers: [metrics.from<void>(() => 'ready')],
      start: () => Promise.reject<void>(new Error('cannot open metrics')),
    },
  ];

  const nixie = await startInProcessNixie({
    declarations,
    features: ['computer'],
    extraConfig: ['wallet: {}'],
  });

  const exitCode = await nixie.exited;

  expect(exitCode).toBe(1);
  expect(ctx.bindings).toStrictEqual([true, false]);
});

test('it ignores an unrelated approval before the card provider starts', async () => {
  const started = await startTestLog();

  const [reader] = bodyFieldReader.collect(
    serverProviders.wallet.connect?.(() => {
      throw new Error('provider has not started');
    }) ?? [],
  );

  invariant(reader);

  const fields = await reader(
    started.log,
    { tool: 'other.send', thread: null, input: {}, callSequence: 1 },
    'UTC',
  );

  expect(fields).toStrictEqual({ status: 'none' });
});

test('it reads a card summary with the approval reader’s log and account', async () => {
  const ctx = setupTest();

  const started = await startTestLog();

  const seen: { sameLog: boolean; account: string }[] = [];

  const cards: PaymentCards = {
    ...ctx.cards,
    readCardSummary: (log, account) => {
      seen.push({ sameLog: log === started.log, account });

      return Promise.resolve(null);
    },
  };

  const [reader] = bodyFieldReader.collect(
    serverProviders.wallet.connect?.(() => [paymentCards.provide(cards)]) ?? [],
  );

  invariant(reader);

  await reader(
    started.log,
    {
      tool: 'wallet.pay',
      thread: null,
      callSequence: 2,
      input: {
        tab: 'page',
        submit: 'buy',
        item: 'ink',
        amount: { value: '4.00', currency: 'USD' },
      },
      expectWindow: {
        account: 'p3t9r7d5sx',
        origin: 'https://market.example.test',
        total: '4.00 USD',
      },
    },
    'UTC',
  );

  expect(seen).toStrictEqual([{ sameLog: true, account: 'p3t9r7d5sx' }]);
});
