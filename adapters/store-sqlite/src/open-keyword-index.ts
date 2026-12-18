import { Database } from 'bun:sqlite';

export interface KeywordMatch {
  readonly key: string;

  // BM25, higher is better
  readonly score: number;
}

export interface KeywordQuery {
  readonly limit: number;

  // In an index of 1 or 2 entries BM25 gives every word about zero weight, so a floor above zero
  // drops every match.
  readonly minScore?: number;

  // Only the entries that hold every word. Left out, one word is enough.
  readonly isEveryWord?: true;
  readonly excludedKeys?: readonly string[];

  // A query word drops out when each of its stems is a stem of one of these words.
  readonly excludedWords?: readonly string[];
}

// A full-text index of words under keys, held in an in-memory SQLite database that never reaches
// disk, so an entry's words are gone once it is removed or the process ends. It ranks by FTS5's BM25
// with the porter and unicode61 tokenizers. The caller picks the words of each text and query.
export interface KeywordIndex {
  readonly set: (key: string, words: readonly string[]) => void;
  readonly remove: (key: string) => void;
  readonly readMatches: (words: readonly string[], query: KeywordQuery) => readonly KeywordMatch[];
  readonly close: () => void;
}

export function openKeywordIndex(): KeywordIndex {
  const db = new Database(':memory:', { strict: true });

  try {
    db.run('PRAGMA temp_store = MEMORY');

    db.run(`CREATE VIRTUAL TABLE keyword_index USING fts5 (
      key UNINDEXED,
      words,
      tokenize = 'porter unicode61'
    )`);

    db.run("CREATE VIRTUAL TABLE query_words USING fts5 (word, tokenize = 'porter unicode61')");
    db.run("CREATE VIRTUAL TABLE query_word_stems USING fts5vocab (query_words, 'instance')");
  } catch (error) {
    db.close();
    throw error;
  }

  // FTS5 finds a row by its key only by reading every row, so each key's row number is kept here.
  const rows = new Map<string, number>();

  const insert = db.query('INSERT INTO keyword_index (rowid, key, words) VALUES (?, ?, ?)');
  const drop = db.query('DELETE FROM keyword_index WHERE rowid = ?');
  let lastRow = 0;

  const remove = (key: string) => {
    const row = rows.get(key);

    if (row !== undefined) {
      drop.run(row);
      rows.delete(key);
    }
  };

  return {
    set: (key, words) => {
      db.transaction(() => {
        remove(key);

        lastRow += 1;

        insert.run(lastRow, key, words.join(' '));
        rows.set(key, lastRow);
      })();
    },
    remove,
    readMatches: (words, query) => readKeywordMatches(db, words, query),
    close: () => {
      db.close();
    },
  };
}

function readKeywordMatches(
  db: Database,
  words: readonly string[],
  query: KeywordQuery,
): readonly KeywordMatch[] {
  const kept = collectKeptWords(db, words, query.excludedWords ?? []);

  if (kept.length === 0) {
    return [];
  }

  const excludedKeys = query.excludedKeys ?? [];

  const excluded =
    excludedKeys.length === 0 ? '' : `AND key NOT IN (${excludedKeys.map(() => '?').join(', ')})`;

  const joint = query.isEveryWord === true ? ' AND ' : ' OR ';

  const rows = db
    .query(
      `SELECT key, rank FROM keyword_index
        WHERE keyword_index MATCH ? AND rank <= ? ${excluded}
        ORDER BY rank LIMIT ?`,
    )
    .all(buildMatchExpression(kept, joint), -(query.minScore ?? 0), ...excludedKeys, query.limit);

  return rows.flatMap((row) => {
    const parsed = parseMatchRow(row);

    return parsed === null ? [] : [parsed];
  });
}

// Drops each query word whose every stem is a stem of an excluded word, through the stems the
// tokenizer itself makes, so "Robins" drops for the excluded name "robin".
function collectKeptWords(
  db: Database,
  words: readonly string[],
  excludedWords: readonly string[],
): readonly string[] {
  if (words.length === 0 || excludedWords.length === 0) {
    return words;
  }

  const stems = db.transaction(() => {
    const insert = db.query('INSERT INTO query_words (rowid, word) VALUES (?, ?)');

    for (const [index, word] of [...words, ...excludedWords].entries()) {
      insert.run(index, word);
    }

    const found = db.query('SELECT term, doc FROM query_word_stems').all();

    db.run('DELETE FROM query_words');

    return found.flatMap((row) => {
      const parsed = parseStemRow(row);

      return parsed === null ? [] : [parsed];
    });
  })();

  const excludedStems = new Set(
    stems.filter((row) => row.doc >= words.length).map((row) => row.term),
  );

  return words.filter((_, index) => {
    const wordStems = stems.filter((row) => row.doc === index);

    return wordStems.length === 0 || !wordStems.every((row) => excludedStems.has(row.term));
  });
}

function parseStemRow(row: unknown): { term: string; doc: number } | null {
  if (typeof row !== 'object' || row === null || !('term' in row) || !('doc' in row)) {
    return null;
  }

  return typeof row.term === 'string' && typeof row.doc === 'number'
    ? { term: row.term, doc: row.doc }
    : null;
}

// Each word is quoted so that no character in the query reads as FTS5 syntax.
function buildMatchExpression(words: readonly string[], joint: ' AND ' | ' OR '): string {
  return words.map((word) => `"${word.replaceAll('"', '""')}"`).join(joint);
}

function parseMatchRow(row: unknown): KeywordMatch | null {
  if (typeof row !== 'object' || row === null || !('key' in row) || !('rank' in row)) {
    return null;
  }

  return typeof row.key === 'string' && typeof row.rank === 'number'
    ? { key: row.key, score: -row.rank }
    : null;
}
