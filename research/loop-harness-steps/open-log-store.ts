import { CompiledQuery } from '../../modules/log/node_modules/kysely';
import { withWriteTransaction } from '../../modules/log/src/record/with-write-transaction.ts';
import type { Writer } from '../../modules/log/src/types.ts';
import type { JSONObject, LogRecord } from './types.ts';

export interface NewRecord {
  readonly kind: string;
  readonly key?: string;
  readonly payload?: JSONObject;
  readonly erasable?: JSONObject;
  readonly attachments?: Record<string, string>;
}

export interface StoredAction {
  readonly id: number;
  readonly actionHash: string;
  readonly stepKey: string;
  readonly tool: string;
  readonly status: 'pending' | 'running' | 'done' | 'unknown';
  readonly text: string | null;
}

type Query = (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

// What a transaction of the running step may do. Every write goes through `write`, which checks
// the step's lease first, as each transaction of a step does in the design.
export interface StepTransaction {
  readonly query: Query;
  append(record: NewRecord): Promise<LogRecord>;
}

export interface LogStore {
  // Takes the task for this process, as a restart of the server does, and says which step was
  // running when the last holder stopped.
  claim(): Promise<{ generation: number; runningStep: string | null }>;
  write<T>(operation: (tx: StepTransaction) => Promise<T>): Promise<T>;
  readAll(): Promise<LogRecord[]>;
  readActions(): Promise<StoredAction[]>;
  readonly counts: { transactions: number; transactionMs: number };
}

// The spike's log: one table of records, one row for the task's lease and one table that stands in
// for the action queue, all in `nixie.db` behind nixie's writer.
export async function openLogStore(writer: Writer, nowMs: () => number): Promise<LogStore> {
  const counts = { transactions: 0, transactionMs: 0 };
  let generation = 0;

  async function transact<T>(operation: (query: Query) => Promise<T>): Promise<T> {
    const startedAtMs = performance.now();

    try {
      return await withWriteTransaction(writer, (tx) =>
        operation(async (sql, params = []) => {
          const result = await tx.executeQuery(CompiledQuery.raw(sql, params));

          return result.rows as Record<string, unknown>[];
        }),
      );
    } finally {
      counts.transactions += 1;
      counts.transactionMs += performance.now() - startedAtMs;
    }
  }

  await transact(async (query) => {
    await query(
      `CREATE TABLE IF NOT EXISTS spike_log (
         seq INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, key TEXT, payload TEXT NOT NULL,
         erasable TEXT NOT NULL, attachments TEXT NOT NULL, at_ms INTEGER NOT NULL
       ) STRICT`,
    );
    await query('CREATE UNIQUE INDEX IF NOT EXISTS spike_log_key ON spike_log (kind, key) WHERE key IS NOT NULL');
    await query(
      'CREATE TABLE IF NOT EXISTS spike_lease (id INTEGER PRIMARY KEY, generation INTEGER NOT NULL, running_step TEXT) STRICT',
    );
    await query('INSERT OR IGNORE INTO spike_lease (id, generation, running_step) VALUES (1, 0, NULL)');
    await query(
      `CREATE TABLE IF NOT EXISTS spike_actions (
         id INTEGER PRIMARY KEY AUTOINCREMENT, action_hash TEXT NOT NULL, step_key TEXT NOT NULL,
         tool TEXT NOT NULL, status TEXT NOT NULL, text TEXT
       ) STRICT`,
    );
  });
  counts.transactions = 0;
  counts.transactionMs = 0;

  return {
    counts,
    claim: () =>
      transact(async (query) => {
        const [row] = await query('UPDATE spike_lease SET generation = generation + 1 WHERE id = 1 RETURNING *');
        generation = row?.generation as number;

        return { generation, runningStep: (row?.running_step as string | null) ?? null };
      }),
    write: (operation) =>
      transact(async (query) => {
        const [lease] = await query('SELECT generation FROM spike_lease WHERE id = 1');

        if (lease?.generation !== generation) {
          throw new Error('the step lost its lease, so it stores nothing');
        }

        return operation({
          query,
          append: async (record) => {
            const [row] = await query(
              'INSERT INTO spike_log (kind, key, payload, erasable, attachments, at_ms) VALUES (?, ?, ?, ?, ?, ?) RETURNING *',
              [
                record.kind,
                record.key ?? null,
                JSON.stringify(record.payload ?? {}),
                JSON.stringify(record.erasable ?? {}),
                JSON.stringify(record.attachments ?? {}),
                nowMs(),
              ],
            );

            return toRecord(row as Record<string, unknown>);
          },
        });
      }),
    readAll: () =>
      transact(async (query) => (await query('SELECT * FROM spike_log ORDER BY seq')).map((row) => toRecord(row))),
    readActions: () =>
      transact(async (query) => (await query('SELECT * FROM spike_actions ORDER BY id')).map((row) => toAction(row))),
  };
}

export function toRecord(row: Record<string, unknown>): LogRecord {
  return {
    seq: row.seq as number,
    kind: row.kind as string,
    key: row.key as string | null,
    payload: JSON.parse(row.payload as string) as JSONObject,
    erasable: JSON.parse(row.erasable as string) as JSONObject,
    attachments: JSON.parse(row.attachments as string) as Record<string, string>,
    atMs: row.at_ms as number,
  };
}

export function toAction(row: Record<string, unknown>): StoredAction {
  return {
    id: row.id as number,
    actionHash: row.action_hash as string,
    stepKey: row.step_key as string,
    tool: row.tool as string,
    status: row.status as StoredAction['status'],
    text: row.text as string | null,
  };
}
