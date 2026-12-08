import { CompiledQuery } from '../../modules/log/node_modules/kysely';
import { withWriteTransaction } from '../../modules/log/src/record/with-write-transaction.ts';
import type { Writer } from '../../modules/log/src/types.ts';

// One record of the spike's transcript. `key` makes a write idempotent: a second append of the
// same kind and key returns the stored record and writes nothing.
export interface LogRecord {
  readonly seq: number;
  readonly kind: string;
  readonly key: string | null;
  readonly body: unknown;
  readonly atMs: number;
}

export interface LogStore {
  append(kind: string, key: string | null, body: unknown): Promise<LogRecord>;
  readAll(): Promise<LogRecord[]>;
  erase(seq: number): Promise<void>;
  readonly counts: { transactions: number; transactionMs: number; appends: number; appendMs: number };
}

interface Row {
  seq: number;
  kind: string;
  key: string | null;
  body: string;
  at_ms: number;
}

// The transcript lives in one table of `nixie.db`, and every read and write goes through nixie's
// writer. The table stands in for event kinds the log does not have yet.
export async function openLogStore(writer: Writer, nowMs: () => number): Promise<LogStore> {
  const counts = { transactions: 0, transactionMs: 0, appends: 0, appendMs: 0 };

  async function transact<T>(
    operation: (query: (sql: string, params?: unknown[]) => Promise<Row[]>) => Promise<T>,
  ): Promise<T> {
    const startedAtMs = performance.now();

    try {
      return await withWriteTransaction(writer, (tx) =>
        operation(async (sql, params = []) => {
          const result = await tx.executeQuery(CompiledQuery.raw(sql, params));

          return result.rows as Row[];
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
         seq INTEGER PRIMARY KEY AUTOINCREMENT,
         kind TEXT NOT NULL,
         key TEXT,
         body TEXT NOT NULL,
         at_ms INTEGER NOT NULL
       ) STRICT`,
    );
    await query('CREATE UNIQUE INDEX IF NOT EXISTS spike_log_key ON spike_log (kind, key) WHERE key IS NOT NULL');
  });
  counts.transactions = 0;
  counts.transactionMs = 0;

  return {
    counts,
    append: async (kind, key, body) => {
      const startedAtMs = performance.now();
      const record = await transact(async (query) => {
        if (key !== null) {
          const [held] = await query('SELECT * FROM spike_log WHERE kind = ? AND key = ?', [kind, key]);

          if (held !== undefined) {
            return toRecord(held);
          }
        }

        const [row] = await query('INSERT INTO spike_log (kind, key, body, at_ms) VALUES (?, ?, ?, ?) RETURNING *', [
          kind,
          key,
          JSON.stringify(body),
          nowMs(),
        ]);

        if (row === undefined) {
          throw new Error('the insert returned no row');
        }

        return toRecord(row);
      });
      counts.appends += 1;
      counts.appendMs += performance.now() - startedAtMs;

      return record;
    },
    readAll: () =>
      transact(async (query) => (await query('SELECT * FROM spike_log ORDER BY seq')).map((row) => toRecord(row))),
    erase: (seq) =>
      transact(async (query) => {
        await query(`UPDATE spike_log SET body = '{"erased":true}' WHERE seq = ?`, [seq]);
      }),
  };
}

function toRecord(row: Row): LogRecord {
  return { seq: row.seq, kind: row.kind, key: row.key, body: JSON.parse(row.body), atMs: row.at_ms };
}
