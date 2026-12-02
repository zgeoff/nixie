import { readQueryRows } from '@heynixie/db/database';
import type { Log, WriteTransaction } from '@heynixie/log/records';
import { withWriteTransaction } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';

export type LogRowKind = 'owner_message' | 'model.reply';

interface LogWordRow {
  readonly sequence: number;
  readonly thread: string;
  readonly kind: LogRowKind;
  readonly recordedAt: number;

  // the key that holds the record's text, so a sweep finds each row whose key went
  readonly keyID: string;
  readonly text: string;

  // the most bytes the record's entry takes in a page of log.read
  readonly entryBytes: number;
}

export interface LogRowFilter {
  readonly thread: string;
  readonly kinds: readonly LogRowKind[];
  readonly from: number | null;
  readonly to: number | null;
}

interface LogWordQuery extends LogRowFilter {
  // only rows with a sequence below this one, for the page after a cursor
  readonly before: number | null;

  readonly limit: number;
}

interface LogKeyedRow {
  readonly sequence: number;
  readonly keyID: string;
}

// The tables of an in-memory SQLite database that the writer's connection attaches, so a forgotten
// message's words never reach the log's file or a backup of it. The FTS5 rowid is the record's
// sequence.
export interface LogWordIndex {
  readonly add: (rows: readonly LogWordRow[]) => Promise<void>;
  readonly remove: (sequences: readonly number[]) => Promise<void>;
  readonly removeThread: (thread: string) => Promise<readonly number[]>;
  readonly probeRow: (sequence: number) => Promise<boolean>;

  // The most bytes the row's entry takes in a page, or null when the index holds no such row.
  readonly readEntryBytes: (sequence: number) => Promise<number | null>;

  // Whether the query holds no word at all, such as a query of punctuation.
  readonly isUnsearchable: (query: string) => boolean;

  // The sequences of the rows that hold every word of the query, newest first.
  readonly readMatches: (query: string, options: LogWordQuery) => Promise<readonly number[]>;

  // The sequences among those given that pass the filter, in the order given.
  readonly readPassing: (
    sequences: readonly number[],
    filter: LogRowFilter,
  ) => Promise<readonly number[]>;

  readonly readKeyedRows: () => Promise<readonly LogKeyedRow[]>;
  readonly countRows: () => Promise<number>;
  readonly stop: () => Promise<void>;
}

export async function startLogWordIndex(writer: Log['writer']): Promise<LogWordIndex> {
  const db = writer.db;
  const names = buildTableNames(`log_index_${crypto.randomUUID().replaceAll('-', '')}`);

  await sql`attach database ':memory:' as ${names.schema}`.execute(db);

  try {
    await withWriteTransaction(writer, async (tx) => {
      await sql`create virtual table ${names.words} using fts5 (
        text,
        tokenize = 'porter unicode61'
      )`.execute(tx);

      await sql`create table ${names.rows} (
        sequence integer primary key,
        thread text not null,
        kind text not null,
        recorded_at integer not null,
        key_id text not null,
        entry_bytes integer not null
      )`.execute(tx);

      await sql`create index ${names.threadIndex} on log_rows (thread, sequence)`.execute(tx);
    });
  } catch (error) {
    await sql`detach database ${names.schema}`.execute(db);

    throw error;
  }

  const write = (change: (tx: WriteTransaction) => Promise<void>) =>
    withWriteTransaction(writer, change);

  return {
    add: (rows) =>
      rows.length === 0
        ? Promise.resolve()
        : write(async (tx) => {
            await removeRows(
              tx,
              names,
              rows.map((row) => row.sequence),
            );

            for (const row of rows) {
              await sql`insert into ${names.words} (rowid, text)
                values (${row.sequence}, ${splitWords(row.text).join(' ')})`.execute(tx);

              await sql`insert into ${names.rows}
                (sequence, thread, kind, recorded_at, key_id, entry_bytes)
                values (${row.sequence}, ${row.thread}, ${row.kind}, ${row.recordedAt},
                  ${row.keyID}, ${row.entryBytes})`.execute(tx);
            }
          }),
    remove: (sequences) =>
      sequences.length === 0 ? Promise.resolve() : write((tx) => removeRows(tx, names, sequences)),
    removeThread: async (thread) => {
      const rows = await readQueryRows(
        sql`select sequence from ${names.rows} where thread = ${thread}`,
        db,
        z.object({ sequence: z.number() }),
      );

      const sequences = rows.map((row) => row.sequence);

      if (sequences.length > 0) {
        await write((tx) => removeRows(tx, names, sequences));
      }

      return sequences;
    },
    probeRow: async (sequence) => {
      const rows = await readQueryRows(
        sql`select sequence from ${names.rows} where sequence = ${sequence}`,
        db,
        z.object({ sequence: z.number() }),
      );

      return rows.length > 0;
    },
    readEntryBytes: async (sequence) => {
      const rows = await readQueryRows(
        sql`select entry_bytes from ${names.rows} where sequence = ${sequence}`,
        db,
        z.object({ entry_bytes: z.number() }),
      );

      return rows[0]?.entry_bytes ?? null;
    },
    isUnsearchable: (query) => splitWords(query).length === 0,
    readMatches: (query, options) => readMatches(db, names, query, options),
    readPassing: (sequences, filter) => readPassing(db, names, sequences, filter),
    readKeyedRows: async () => {
      const rows = await readQueryRows(
        sql`select sequence, key_id from ${names.rows} order by sequence`,
        db,
        z.object({ sequence: z.number(), key_id: z.string() }),
      );

      return rows.map((row) => ({ sequence: row.sequence, keyID: row.key_id }));
    },
    countRows: async () => {
      const rows = await readQueryRows(
        sql`select count(*) as total from ${names.rows}`,
        db,
        z.object({ total: z.number() }),
      );

      return rows[0]?.total ?? 0;
    },
    stop: async () => {
      await sql`detach database ${names.schema}`.execute(db);
    },
  };
}

interface TableNames {
  readonly schema: ReturnType<typeof sql.id>;
  readonly words: ReturnType<typeof sql.id>;
  readonly rows: ReturnType<typeof sql.id>;
  readonly threadIndex: ReturnType<typeof sql.id>;
}

function buildTableNames(schema: string): TableNames {
  return {
    schema: sql.id(schema),
    words: sql.id(schema, 'log_words'),
    rows: sql.id(schema, 'log_rows'),
    threadIndex: sql.id(schema, 'log_rows_thread'),
  };
}

const removeBatchSize = 500;

async function removeRows(
  tx: WriteTransaction,
  names: TableNames,
  sequences: readonly number[],
): Promise<void> {
  for (let start = 0; start < sequences.length; start += removeBatchSize) {
    const batch = sequences.slice(start, start + removeBatchSize);

    await sql`delete from ${names.rows} where sequence in (${sql.join(batch)})`.execute(tx);
    await sql`delete from ${names.words} where rowid in (${sql.join(batch)})`.execute(tx);
  }
}

// Every word counts, function words too: a search for "book before dawn" must not find "book after
// dawn". The words go through the same Unicode folding that the scan of log.read applies.
function splitWords(text: string): readonly string[] {
  return text.normalize('NFKC').match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

async function readMatches(
  db: Kysely<unknown>,
  names: TableNames,
  query: string,
  options: LogWordQuery,
): Promise<readonly number[]> {
  const words = splitWords(query);

  if (words.length === 0) {
    return [];
  }

  // Each word is quoted so that no character in the query reads as FTS5 syntax.
  const expression = words.map((word) => `"${word}"`).join(' AND ');

  const rows = await readQueryRows(
    sql`select r.sequence from ${names.words} w
      join ${names.rows} r on r.sequence = w.rowid
      where log_words match ${expression}
        and ${buildFilter(options)}
        ${options.before === null ? sql`` : sql`and r.sequence < ${options.before}`}
      order by r.sequence desc
      limit ${options.limit}`,
    db,
    z.object({ sequence: z.number() }),
  );

  return rows.map((row) => row.sequence);
}

function buildFilter(filter: LogRowFilter) {
  return sql`r.thread = ${filter.thread}
    and r.kind in (${sql.join(filter.kinds)})
    ${filter.from === null ? sql`` : sql`and r.recorded_at >= ${filter.from}`}
    ${filter.to === null ? sql`` : sql`and r.recorded_at < ${filter.to}`}`;
}

async function readPassing(
  db: Kysely<unknown>,
  names: TableNames,
  sequences: readonly number[],
  filter: LogRowFilter,
): Promise<readonly number[]> {
  const passing = new Set<number>();

  for (let start = 0; start < sequences.length; start += removeBatchSize) {
    const batch = sequences.slice(start, start + removeBatchSize);

    const rows = await readQueryRows(
      sql`select r.sequence from ${names.rows} r
        where r.sequence in (${sql.join(batch)}) and ${buildFilter(filter)}`,
      db,
      z.object({ sequence: z.number() }),
    );

    for (const row of rows) {
      passing.add(row.sequence);
    }
  }

  return sequences.filter((sequence) => passing.has(sequence));
}
