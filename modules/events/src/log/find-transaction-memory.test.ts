import { expect, test } from 'bun:test';
import type { WriteTransaction } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { KEYED_OWNER, buildKeyedProjection } from '../test-utils/build-keyed-projection.ts';
import { NOTES_OWNER, buildNotesProjection } from '../test-utils/build-notes-projection.ts';
import type { EventLog } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';

async function setupTest() {
  const ids = { uuid: () => crypto.randomUUID() };
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));
  const otherKeyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));
  const keyed = buildOwnedProjections(KEYED_OWNER, [buildKeyedProjection(1)]);
  const notes = buildOwnedProjections(NOTES_OWNER, [buildNotesProjection(1)]);

  const store = await createTestStore([EVENTS_OWNER, NOTES_OWNER, KEYED_OWNER]);

  return {
    store,
    log: openEventLog({ keyRing, ids, projections: [notes, keyed], inMemory: [] }),
    otherLog: openEventLog({
      keyRing: otherKeyRing,
      ids,
      projections: [notes, keyed],
      inMemory: [],
    }),

    // Accepts notes.written without the notes projection, which then misses each one.
    logWithoutNotes: openEventLog({
      keyRing,
      ids,
      projections: [keyed],
      inMemory: [
        {
          name: 'listener',
          kinds: ['notes.written'],
          apply: () => {},
          forget: () => {},
          clear: () => {},
        },
      ],
    }),
    write: <T>(work: (tx: WriteTransaction) => Promise<T>) => store.withWriteTransaction(work),
    append: (log: EventLog, tx: WriteTransaction, eventID: string) =>
      log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: eventID },
        payload: { text: 'water the ferns' },
      }),
    readIsStale: () =>
      store.withReadTransaction(async (tx) => {
        const row = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_projections')
          .select('stale')
          .where('owner', '=', 'notes')
          .executeTakeFirstOrThrow();

        return row.stale === 1;
      }),
  };
}

test('it checks the key ring and reads the ledger once in each write transaction', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.log.bindKeyRing(tx));
  await ctx.write((tx) => ctx.log.syncProjections(tx));

  const statements = ctx.store.recordStatements();

  for (const day of ['mon', 'tue']) {
    await ctx.write(async (tx) => {
      await ctx.append(ctx.log, tx, `${day}-1`);
      await tx.withSavepoint((inner) => ctx.append(ctx.log, inner, `${day}-2`));
      await ctx.log.readPayload(tx, `${day}-1`);
      await ctx.append(ctx.log, tx, `${day}-3`);
    });
  }

  const reads = statements.map((statement) => statement.sql);

  expect({
    keyRingChecks: reads.filter((sql) => sql.includes('from "events_key_check"')).length,
    ledgerReads: reads.filter((sql) => sql.includes('from "events_projections"')).length,
  }).toStrictEqual({ keyRingChecks: 2, ledgerReads: 2 });
});

test('it refuses every append under another key ring in a transaction that matched its own', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.log.bindKeyRing(tx));

  const outcomes = await ctx.write(async (tx) => {
    await ctx.append(ctx.log, tx, 'e-1');

    return [
      ...(await Promise.allSettled([ctx.append(ctx.otherLog, tx, 'e-2')])),
      ...(await Promise.allSettled([ctx.append(ctx.otherLog, tx, 'e-3')])),
    ];
  });

  const refusal = {
    status: 'rejected' as const,
    reason: new Error(
      'cannot append notes.written: the key ring is not the one this log was bound to',
    ),
  };

  expect(outcomes).toStrictEqual([refusal, refusal]);
});

test('it refuses an append after a savepoint that bound the key ring rolls back', async () => {
  const ctx = await setupTest();

  const outcomes = await ctx.write(async (tx) => {
    const savepoint = tx.withSavepoint(async (inner) => {
      await ctx.log.bindKeyRing(inner);
      await ctx.append(ctx.log, inner, 'e-1');

      throw new Error('the gate is locked');
    });

    return [
      ...(await Promise.allSettled([savepoint])),
      ...(await Promise.allSettled([ctx.append(ctx.log, tx, 'e-2')])),
    ];
  });

  expect(outcomes).toStrictEqual([
    { status: 'rejected', reason: new Error('the gate is locked') },
    {
      status: 'rejected',
      reason: new Error('cannot append notes.written: bind the key ring before the first write'),
    },
  ]);
});

test('it marks a projection stale again after a savepoint that marked it rolls back', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.log.bindKeyRing(tx));
  await ctx.write((tx) => ctx.log.syncProjections(tx));

  await ctx.write(async (tx) => {
    const savepoint = tx.withSavepoint(async (inner) => {
      await ctx.append(ctx.logWithoutNotes, inner, 'e-1');
      await ctx.append(ctx.logWithoutNotes, inner, 'e-2');

      throw new Error('the gate is locked');
    });

    await savepoint.catch(() => {});
    await ctx.append(ctx.logWithoutNotes, tx, 'e-3');
  });

  const isStale = await ctx.readIsStale();

  expect(isStale).toBe(true);
});

test('it marks stale a projection that the same transaction first synced after an append', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.log.bindKeyRing(tx));

  await ctx.write(async (tx) => {
    await ctx.append(ctx.logWithoutNotes, tx, 'e-1');
    await ctx.log.syncProjections(tx);
    await ctx.append(ctx.logWithoutNotes, tx, 'e-2');
  });

  const isStale = await ctx.readIsStale();

  expect(isStale).toBe(true);
});
