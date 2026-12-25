import { expect, expectTypeOf, test } from 'bun:test';
import type { SubjectRef } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { AnyScope, ReadTx, WriteTx } from '../types.ts';

async function setupTest() {
  const kit = defineFeature<{ readonly garden_beds: { bed_id: string } }>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [
      {
        name: 'create-beds',
        up: (db) =>
          db.schema
            .createTable('garden_beds')
            .addColumn('bed_id', 'text', (column) => column.primaryKey())
            .execute(),
      },
    ],
  });

  const beds = kit.projection({
    name: 'beds',
    version: 1,
    kinds: ['garden.bed-planted'],
    reset: async (db) => {
      await db.deleteFrom('garden_beds').execute();
    },
    apply: async (db, event) => {
      await db.insertInto('garden_beds').values({ bed_id: event.subject.id }).execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('garden_beds').where('bed_id', '=', event.subject.id).execute();
    },
  });

  const shedKit = defineFeature<Record<string, never>>()({
    name: 'shed',
    subjects: { tool: { shortIDPrefix: 'tol', forget: 'plain' } },
    migrations: [],
  });

  const waiting: string[] = [];

  const index = kit.worker({
    name: 'index',
    everyMs: 3_600_000,
    work: async (context) => {
      const due = await context.read(async (tx) => {
        const missing: string[] = [];

        for (const eventID of waiting) {
          const stored = await tx.derived.read(eventID, 'vectors');

          if (stored.kind !== 'present') {
            missing.push(eventID);
          }
        }

        return missing;
      });

      await context.write(async (tx) => {
        for (const eventID of due) {
          await tx.derived.put({
            eventID,
            name: 'vectors',
            producer: 'encoder-2',
            bytes: Uint8Array.from([7, 8]),
          });
        }
      });
    },
  });

  const garden = kit.feature({ operations: {}, projections: [beds], workers: [index] });
  const shed = shedKit.feature({ operations: {} });

  const testHost = await startTestHost({ features: [garden, shed] });

  const putVectors = (eventID: string) =>
    testHost.write(garden, (tx) =>
      tx.derived.put({
        eventID,
        name: 'vectors',
        producer: 'encoder-1',
        bytes: Uint8Array.from([1, 2, 3]),
      }),
    );

  return {
    ...testHost,
    fingerprint: (text: string) =>
      testHost.write(garden, (tx) => Promise.resolve(tx.fingerprint(text))),
    restartAndFingerprint: async (text: string) => {
      const restarted = await testHost.restart();

      return restarted.read(garden, (tx) => Promise.resolve(tx.fingerprint(text)));
    },
    plantBed: () =>
      testHost.write(garden, async (tx) => {
        const bed = tx.newSubject('garden.bed');

        const planted = await tx.append({ kind: 'garden.bed-planted', subject: bed });

        return { bed, eventID: planted.eventID };
      }),
    putVectors,
    putVectorsThenFail: (eventID: string) =>
      testHost.write(garden, async (tx) => {
        await tx.derived.put({
          eventID,
          name: 'vectors',
          producer: 'encoder-1',
          bytes: Uint8Array.from([1, 2, 3]),
        });

        throw new Error('the encoder gave up');
      }),
    readVectors: (eventID: string) =>
      testHost.read(garden, (tx) => tx.derived.read(eventID, 'vectors')),
    forgetBed: (bed: SubjectRef & { readonly type: 'garden.bed' }) =>
      testHost.write(garden, (tx) => tx.forget(bed)),
    queueForIndex: (eventID: string) => {
      waiting.push(eventID);
    },
    shedPut: (eventID: string) =>
      testHost.write(shed, (tx) =>
        tx.derived.put({
          eventID,
          name: 'vectors',
          producer: 'encoder-1',
          bytes: Uint8Array.from([9]),
        }),
      ),
    shedRead: (eventID: string) => testHost.read(shed, (tx) => tx.derived.read(eventID, 'vectors')),
  };
}

test('#append takes an event with a payload only when it names what it copies', () => {
  type Appended = Parameters<WriteTx<AnyScope>['append']>[0];

  interface Planted {
    readonly kind: 'garden.bed-planted';
    readonly subject: { readonly type: 'garden.bed' & `${string}.${string}`; readonly id: string };
  }

  expectTypeOf<Planted>().toExtend<Appended>();
  expectTypeOf<Planted & { readonly payload: { name: string } }>().not.toExtend<Appended>();

  expectTypeOf<
    Planted & { readonly payload: { name: string }; readonly copies: readonly SubjectRef[] }
  >().toExtend<Appended>();
});

test('#fingerprint gives the same text the same fingerprint in a write, and in a read after a restart', async () => {
  const ctx = await setupTest();
  const before = await ctx.fingerprint('yarrow');
  const after = await ctx.restartAndFingerprint('yarrow');

  expect(after).toBe(before);
});

test('#derived stores bytes from an event the feature holds, which a later read transaction reads back', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed();
  const stored = await ctx.putVectors(planted.eventID);
  const read = await ctx.readVectors(planted.eventID);

  expect({ stored, read }).toStrictEqual({
    stored: 'stored',
    read: { kind: 'present', producer: 'encoder-1', bytes: Uint8Array.from([1, 2, 3]) },
  });
});

test('#derived keeps nothing a transaction put before it rolled back', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed();

  await Promise.allSettled([ctx.putVectorsThenFail(planted.eventID)]);

  const read = await ctx.readVectors(planted.eventID);

  expect(read).toStrictEqual({ kind: 'missing' });
});

test('#derived reads nothing once the source subject is forgotten', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed();

  await ctx.putVectors(planted.eventID);
  await ctx.forgetBed(planted.bed);

  const read = await ctx.readVectors(planted.eventID);

  expect(read).toStrictEqual({ kind: 'missing' });
});

test('#derived stores nothing for a source the feature forgot', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed();

  await ctx.forgetBed(planted.bed);

  const stored = await ctx.putVectors(planted.eventID);

  expect(stored).toBe('source-erased');
});

test('#derived stores nothing for an event the log does not hold', async () => {
  const ctx = await setupTest();
  const stored = await ctx.putVectors('00000000-0000-4000-8000-00000000beef');

  expect(stored).toBe('source-missing');
});

test.each(['shedPut', 'shedRead'] as const)(
  '#derived refuses %s on an event another feature holds',
  async (use) => {
    const ctx = await setupTest();
    const planted = await ctx.plantBed();

    const attempt = ctx[use](planted.eventID);

    await expect(attempt).rejects.toThrow(
      `shed may not use what is derived from the event ${planted.eventID}, which another owner holds`,
    );
  },
);

test('#derived lets a worker read what is missing and put it in its own rounds', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed();

  ctx.queueForIndex(planted.eventID);

  await ctx.runWorker('garden.index');

  const read = await ctx.readVectors(planted.eventID);

  expect(read).toStrictEqual({
    kind: 'present',
    producer: 'encoder-2',
    bytes: Uint8Array.from([7, 8]),
  });
});

test('#derived gives a read transaction no way to put', () => {
  expectTypeOf<ReadTx<AnyScope>['derived']>().not.toHaveProperty('put');
  expectTypeOf<WriteTx<AnyScope>['derived']>().toHaveProperty('put');
});
