import type { DeliveryItem, Received } from '@heynixie/agent';
import { defineFeature, done } from '@heynixie/kernel';
import type { Migration, WriteTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import { z } from 'zod';

interface BenchTables {
  bench_messages: {
    seq: number;
    key: string;
    text: string;
    source_type: string;
    source_id: string;
  };
  bench_erased: {
    seq: number;
    thread_id: string;
  };
}

interface BenchScope {
  readonly name: 'bench';
  readonly tables: BenchTables;
  readonly subjects: 'bench.message' | 'bench.erase';
}

type BenchTx = WriteTx<BenchScope>;

// What the stand-in main thread does with the next item: accept it, or ask it to wait.
export type BenchReply =
  | { readonly kind: 'accept' }
  | { readonly kind: 'wait'; readonly reason: string };

const BENCH_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-bench',
    up: async (db) => {
      await sql`CREATE TABLE bench_messages (
        seq INTEGER PRIMARY KEY,
        key TEXT NOT NULL,
        text TEXT NOT NULL,
        source_type TEXT NOT NULL,
        source_id TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE TABLE bench_erased (
        seq INTEGER PRIMARY KEY,
        thread_id TEXT NOT NULL) STRICT`.execute(db);
    },
  },
];

// A stand-in for the ports tasks takes: the main thread's receiver and the loop's transcript erase.
// It keeps what it got in its own tables, through its own events, so a rollback undoes it too.
export function buildBenchFeature() {
  const kit = defineFeature<BenchTables>()({
    name: 'bench',
    subjects: {
      message: { shortIDPrefix: 'msg' },
      erase: { shortIDPrefix: 'era' },
    },
    migrations: BENCH_MIGRATIONS,
  });

  const reply: { next: BenchReply } = { next: { kind: 'accept' } };
  const noteInput = z.object({ text: z.string() });
  const noteOutput = z.object({});
  const posts = buildBenchPosts();

  const feature = kit.feature({
    operations: {
      'bench.note': kit.operation({
        description: 'Notes a line on the bench.',
        toolName: 'bench_note',
        input: noteInput,
        output: noteOutput,
        impact: () => ({
          changesData: false,
          undoable: false,
          destinations: [],
          widensAccess: false,
        }),
        describe: (input) => ({ sentence: `Note "${input.text}"`, fields: [] }),
        apply: () => Promise.resolve(done({})),
      }),
      'bench.post': kit.operation({
        description: 'Posts a line to the bench, which sends it once the bench lets it through.',
        toolName: 'bench_post',
        input: noteInput,
        output: noteOutput,
        impact: () => ({
          changesData: false,
          undoable: false,
          destinations: [{ kind: 'service', id: 'test-service' }],
          widensAccess: false,
        }),
        describe: (input) => ({ sentence: `Post "${input.text}"`, fields: [] }),
        apply: (tx, input) => tx.send({ text: input.text }),
        send: {
          intent: noteInput,
          retry: { kind: 'with-key', windowMs: 60_000 },
          attempt: async () => {
            await posts.gate.promise;

            return null;
          },
          record: (_tx, intent, outcome) => {
            posts.recorded.resolve({ text: intent.text, outcome: outcome.kind });

            return Promise.resolve();
          },
        },
      }),
    },
    projections: [
      kit.projection({
        name: 'bench',
        version: '1',
        kinds: ['bench.received', 'bench.erased'],
        reset: async (db) => {
          await db.deleteFrom('bench_messages').execute();
          await db.deleteFrom('bench_erased').execute();
        },
        apply: async (db, event) => {
          const data = event.data;

          if (event.kind === 'bench.erased') {
            await db
              .insertInto('bench_erased')
              .values({ seq: event.seq, thread_id: z.string().parse(data['threadID']) })
              .execute();
          } else {
            await db
              .insertInto('bench_messages')
              .values({
                seq: event.seq,
                key: z.string().parse(data['key']),
                text: z.string().parse(data['text']),
                source_type: z.string().parse(data['sourceType']),
                source_id: z.string().parse(data['sourceID']),
              })
              .execute();
          }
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
    eraseTranscript: kit.port(writeBenchErase),
    releasePosts: () => {
      posts.gate.resolve(undefined);
    },
    readPost: () => posts.recorded.promise,
    readMessages: (tx: Pick<BenchTx, 'db'>) =>
      tx.db
        .selectFrom('bench_messages')
        .select(['key', 'text', 'source_type as sourceType', 'source_id as sourceID'])
        .orderBy('seq')
        .execute(),
    readErased: async (tx: Pick<BenchTx, 'db'>) => {
      const rows = await tx.db
        .selectFrom('bench_erased')
        .select('thread_id')
        .orderBy('seq')
        .execute();

      return rows.map((row) => row.thread_id);
    },
  };
}

interface BenchPostOutcome {
  readonly text: string;
  readonly outcome: string;
}

// The bench holds a post's send until the test releases it, and keeps the outcome of the first.
function buildBenchPosts() {
  return {
    gate: Promise.withResolvers<undefined>(),
    recorded: Promise.withResolvers<BenchPostOutcome>(),
  };
}

interface BenchReplyBox {
  readonly next: BenchReply;
}

async function writeBenchMessage(
  tx: BenchTx,
  reply: BenchReplyBox,
  item: DeliveryItem,
): Promise<Received> {
  if (reply.next.kind === 'wait') {
    return { kind: 'wait', reason: reply.next.reason };
  }

  const repeat = await tx.db
    .selectFrom('bench_messages')
    .select('key')
    .where('key', '=', item.key)
    .executeTakeFirst();

  // A repeat of a key delivers nothing new, as the main thread's receiver promises.
  if (repeat !== undefined) {
    return { kind: 'accepted', receipt: `message ${item.key}` };
  }

  await tx.append({
    kind: 'bench.received',
    subject: { type: 'bench.message', id: item.key },
    references: [{ role: 'copies', target: item.source }],
    payload: {
      key: item.key,
      text: item.text,
      sourceType: item.source.type,
      sourceID: item.source.id,
    },
  });

  return { kind: 'accepted', receipt: `message ${item.key}` };
}

async function writeBenchErase(tx: BenchTx, threadID: string): Promise<void> {
  await tx.append({
    kind: 'bench.erased',
    subject: { type: 'bench.erase', id: threadID },
    payload: { threadID },
  });
}
