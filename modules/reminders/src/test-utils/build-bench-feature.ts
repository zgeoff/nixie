import type { DeliveryItem, Received } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { Migration, WriteTx } from '@heynixie/kernel';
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
  bench_messages: {
    seq: number;
    key: string;
    text: string;
    source_id: string;
  };
}

interface BenchScope {
  readonly name: 'bench';
  readonly tables: BenchTables;
  readonly subjects: 'bench.timer' | 'bench.message';
}

type BenchTx = WriteTx<BenchScope>;

// What the stand-in receiver does with the next item: accept it, ask to wait, or throw after it
// wrote the message, so a test sees what the receiver's savepoint rolled back.
export type BenchReply =
  | { readonly kind: 'accept' }
  | { readonly kind: 'wait'; readonly reason: string }
  | { readonly kind: 'throw'; readonly error: string };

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

      await sql`CREATE TABLE bench_messages (
        seq INTEGER PRIMARY KEY,
        key TEXT NOT NULL,
        text TEXT NOT NULL,
        source_id TEXT NOT NULL) STRICT`.execute(db);
    },
  },
];

const textField = z.string();

// A stand-in for the ports reminders takes: scheduling's timers and the conversation's receiver.
// It keeps what it got in its own tables, through its own events, so a rollback undoes it too.
export function buildBenchFeature() {
  const kit = defineFeature<BenchTables>()({
    name: 'bench',
    subjects: { timer: { shortIDPrefix: 'tmr' }, message: { shortIDPrefix: 'msg' } },
    migrations: BENCH_MIGRATIONS,
  });

  const reply: { next: BenchReply } = { next: { kind: 'accept' } };

  const feature = kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'bench',
        version: '1',
        kinds: ['bench.timer-set', 'bench.timer-cancelled', 'bench.received'],
        reset: async (db) => {
          await db.deleteFrom('bench_timers').execute();
          await db.deleteFrom('bench_messages').execute();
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
          } else if (event.kind === 'bench.timer-cancelled') {
            await db
              .updateTable('bench_timers')
              .set({ state: 'cancelled' })
              .where('key', '=', textField.parse(data['key']))
              .execute();
          } else {
            await db
              .insertInto('bench_messages')
              .values({
                seq: event.seq,
                key: textField.parse(data['key']),
                text: textField.parse(data['text']),
                source_id: textField.parse(data['sourceID']),
              })
              .execute();
          }
        },
        forget: async (db, event) => {
          await db.deleteFrom('bench_messages').where('key', '=', event.subject.id).execute();
          await db.deleteFrom('bench_timers').where('key', '=', event.subject.id).execute();
        },
      }),
    ],
  });

  return {
    feature,
    reply,
    timers: { at: kit.port(writeBenchTimer), cancel: kit.port(writeBenchCancel) },
    receive: kit.port(writeBenchMessage),
    readTimers: (tx: Pick<BenchTx, 'db'>) =>
      tx.db.selectFrom('bench_timers').selectAll().orderBy('key').execute(),
    readMessages: (tx: Pick<BenchTx, 'db'>) =>
      tx.db
        .selectFrom('bench_messages')
        .select(['key', 'text', 'source_id as sourceID'])
        .orderBy('seq')
        .execute(),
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

// The box a test changes between tries, so the next try gets another answer.
interface BenchReplyBox {
  readonly next: BenchReply;
}

async function writeBenchMessage(
  tx: BenchTx,
  reply: BenchReplyBox,
  item: DeliveryItem,
): Promise<Received> {
  const next = reply.next;

  await tx.append({
    kind: 'bench.received',
    subject: { type: 'bench.message', id: item.key },
    references: [{ role: 'copies', target: item.source }],
    payload: { key: item.key, text: item.text, sourceID: item.source.id },
  });

  if (next.kind === 'throw') {
    throw new Error(next.error);
  }

  return next.kind === 'wait'
    ? { kind: 'wait', reason: next.reason }
    : { kind: 'accepted', receipt: `message ${item.key}` };
}
