import { defineFeature } from '@heynixie/kernel';
import type { Migration, WriteTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import { buildTimerReferences } from '../timers/build-timer-references.ts';
import type { Due, DueHandler, DueResult } from '../types.ts';

interface GardenTables {
  garden_deliveries: {
    seq: number;
    key: string;
    attempt: number;
    due_at_ms: number;
    payload: string;
  };
}

interface GardenScope {
  readonly name: 'garden';
  readonly tables: GardenTables;
  readonly subjects: 'garden.delivery';
}

export type GardenTx = WriteTx<GardenScope>;

export type GardenAnswer = (tx: GardenTx, due: Due) => Promise<DueResult>;

const GARDEN_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-deliveries',
    up: async (db) => {
      await sql`CREATE TABLE garden_deliveries (
        seq INTEGER PRIMARY KEY,
        key TEXT NOT NULL,
        attempt INTEGER NOT NULL,
        due_at_ms INTEGER NOT NULL,
        payload TEXT NOT NULL) STRICT`.execute(db);
    },
  },
];

// A stand-in recipient for the timers' tests on the real kernel. Each handler is its own port, so
// a test sees what a delivery committed and what the port's savepoint rolled back.
export function buildGardenFeature() {
  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { delivery: { shortIDPrefix: 'dlv', forget: 'plain' } },
    migrations: GARDEN_MIGRATIONS,
  });

  const feature = kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'deliveries',
        version: 1,
        kinds: ['garden.delivered'],
        reset: async (db) => {
          await db.deleteFrom('garden_deliveries').execute();
        },
        apply: async (db, event) => {
          const key = event.data['key'];
          const attempt = event.data['attempt'];
          const dueAtMs = event.data['dueAtMs'];

          if (
            typeof key !== 'string' ||
            typeof attempt !== 'number' ||
            typeof dueAtMs !== 'number'
          ) {
            throw new TypeError(`garden.delivered ${event.eventID} is malformed`);
          }

          await db
            .insertInto('garden_deliveries')
            .values({
              seq: event.seq,
              key,
              attempt,
              due_at_ms: dueAtMs,
              payload: JSON.stringify(event.data['payload']),
            })
            .execute();
        },
        forget: async (db, event) => {
          await db.deleteFrom('garden_deliveries').where('key', '=', event.subject.id).execute();
        },
      }),
    ],
  });

  return {
    feature,
    seedDelivery: (tx: GardenTx, key: string) =>
      recordDelivery(tx, {
        key,
        topic: 'garden',
        dueAtMs: tx.nowMs,
        attempt: 1,
        missed: 0,
        subjects: [],
        payload: {},
      }),
    handler: (answer: GardenAnswer): DueHandler => kit.port(answer),
    readDeliveries: (tx: Pick<GardenTx, 'db'>) =>
      tx.db
        .selectFrom('garden_deliveries')
        .select(['key', 'attempt', 'due_at_ms as dueAtMs', 'payload'])
        .orderBy('seq')
        .execute(),
  };
}

// A due handler's answer that records the delivery and is done.
export async function recordDelivery(tx: GardenTx, due: Due): Promise<DueResult> {
  await tx.append({
    kind: 'garden.delivered',
    subject: { type: 'garden.delivery', id: due.key },
    references: buildTimerReferences([]),
    payload: { key: due.key, attempt: due.attempt, dueAtMs: due.dueAtMs, payload: due.payload },
  });

  return { kind: 'done' };
}
