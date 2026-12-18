import { defineFeature } from '@heynixie/kernel';
import type { Migration, ReadTx, WriteTx } from '@heynixie/kernel';
import { runner, threads } from '@heynixie/threads';
import { sql } from 'kysely';
import { z } from 'zod';
import type { TimerDraft } from '../types.ts';

interface BenchTables {
  bench_timers: {
    key: string;
    topic: string;
    due_at_ms: number;
    payload_json: string;
    state: 'set' | 'cancelled';
  };
}

interface BenchScope {
  readonly name: 'bench';
  readonly tables: BenchTables;
  readonly subjects: 'bench.timer';
}

type BenchTx = WriteTx<BenchScope>;

// The thread that hears the reminders.
export const HOME = 'home';

const BENCH_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-bench',
    up: async (db) => {
      await sql`CREATE TABLE bench_timers (
        key TEXT PRIMARY KEY,
        topic TEXT NOT NULL,
        due_at_ms INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        state TEXT NOT NULL) STRICT`.execute(db);
    },
  },
];

const textField = z.string();

// A stand-in for scheduling's timers, which keeps them in its own table through its own events, so a
// rollback undoes them too. It owns the home thread, on the real threads service, and runs no step.
export function buildBenchFeature() {
  const kit = defineFeature<BenchTables>()({
    name: 'bench',
    subjects: { timer: { shortIDPrefix: 't' } },
    migrations: BENCH_MIGRATIONS,
    uses: { home: runner<BenchScope>({ slots: 0, step: () => Promise.resolve() }) },
  });

  const feature = kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'bench',
        version: '1',
        kinds: ['bench.timer-set', 'bench.timer-cancelled'],
        reset: async (db) => {
          await db.deleteFrom('bench_timers').execute();
        },
        apply: async (db, event) => {
          const data = event.data;

          if (event.kind === 'bench.timer-set') {
            const row = {
              key: textField.parse(data['key']),
              topic: textField.parse(data['topic']),
              due_at_ms: Number(data['dueAtMs']),
              payload_json: JSON.stringify(data['payload']),
              state: 'set' as const,
            };

            await db
              .insertInto('bench_timers')
              .values(row)
              .onConflict((conflict) => conflict.column('key').doUpdateSet(row))
              .execute();
          } else {
            await db
              .updateTable('bench_timers')
              .set({ state: 'cancelled' })
              .where('key', '=', textField.parse(data['key']))
              .execute();
          }
        },
        forget: async (db, event) => {
          await db.deleteFrom('bench_timers').where('key', '=', event.subject.id).execute();
        },
      }),
    ],
  });

  const home = kit.uses.home;

  return {
    feature,
    service: threads({
      actorID: 'assistant',
      userID: 'owner',
      operationsFor: () => ['reminders.list'],
      exchange: { limit: 4, tells: HOME },
    }),
    timers: { at: kit.port(writeBenchTimer), cancel: kit.port(writeBenchCancel) },

    // Until it is open, a due reminder waits.
    openHome: (tx: BenchTx) => home.open(tx.wired, { id: HOME, name: 'Home', cause: [] }),
    readTimers: (tx: Pick<BenchTx, 'db'>) =>
      tx.db.selectFrom('bench_timers').selectAll().orderBy('key').execute(),
    readMessages: async (tx: ReadTx<BenchScope>) => {
      const heard = await home.readRecord(tx.wired, HOME, { limit: 10 });

      return heard.map((message) => ({ type: message.type, value: message.value }));
    },
  };
}

async function writeBenchTimer(tx: BenchTx, timer: TimerDraft): Promise<{ readonly kind: 'set' }> {
  await tx.append({
    kind: 'bench.timer-set',
    subject: { type: 'bench.timer', id: timer.key },
    references: [{ role: 'copies', target: timer.copies }],
    payload: { key: timer.key, topic: timer.topic, dueAtMs: timer.dueAtMs, payload: timer.payload },
  });

  return { kind: 'set' };
}

async function writeBenchCancel(tx: BenchTx, key: string): Promise<{ readonly kind: 'cancelled' }> {
  await tx.append({
    kind: 'bench.timer-cancelled',
    subject: { type: 'bench.timer', id: key },
    payload: { key },
  });

  return { kind: 'cancelled' };
}
