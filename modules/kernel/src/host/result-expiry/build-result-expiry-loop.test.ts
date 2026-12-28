import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import {
  seedAlteredClear,
  seedDamagedClear,
  seedDamagedPayload,
} from '@heynixie/events/test-utils';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
import type { SubjectRef } from '../../core-tier/types.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import { readTestKernel } from '../../test-utils/read-test-kernel.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { ActionID } from '../../types.ts';

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: { log: { shortIDPrefix: 'shl', forget: 'plain' } },
    migrations: [],
  });

  const SHELF = z.object({ shelf: z.string() });

  const count = kit.operation({
    description: 'Counts the tools in the shed.',
    input: SHELF,
    output: z.object({ tools: z.string() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Count the tools.', fields: [] }),
    apply: (_tx, input) => Promise.resolve(done({ tools: `3 on ${input.shelf}` })),
  });

  const order = kit.operation({
    description: 'Orders a rake the shop refuses.',
    input: z.object({ refusal: z.string() }),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'service', id: 'test-shop' }],
      widensAccess: false,
      uses: [],
      price: 0,
    }),
    describe: () => ({ sentence: 'Order a rake.', fields: [] }),
    apply: (tx, input) => tx.send({ refusal: input.refusal }),
    send: {
      intent: z.object({ refusal: z.string() }),
      retry: { kind: 'with-key', windowMs: 60_000 },
      attempt: (intent) =>
        Promise.reject(new SendRefusedError(intent.refusal, { changed: 'nothing' })),
      record: () => Promise.resolve(),
    },
  });

  const shed = kit.feature({
    operations: { 'shed.count': count, 'shed.order': order },
    projections: [
      kit.projection({
        name: 'logs',
        version: 1,
        kinds: ['shed.log-written'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: (_db, event) => {
          SHELF.parse(event.clear);

          return Promise.resolve();
        },
      }),
    ],
  });

  const testHost = await startTestHost({
    features: [shed],
    resultsKeptMs: 31_536_000_000,
  });

  const owner = testHost.capability(['shed.count', 'shed.order', 'kernel.result', 'kernel.forget']);

  // Reads no envelope, so a damaged one stops nothing.
  const readPresentIDs = (kind: string) =>
    testHost.store.withReadTransaction(async (tx) => {
      const rows = await EVENTS_OWNER.toTables(tx)
        .selectFrom('events_log')
        .select('event_id')
        .where('kind', '=', kind)
        .where('erased', '=', 0)
        .execute();

      return rows.map((row) => row.event_id);
    });

  return {
    ...testHost,
    count: async (shelf: string) => {
      const counted = await owner.act('shed.count', { shelf });

      invariant(counted.kind === 'done', `the count ended ${counted.kind}`);

      return counted.actionID;
    },
    order: async (refusal: string) => {
      const ordered = await owner.act('shed.order', { refusal }, { waitForOutcomeMs: 5000 });

      invariant(ordered.kind === 'sent', `the order ended ${ordered.kind}`);

      return ordered.actionID;
    },

    // A shed log entry that repeats what each action returned.
    quote: (...actionIDs: readonly string[]) =>
      testHost.write(shed, (tx) =>
        tx.append({
          kind: 'shed.log-written',
          subject: tx.newSubject('shed.log'),
          references: actionIDs.map((id) => ({
            role: 'quotes',
            target: { type: 'kernel.action', id },
          })),
          clear: { shelf: 'north' },

          payload: { text: 'the count said 3' },
        }),
      ),

    keep: (actionID: string) =>
      testHost.write(shed, (tx) =>
        tx.append({
          kind: 'shed.log-written',
          subject: tx.newSubject('shed.log'),
          references: [{ type: 'kernel.action', id: actionID }].map((target) => ({
            role: 'copies',
            target,
          })),
          clear: { shelf: 'north' },
          payload: { text: 'the count said 3' },
        }),
      ),

    // The shed log entries still there, damaged ones among them.
    readLogIDs: () => readPresentIDs('shed.log-written'),
    readReports: async () => {
      const eventIDs = await readPresentIDs('kernel.worker-failed');

      return readTestKernel(testHost, async (context, ktx) => {
        const payloads = await context.log.readPayloads(ktx.tx, eventIDs);

        return [...payloads.values()];
      });
    },
    readSettledID: async (actionID: string) => {
      const row = await testHost.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_actions')
          .select('settled_event_id')
          .where('action_id', '=', actionID)
          .executeTakeFirstOrThrow(),
      );

      invariant(row.settled_event_id !== null, 'the count has settled');

      return row.settled_event_id;
    },
    readExpired: (eventIDs: readonly string[]) =>
      testHost.read(shed, (tx) => tx.readExpired(eventIDs)),
    forget: (subject: SubjectRef) =>
      testHost.write(shed, (tx) => tx.forget({ type: 'shed.log', id: subject.id })),

    // The database refuses every change to the event.
    jamEvent: (eventID: string) =>
      testHost.store.withWriteTransaction(async (tx) => {
        await sql`
          create trigger jam_event before update on events_log when old.event_id = ${sql.lit(eventID)}
          begin select raise(abort, 'the shed is jammed'); end
        `.execute(EVENTS_OWNER.toTables(tx));
      }),
    readResult: async (actionID: ActionID) => {
      const read = await owner.act('kernel.result', { actionID });

      invariant(read.kind === 'done', `the result read ended ${read.kind}`);

      return read.value.result;
    },
  };
}

test('it erases a result once it is a year old, and says it expired', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.count('north');

  ctx.clock.advance(31_536_000_000);

  await ctx.runWorker('kernel.result-expiry');

  const result = await ctx.readResult(actionID);

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID,
    reason:
      'the result of this action expired: it is old enough that it was removed, which is no error',
  });
});

test('it erases a year-old result while nixie is paused', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.count('north');

  await ctx.capability().act('kernel.pause', {});

  ctx.clock.advance(31_536_000_000);

  await ctx.runWorker('kernel.result-expiry');

  const result = await ctx.readResult(actionID);

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID,
    reason:
      'the result of this action expired: it is old enough that it was removed, which is no error',
  });
});

test('it keeps a result that is not yet a year old', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.count('north');

  ctx.clock.advance(31_535_999_999);

  await ctx.runWorker('kernel.result-expiry');

  const result = await ctx.readResult(actionID);

  expect(result).toStrictEqual({
    kind: 'done',
    actionID,
    value: { tools: '3 on north' },
    sources: [],
  });
});

test('it erases what quotes an expired result', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.count('north');

  await ctx.quote(actionID);

  ctx.clock.advance(31_536_000_000);

  await ctx.runWorker('kernel.result-expiry');

  const quotes = await ctx.readKindPayloads('shed.log-written');

  expect(quotes).toStrictEqual([{ kind: 'erased', erasedAtMs: expect.any(Number), why: 'expiry' }]);
});

test.each([
  { damaged: 'words', seed: seedDamagedPayload },
  { damaged: 'clear fields', seed: seedDamagedClear },
  { damaged: 'clear fields that still parse', seed: seedAlteredClear },
])(
  'it erases each old result but leaves an event that quotes one and has damaged $damaged, and logs it once',
  async (row) => {
    const ctx = await setupTest();
    const north = await ctx.count('north');
    const quote = await ctx.quote(north);

    await ctx.quote(north);

    ctx.clock.advance(1);

    const south = await ctx.count('south');

    await row.seed(ctx.store, quote.eventID);

    ctx.clock.advance(31_536_000_000);

    await ctx.runWorker('kernel.result-expiry');
    await ctx.runWorker('kernel.result-expiry');

    const results = [await ctx.readResult(north), await ctx.readResult(south)];

    const left = await ctx.readLogIDs();
    const reports = await ctx.readReports();

    expect({ results: results.map((result) => result?.kind), left, reports }).toStrictEqual({
      results: ['failed', 'failed'],
      left: [quote.eventID],
      reports: [
        {
          kind: 'present',
          payload: {
            reason: `these records could not be erased, so the old results in them stay: ${quote.eventID}`,
          },
        },
      ],
    });
  },
);

test('it logs a damaged event once when it quotes old results of two batches', async () => {
  const ctx = await setupTest();

  const actionIDs: string[] = [];

  // One more than a batch erases.
  for (let index = 0; index <= 100; index += 1) {
    const actionID = await ctx.count('north');

    actionIDs.push(actionID);
    ctx.clock.advance(1);
  }

  const quote = await ctx.quote(actionIDs.at(0) ?? '', actionIDs.at(-1) ?? '');

  await seedDamagedPayload(ctx.store, quote.eventID);

  ctx.clock.advance(31_536_000_000);

  await ctx.runWorker('kernel.result-expiry');

  const reports = await ctx.readReports();

  expect(reports).toHaveLength(1);
});

test.each([
  { damaged: 'words', seed: seedDamagedPayload, settled: 'damaged' },
  { damaged: 'clear fields that still parse', seed: seedAlteredClear, settled: 'present' },
])(
  'it leaves an old result whose own record has damaged $damaged, erases the others, and logs it once',
  async (row) => {
    const ctx = await setupTest();
    const north = await ctx.count('north');

    ctx.clock.advance(1);

    const south = await ctx.count('south');
    const damagedID = await ctx.readSettledID(north);

    await row.seed(ctx.store, damagedID);

    ctx.clock.advance(31_536_000_000);

    await ctx.runWorker('kernel.result-expiry');
    await ctx.runWorker('kernel.result-expiry');

    const reports = await ctx.readReports();
    const settled = await ctx.readActionPayloads(north);
    const result = await ctx.readResult(south);

    expect({ reports, settled: settled.settled?.kind, south: result }).toStrictEqual({
      reports: [
        {
          kind: 'present',
          payload: {
            reason: `these records could not be erased, so the old results in them stay: ${damagedID}`,
          },
        },
      ],
      settled: row.settled,
      south: {
        kind: 'failed',
        actionID: south,
        reason:
          'the result of this action expired: it is old enough that it was removed, which is no error',
      },
    });
  },
);

test('it leaves a copy that a feature kept of an expired result, even after forgetting the action', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.count('north');

  await ctx.keep(actionID);

  ctx.clock.advance(31_536_000_000);

  await ctx.runWorker('kernel.result-expiry');

  const result = await ctx.readResult(actionID);
  const expired = await ctx.readKindPayloads('shed.log-written');

  await ctx.capability().act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  const forgotten = await ctx.readKindPayloads('shed.log-written');

  expect({ result, expired, forgotten }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID,
      reason:
        'the result of this action expired: it is old enough that it was removed, which is no error',
    },
    expired: [{ kind: 'present', payload: { text: 'the count said 3' } }],
    forgotten: expired,
  });
});

test('it tells an event that quoted an expired result from one that was forgotten', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.count('north');
  const expired = await ctx.quote(actionID);
  const forgotten = await ctx.quote(actionID);
  const kept = await ctx.quote('another action');

  await ctx.forget(forgotten.subject);

  ctx.clock.advance(31_536_000_000);

  await ctx.runWorker('kernel.result-expiry');

  const read = await ctx.readExpired([expired.eventID, forgotten.eventID, kept.eventID]);

  expect([...read]).toStrictEqual([expired.eventID]);
});

test('it erases the outcome of a send once its result expires', async () => {
  const ctx = await setupTest();

  await ctx.order('the shop is out of rakes');

  ctx.clock.advance(31_536_000_000);

  await ctx.runWorker('kernel.result-expiry');

  const outcomes = await ctx.readKindPayloads('kernel.send-outcome');

  expect(outcomes).toStrictEqual([
    { kind: 'erased', erasedAtMs: expect.any(Number), why: 'expiry' },
  ]);
});

test('it clears the write-ahead log once, after the last batch', async () => {
  const ctx = await setupTest();

  for (let count = 0; count <= 100; count += 1) {
    await ctx.count(`shelf ${count}`);
  }

  ctx.clock.advance(31_536_000_000);

  const statements = ctx.store.recordStatements();

  await ctx.runWorker('kernel.result-expiry');

  const last = statements.findLastIndex((statement) => statement.sql.startsWith('delete'));

  const checkpoints = statements.flatMap((statement, index) =>
    statement.sql.includes('wal_checkpoint') ? [index > last] : [],
  );

  expect(checkpoints).toStrictEqual([true]);
});

type Setup = Awaited<ReturnType<typeof setupTest>>;

type EventSeed = (ctx: Setup, actionID: string) => Promise<string>;

test.each([
  {
    name: 'an old result',
    seed: ((ctx, actionID) => ctx.readSettledID(actionID)) satisfies EventSeed,
  },
  {
    name: 'an event that quotes one',
    seed: (async (ctx, actionID) => {
      const quote = await ctx.quote(actionID);

      return quote.eventID;
    }) satisfies EventSeed,
  },
])(
  'it ends the round when the store fails to erase $name, and clears the write-ahead log of the batches before',
  async (row) => {
    const ctx = await setupTest();

    for (let count = 0; count < 100; count += 1) {
      await ctx.count(`shelf ${count}`);
    }

    ctx.clock.advance(1);

    const last = await ctx.count('north');
    const eventID = await row.seed(ctx, last);

    await ctx.jamEvent(eventID);

    ctx.clock.advance(31_536_000_000);

    const statements = ctx.store.recordStatements();

    const [round] = await Promise.allSettled([ctx.runWorker('kernel.result-expiry')]);

    const checkpoints = statements.filter((statement) => statement.sql.includes('wal_checkpoint'));

    expect({ round: round.status, checkpoints: checkpoints.length }).toStrictEqual({
      round: 'rejected',
      checkpoints: 1,
    });
  },
);

test('it leaves the write-ahead log alone when no result is due', async () => {
  const ctx = await setupTest();

  await ctx.count('north');

  const statements = ctx.store.recordStatements();

  await ctx.runWorker('kernel.result-expiry');

  const checkpoints = statements.filter((statement) => statement.sql.includes('wal_checkpoint'));

  expect(checkpoints).toStrictEqual([]);
});

test('it expires a send outcome and quote on schedule after the user forgets the action', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.order('no stock');

  await ctx.quote(actionID);
  await ctx.capability().act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  const readKinds = async () => {
    const outcomes = await ctx.readKindPayloads('kernel.send-outcome');
    const quotes = await ctx.readKindPayloads('shed.log-written');

    return [...outcomes, ...quotes].map((payload) => payload.kind);
  };

  ctx.clock.advance(31_535_999_999);

  await ctx.runWorker('kernel.result-expiry');

  const before = await readKinds();

  ctx.clock.advance(1);

  await ctx.runWorker('kernel.result-expiry');

  const after = await readKinds();
  const result = await ctx.readResult(actionID);

  expect({ before, after, result }).toMatchObject({
    before: ['present', 'present'],
    after: ['erased', 'erased'],
    result: { reason: 'the record of this action was forgotten' },
  });
});

test('it still says a forgotten result was forgotten', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.count('north');

  await ctx.capability().act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  ctx.clock.advance(31_536_000_000);

  await ctx.runWorker('kernel.result-expiry');

  const result = await ctx.readResult(actionID);

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID,
    reason: 'the record of this action was forgotten',
  });
});
