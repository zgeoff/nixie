import { readQueryRows, startDatabase } from '@heynixie/db/database';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';
import { splitContentWords } from '../memory/split-content-words';

export type LogRowKind = 'owner_message' | 'model.reply';

interface LogWordRow {
  readonly sequence: number;
  readonly thread: string;
  readonly kind: LogRowKind;
  readonly recordedAt: number;

  // the key that holds the record's text, so a sweep finds each row whose key went
  readonly keyID: string;
  readonly text: string;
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

// The rows' words and their details, which live in an in-memory SQLite database. The database never
// reaches disk, so a forgotten message's words never outlive the process. The words sit in an FTS5
// table whose rowid is the record's sequence, so a removal finds its row without a scan.
export interface LogWordIndex {
  readonly add: (row: LogWordRow) => Promise<void>;
  readonly remove: (sequences: readonly number[]) => Promise<void>;
  readonly removeThread: (thread: string) => Promise<readonly number[]>;
  readonly probeRow: (sequence: number) => Promise<boolean>;

  // Whether the words of the query hold no word that the index keeps, such as a query of "the".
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

export async function startLogWordIndex(): Promise<LogWordIndex> {
  const db = startDatabase(':memory:');

  try {
    await sql`create virtual table log_words using fts5 (
      text,
      tokenize = 'porter unicode61'
    )`.execute(db);

    await sql`create table log_rows (
      sequence integer primary key,
      thread text not null,
      kind text not null,
      recorded_at integer not null,
      key_id text not null
    )`.execute(db);

    await sql`create index log_rows_thread on log_rows (thread, sequence)`.execute(db);
  } catch (error) {
    await db.destroy();

    throw error;
  }

  return {
    add: (row) =>
      db.transaction().execute(async (tx) => {
        await removeRows(tx, [row.sequence]);

        await sql`insert into log_rows (sequence, thread, kind, recorded_at, key_id)
          values (${row.sequence}, ${row.thread}, ${row.kind}, ${row.recordedAt}, ${row.keyID})`.execute(
          tx,
        );

        await sql`insert into log_words (rowid, text)
          values (${row.sequence}, ${normalizeWords(row.text).join(' ')})`.execute(tx);
      }),
    remove: (sequences) => db.transaction().execute((tx) => removeRows(tx, sequences)),
    removeThread: (thread) =>
      db.transaction().execute(async (tx) => {
        const rows = await readQueryRows(
          sql`select sequence from log_rows where thread = ${thread}`,
          tx,
          z.object({ sequence: z.number() }),
        );

        const sequences = rows.map((row) => row.sequence);

        await removeRows(tx, sequences);

        return sequences;
      }),
    probeRow: async (sequence) => {
      const rows = await readQueryRows(
        sql`select sequence from log_rows where sequence = ${sequence}`,
        db,
        z.object({ sequence: z.number() }),
      );

      return rows.length > 0;
    },
    isUnsearchable: (query) => normalizeWords(query).length === 0,
    readMatches: (query, options) => readMatches(db, query, options),
    readPassing: (sequences, filter) => readPassing(db, sequences, filter),
    readKeyedRows: async () => {
      const rows = await readQueryRows(
        sql`select sequence, key_id from log_rows order by sequence`,
        db,
        z.object({ sequence: z.number(), key_id: z.string() }),
      );

      return rows.map((row) => ({ sequence: row.sequence, keyID: row.key_id }));
    },
    countRows: async () => {
      const rows = await readQueryRows(
        sql`select count(*) as total from log_rows`,
        db,
        z.object({ total: z.number() }),
      );

      return rows[0]?.total ?? 0;
    },
    stop: () => db.destroy(),
  };
}

const removeBatchSize = 500;

async function removeRows(db: Kysely<unknown>, sequences: readonly number[]): Promise<void> {
  for (let start = 0; start < sequences.length; start += removeBatchSize) {
    const batch = sequences.slice(start, start + removeBatchSize);

    await sql`delete from log_words where rowid in (${sql.join(batch)})`.execute(db);
    await sql`delete from log_rows where sequence in (${sql.join(batch)})`.execute(db);
  }
}

// The words go through the same split as memory's index, after the same Unicode folding that the
// scan of log.read applies, so a word matches the same message in either path.
function normalizeWords(text: string): readonly string[] {
  return splitContentWords(text.normalize('NFKC'));
}

async function readMatches(
  db: Kysely<unknown>,
  query: string,
  options: LogWordQuery,
): Promise<readonly number[]> {
  const words = normalizeWords(query);

  if (words.length === 0) {
    return [];
  }

  // Each word is quoted so that no character in the query reads as FTS5 syntax.
  const expression = words.map((word) => `"${word}"`).join(' AND ');

  const rows = await readQueryRows(
    sql`select r.sequence from log_words w
      join log_rows r on r.sequence = w.rowid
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
  sequences: readonly number[],
  filter: LogRowFilter,
): Promise<readonly number[]> {
  const passing = new Set<number>();

  for (let start = 0; start < sequences.length; start += removeBatchSize) {
    const batch = sequences.slice(start, start + removeBatchSize);

    const rows = await readQueryRows(
      sql`select r.sequence from log_rows r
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
