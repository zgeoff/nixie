import { expect, test } from 'bun:test';
import { startTestLog } from '@heynixie/log/test-utils';
import type { PaymentCards } from '@heynixie/wallet';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { createSlot } from '../feature/create-slot';
import { serverPartDeclarations } from '../part/server-part-declarations';
import { bodyFieldReader } from '../server/body-field-reader';
import { createTestClient } from '../test-utils/create-test-client';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';
import type { ServerDeclarations } from '../types';
import { paymentCards } from './payment-cards';
import { walletFeature } from './wallet-feature';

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

test('it totals spending with the replacement provider and vault off', async () => {
  const ctx = setupTest();

  ctx.entries.push({
    account: 'k6w7c3n2q9',
    label: 'Studio supplies',
    group: 'Workshop',
    fingerprint: 'studio-card',
    isLocked: false,
  });

  const clock = createFakeClock({ startMs: Date.parse('2025-04-06T19:00:00Z') });

  const nixie = await startInProcessNixie({
    declarations: ctx.declarations,
    features: ['computer'],
    extraConfig: ['wallet: {}'],
    beforeStart: async (_files, seed) => {
      await seed.purchase('studio-card', clock);
    },
  });

  const api = await createTestClient(nixie);
  const spent = await api.client.wallet.spending({ month: '2025-04' });

  expect(spent.cards).toStrictEqual([
    { shortID: 'k6w7c3n2q9', label: 'Studio supplies', spent: '8.98' },
    { shortID: null, label: 'Forgotten cards', spent: '0.00' },
  ]);
});

test('it identifies a purchase with the replacement provider and vault off', async () => {
  const ctx = setupTest();

  ctx.entries.push({
    account: 'k6w7c3n2q9',
    label: 'Studio supplies',
    group: 'Workshop',
    fingerprint: 'studio-card',
    isLocked: false,
  });

  const clock = createFakeClock({ startMs: Date.parse('2025-04-06T19:00:00Z') });

  const nixie = await startInProcessNixie({
    declarations: ctx.declarations,
    features: ['computer'],
    extraConfig: ['wallet: {}'],
    beforeStart: async (_files, seed) => {
      await seed.purchase('studio-card', clock);
    },
  });

  const api = await createTestClient(nixie);
  const purchases = await api.client.wallet.purchases({ before: null });

  expect(purchases.purchases.map((purchase) => purchase.card)).toStrictEqual(['k6w7c3n2q9']);
});

test('it shows a payment approval from the replacement provider with vault off', async () => {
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
    beforeStart: async (_files, seed) => {
      proposalID = await seed.paymentProposal('k6w7c3n2q9');
    },
  });

  const api = await createTestClient(nixie);
  const approval = await api.client.approvals.readProposals({ proposalIDs: [proposalID] });

  expect(approval.proposals[0]?.body?.fields?.['label']).toBe('Studio supplies');
});

test('it rejects a stale stored payment when only vault is on', async () => {
  let proposalID = '';

  const nixie = await startInProcessNixie({
    features: ['computer'],
    extraConfig: ['vault: {}'],
    beforeStart: async (_files, seed) => {
      proposalID = await seed.paymentProposal('k6w7c3n2q9');
    },
  });

  const api = await createTestClient(nixie);
  const approval = await api.client.approvals.readProposals({ proposalIDs: [proposalID] });

  const [item] = approval.proposals;
  const proposal = item?.proposal;

  invariant(proposal);

  const answer = api.client.approvals.answerProposal({
    proposalID: proposal.proposalID,
    actionHash: proposal.actionHash,
    choice: 'decline',
    clientActionID: crypto.randomUUID(),
  });

  await Promise.allSettled([answer]);

  expect(answer).rejects.toMatchObject({ code: 'CONFLICT' });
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
    walletFeature.connect?.(() => {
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
    walletFeature.connect?.(() => [paymentCards.provide(cards)]) ?? [],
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
