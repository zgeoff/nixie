import type { DeliveryItem, Received } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { Migration, WriteTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import { z } from 'zod';

interface BenchTables {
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
  readonly subjects: 'bench.message';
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
      await sql`CREATE TABLE bench_messages (
        seq INTEGER PRIMARY KEY,
        key TEXT NOT NULL,
        text TEXT NOT NULL,
        source_id TEXT NOT NULL) STRICT`.execute(db);
    },
  },
];

const textField = z.string();

// A stand-in for the conversation's receiver. It keeps what it got in its own table, through its
// own events, so a rollback undoes it too.
export function buildBenchFeature() {
  const kit = defineFeature<BenchTables>()({
    name: 'bench',
    subjects: { message: { shortIDPrefix: 'msg' } },
    migrations: BENCH_MIGRATIONS,
  });

  const reply: { next: BenchReply } = { next: { kind: 'accept' } };

  const feature = kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'bench',
        version: '1',
        kinds: ['bench.received'],
        reset: async (db) => {
          await db.deleteFrom('bench_messages').execute();
        },
        apply: async (db, event) => {
          const data = event.data;

          await db
            .insertInto('bench_messages')
            .values({
              seq: event.seq,
              key: textField.parse(data['key']),
              text: textField.parse(data['text']),
              source_id: textField.parse(data['sourceID']),
            })
            .execute();
        },
        forget: async (db, event) => {
          await db.deleteFrom('bench_messages').where('key', '=', event.subject.id).execute();
        },
      }),
    ],
  });

  return {
    feature,
    reply,
    receive: kit.port(writeBenchMessage),
    readMessages: (tx: Pick<BenchTx, 'db'>) =>
      tx.db
        .selectFrom('bench_messages')
        .select(['key', 'text', 'source_id as sourceID'])
        .orderBy('seq')
        .execute(),
  };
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
