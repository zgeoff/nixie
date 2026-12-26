import { expect, onTestFinished, test } from 'bun:test';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ImportRecord } from '@heynixie/events/import';
import { listOwnerSchemas } from '@heynixie/kernel';
import { createTestIDs } from '@heynixie/kernel/test-utils';
import { createTestStore } from '@heynixie/storage/test-utils';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { createNoFiles, createV1TestSource } from '@heynixie/v1-import/test-utils';
import { readStagedWallet } from './read-staged-wallet.ts';
import { buildV1WalletContents } from './test-utils/build-v1-wallet-contents.ts';
import type { V1PurchaseFixture } from './test-utils/build-v1-wallet-contents.ts';
import { v1Wallet } from './v1-wallet.ts';

type ImportContent = ImportRecord['content'];

async function setupTest() {
  const store = await createTestStore(listOwnerSchemas([]));

  const ids = createTestIDs();

  const log = openEventLog({
    keyRing: openLocalKeyRing(ids.bytes(32)),
    ids,
    projections: [],
    inMemory: [],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  const target: StagedStore = {
    files: createNoFiles(),
    write: (work) => store.withWriteTransaction((tx) => work(tx, log)),
    read: (work) => store.withReadTransaction((tx) => work(tx, log)),
    eventIDOf: (sequence) => `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    fingerprint: () => '',
    actors: { ownerID: 'person', assistantID: 'assistant', systemID: 'system/history' },
  };

  return {
    target,
    importer: v1Wallet(),

    // A v1 whose vault holds the cards given, and whose history is staged, with the records of the
    // forgotten purchases erased.
    openSource: async (
      purchases: readonly V1PurchaseFixture[],
      given: {
        readonly cards?: readonly string[];
        readonly forgotten?: readonly string[];

        // purchases whose key v1 lost, with no forget behind it
        readonly lost?: readonly string[];

        // purchases whose record says something else than what was bought
        readonly damaged?: readonly string[];
        readonly extraSQL?: readonly string[];
      } = {},
    ) => {
      const contents = buildV1WalletContents(purchases, 1);

      const erased = new Map<string, ImportContent>([
        ...(given.forgotten ?? []).map((id) => [id, { kind: 'erased', erasedAtMs: 1 }] as const),
        ...(given.lost ?? []).map((id) => [id, { kind: 'erased', erasedAtMs: null }] as const),
        ...(given.damaged ?? []).map((id) => [id, { kind: 'present', payload: {} }] as const),
      ]);

      const created = createV1TestSource({
        records: [...contents.sealed.map((one) => one.record), ...contents.records].toSorted(
          (left, right) => left.sequence - right.sequence,
        ),
        extraSQL: [
          'create table vault_entries (entry_id text, kind text, fingerprint text, state text, updated_sequence integer) strict',
          ...(given.cards ?? []),
          ...contents.extraSQL,
          ...(given.extraSQL ?? []),
        ],
      });

      onTestFinished(() => {
        created.close();
      });

      await target.write((tx, opened) =>
        importEvents(
          tx,
          opened,
          contents.sealed.map((one, index) => ({
            eventID: target.eventIDOf(one.record.sequence),
            atMs: one.record.recordedAtMs,
            actorID: 'system/history',
            kind: 'history.kept',
            subject: { type: 'history.record', id: String(one.record.sequence) },
            content: erased.get(purchases[index]?.purchase ?? '') ?? {
              kind: 'present',
              payload: { fields: { item: purchases[index]?.item ?? '' } },
            },
          })),
        ),
      );

      return created.source;
    },
  };
}

test('it brings over what each purchase bought, its amounts, its card and what became of it', async () => {
  const ctx = await setupTest();

  const source = await ctx.openSource(
    [
      {
        purchase: 'p7k2m9x4qd',
        item: 'Two trays of seedlings',
        merchant: 'shop.example',
        atMs: 1000,
        card: 'print-1',
        currency: 'EUR',
        amountMicros: 12_500_000,
        pageTotalMicros: 12_500_000,
        chargedMicros: 14_040_000,
        rate: '1.09 on 2026-12-04',
        allowedBy: 'approval',
        repeats: 'monthly',
        cancelledAtMs: 9000,
      },
      {
        purchase: 'p8k2m9x4qd',
        item: 'A trowel',
        merchant: 'tools.example',
        atMs: 2000,
        card: 'print-2',
        status: 'not_charged',
        allowedBy: 'lift',
        task: 'waterrun1',
      },
    ],
    { cards: ["insert into vault_entries values ('entry-1', 'card', 'print-1', 'ready', 4)"] },
  );

  const refusals = await ctx.importer.check(source);
  const report = await ctx.importer.run(source, ctx.target);
  const mismatches = await ctx.importer.verify(source, ctx.target);
  const staged = await readStagedWallet(ctx.target);

  expect({ refusals, report, mismatches }).toStrictEqual({
    refusals: [],
    mismatches: [],
    report: {
      counts: { 'wallet.purchases': 2, 'wallet.forgotten': 0, 'wallet.lost': 0 },
      accounted: {
        wallet_purchases: {
          kind: 'rows',
          imported: 2,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
      },
      excluded: [],
      unseen: [],
    },
  });

  expect(staged).toStrictEqual([
    {
      kind: 'wallet.item-kept',
      subjectID: 'p7k2m9x4qd',
      atMs: 1000,
      clear: {},
      payload: { item: 'Two trays of seedlings' },
    },
    {
      kind: 'wallet.purchased',
      subjectID: 'p7k2m9x4qd',
      atMs: 1000,
      clear: {
        actionID: 'action-p7k2m9x4qd',
        threadID: 'conversation',
        itemID: 'p7k2m9x4qd',
        purchasedAtMs: 1000,
        amountMicros: 12_500_000,
        currency: 'EUR',
        pageTotalMicros: 12_500_000,
        chargedMicros: 14_040_000,
        rate: { dollars: '1.09', date: '2026-12-04' },
        shop: 'shop.example',
        cardID: 'entry-1',
        status: 'paid',
        allowedBy: 'approval',
        repeats: 'monthly',
      },
      payload: {},
    },
    {
      kind: 'wallet.cancelled',
      subjectID: 'p7k2m9x4qd',
      atMs: 9000,
      clear: {},
      payload: {},
    },
    {
      kind: 'wallet.item-kept',
      subjectID: 'p8k2m9x4qd',
      atMs: 2000,
      clear: {},
      payload: { item: 'A trowel' },
    },
    {
      kind: 'wallet.purchased',
      subjectID: 'p8k2m9x4qd',
      atMs: 2000,
      clear: {
        actionID: 'action-p8k2m9x4qd',
        threadID: 'tasks/waterrun1',
        itemID: 'p8k2m9x4qd',
        purchasedAtMs: 2000,
        amountMicros: 8_000_000,
        currency: 'USD',
        pageTotalMicros: null,
        chargedMicros: null,
        rate: null,
        shop: 'tools.example',
        cardID: 'forgotten-card',
        status: 'unconfirmed',
        allowedBy: 'rule',
        repeats: null,
      },
      payload: {},
    },
    {
      kind: 'wallet.not-charged',
      subjectID: 'p8k2m9x4qd',
      atMs: 3000,
      clear: {},
      payload: {},
    },
  ]);
});

test('it keeps the amounts of a purchase that v1 forgot, and not what it bought', async () => {
  const ctx = await setupTest();

  const source = await ctx.openSource(
    [
      {
        purchase: 'p7k2m9x4qd',
        item: 'Two trays of seedlings',
        merchant: 'shop.example',
        atMs: 1000,
        card: 'print-1',
      },
      {
        purchase: 'p8k2m9x4qd',
        item: '[forgotten]',
        merchant: 'shop.example',
        atMs: 2000,
        card: 'print-1',
      },
    ],
    { forgotten: ['p7k2m9x4qd'] },
  );

  const report = await ctx.importer.run(source, ctx.target);
  const mismatches = await ctx.importer.verify(source, ctx.target);
  const staged = await readStagedWallet(ctx.target);

  expect({
    counts: report.counts,
    unseen: report.unseen,
    mismatches,
    kept: staged.map((event) => [event.kind, event.payload]),
  }).toStrictEqual({
    counts: { 'wallet.purchases': 2, 'wallet.forgotten': 2, 'wallet.lost': 0 },
    unseen: [
      {
        what: 'what a forgotten purchase bought, in the old record of its payment',
        detail: expect.stringContaining('Forgetting the purchase again erases them.'),
      },
    ],
    mismatches: [],
    kept: [
      ['wallet.item-kept', null],
      ['wallet.purchased', {}],
      ['wallet.item-kept', null],
      ['wallet.purchased', {}],
    ],
  });
});

test('it counts a purchase whose item v1 lost apart from what you forgot', async () => {
  const ctx = await setupTest();

  const source = await ctx.openSource(
    [
      {
        purchase: 'p7k2m9x4qd',
        item: 'Two trays of seedlings',
        merchant: 'shop.example',
        atMs: 1000,
        card: 'print-1',
      },
    ],
    { lost: ['p7k2m9x4qd'] },
  );

  const report = await ctx.importer.run(source, ctx.target);

  expect(report.counts).toStrictEqual({
    'wallet.purchases': 1,
    'wallet.forgotten': 0,
    'wallet.lost': 1,
  });
});

test('it refuses, and writes nothing, when the record of a purchase says nothing of what was bought', async () => {
  const ctx = await setupTest();

  const source = await ctx.openSource(
    [
      {
        purchase: 'p7k2m9x4qd',
        item: 'Two trays of seedlings',
        merchant: 'shop.example',
        atMs: 1000,
        card: 'print-1',
      },
    ],
    { damaged: ['p7k2m9x4qd'] },
  );

  const report = await ctx.importer.run(source, ctx.target);
  const staged = await readStagedWallet(ctx.target);

  expect({ refusals: report.refusals, staged }).toStrictEqual({
    refusals: [
      { code: 'source-damaged', detail: expect.stringContaining("doesn't say what was bought") },
    ],
    staged: [],
  });
});

test('it gives a purchase the card that v1 still holds, when it was forgotten once and added again', async () => {
  const ctx = await setupTest();

  const source = await ctx.openSource(
    [
      {
        purchase: 'p7k2m9x4qd',
        item: 'Two trays of seedlings',
        merchant: 'shop.example',
        atMs: 1000,
        card: 'print-1',
      },
    ],
    {
      cards: [
        "insert into vault_entries values ('entry-old', 'card', 'print-1', 'forgotten', 9)",
        "insert into vault_entries values ('entry-new', 'card', 'print-1', 'ready', 4)",
      ],
    },
  );

  await ctx.importer.run(source, ctx.target);

  const staged = await readStagedWallet(ctx.target);

  expect(staged[1]?.clear).toMatchObject({ cardID: 'entry-new' });
});

test('it ties the records of a payment to what it bought, so a forget takes them too', async () => {
  const ctx = await setupTest();

  const source = await ctx.openSource(
    [
      {
        purchase: 'p7k2m9x4qd',
        item: 'Two trays of seedlings',
        merchant: 'shop.example',
        atMs: 1000,
        card: 'print-1',
      },
      {
        purchase: 'p8k2m9x4qd',
        item: 'A trowel',
        merchant: 'shop.example',
        atMs: 2000,
        card: 'print-1',
        status: 'not_charged',
      },
    ],
    { extraSQL: ["insert into actions values ('action-p7k2m9x4qd', 'done', 3, 1, 4)"] },
  );

  const references = await ctx.importer.historyReferences?.(source);

  const first = [{ role: 'copies', target: { type: 'wallet.item', id: 'p7k2m9x4qd' } }];
  const second = [{ role: 'copies', target: { type: 'wallet.item', id: 'p8k2m9x4qd' } }];

  expect(references).toStrictEqual(
    new Map([
      [1, first],
      [3, [...first, ...second]],
      [4, first],
    ]),
  );
});

test('it refuses a purchase with a value that v1 never writes', async () => {
  const ctx = await setupTest();

  const source = await ctx.openSource([
    {
      purchase: 'p7k2m9x4qd',
      item: 'Two trays of seedlings',
      merchant: 'shop.example',
      atMs: 1000,
      card: 'print-1',
      rate: 'plenty',
    },
  ]);

  const refusals = await ctx.importer.check(source);

  expect(refusals).toStrictEqual([
    { code: 'source-damaged', detail: expect.stringContaining('rate holds a value') },
  ]);
});
