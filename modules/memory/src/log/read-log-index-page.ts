import type { Log } from '@heynixie/log/records';
import type { LogEntry } from './read-log-page';
import { readLogEntries } from './read-log-page';
import type { LogIndex } from './start-log-index';
import type { LogInclude } from './types';

export interface LogIndexSource {
  readonly log: Pick<Log, 'deploymentKey' | 'writer'>;
  readonly index: LogIndex;
  readonly taskNames: ReadonlyMap<string, string>;
}

export interface LogIndexPageQuery {
  readonly thread: string;
  readonly from: number | null;
  readonly to: number | null;
  readonly include: readonly LogInclude[];
  readonly limit: number;

  // a cursor from an earlier page of the same search, or null for the first page
  readonly after: string | null;
}

export type LogIndexSearch =
  | { readonly kind: 'words'; readonly query: string }
  | { readonly kind: 'meaning'; readonly about: string };

// An entry with the cursor that reads the page after it.
export interface IndexedEntry {
  readonly entry: LogEntry;
  readonly cursor: string;
}

export type LogIndexPage =
  | {
      readonly status: 'ok';
      readonly entries: readonly IndexedEntry[];

      // whether the index holds matches past the last entry
      readonly hasMore: boolean;
    }
  | { readonly status: 'error'; readonly message: string };

// Reads one page of a search from the index, and decrypts only the records it shows. A page walks
// the matches of a word search from the newest, and the matches of a meaning search from the
// best.
export function readLogIndexPage(
  source: LogIndexSource,
  query: LogIndexPageQuery,
  search: LogIndexSearch,
): Promise<LogIndexPage> {
  const filter = {
    thread: query.thread,
    kinds: query.include.flatMap((name) =>
      name === 'owner' ? ['owner_message' as const] : ['model.reply' as const],
    ),
    from: query.from,
    to: query.to,
  };

  if (search.kind === 'words') {
    return readWordPage(source, { query, filter, words: search.query });
  }

  return readMeaningPage(source, { query, filter, about: search.about });
}

interface WordPageRead {
  readonly query: LogIndexPageQuery;
  readonly filter: Parameters<LogIndex['readWordMatches']>[0]['filter'];
  readonly words: string;
}

const wordCursor = /^w(?<sequence>[0-9]{1,15})$/u;

async function readWordPage(source: LogIndexSource, read: WordPageRead): Promise<LogIndexPage> {
  const cursor = read.query.after === null ? null : wordCursor.exec(read.query.after);

  if (read.query.after !== null && cursor === null) {
    return { status: 'error', message: 'after does not belong to this search' };
  }

  const fetched: IndexedEntry[] = [];
  let before = cursor === null ? null : Number(cursor.groups?.['sequence']);
  let hasMore = true;

  while (fetched.length <= read.query.limit && hasMore) {
    const sequences = await source.index.readWordMatches({
      query: read.words,
      filter: read.filter,
      before,
      limit: read.query.limit + 1,
    });

    const shown = await readLogEntries(
      source.log,
      { thread: read.query.thread, sequences },
      source.taskNames,
    );

    fetched.push(...shown.entries.map((entry) => ({ entry, cursor: `w${entry.sequence}` })));

    hasMore = sequences.length === read.query.limit + 1;
    before = sequences.at(-1) ?? before;
  }

  return {
    status: 'ok',
    entries: fetched.slice(0, read.query.limit),
    hasMore: fetched.length > read.query.limit || hasMore,
  };
}

interface MeaningPageRead {
  readonly query: LogIndexPageQuery;
  readonly filter: Parameters<LogIndex['readWordMatches']>[0]['filter'];
  readonly about: string;
}

const meaningCursor = /^m(?<offset>[0-9]{1,15})$/u;

async function readMeaningPage(
  source: LogIndexSource,
  read: MeaningPageRead,
): Promise<LogIndexPage> {
  const cursor = read.query.after === null ? null : meaningCursor.exec(read.query.after);

  if (read.query.after !== null && cursor === null) {
    return { status: 'error', message: 'after does not belong to this search' };
  }

  const found = await source.index.readMeaningMatches({ about: read.about, filter: read.filter });

  if (found.status === 'unavailable') {
    return {
      status: 'error',
      message: 'meaning search is not available here: pass query with words the entry holds',
    };
  }

  if (found.status === 'building') {
    return {
      status: 'error',
      message:
        'meaning search is still being built after the start: pass query with words the entry ' +
        'holds, or try about again later',
    };
  }

  if (found.status === 'failed') {
    return {
      status: 'error',
      message: 'meaning search failed: pass query with words the entry holds',
    };
  }

  const offset = cursor === null ? 0 : Number(cursor.groups?.['offset']);
  const entries: IndexedEntry[] = [];
  let position = offset;

  while (entries.length < read.query.limit && position < found.sequences.length) {
    const sequences = found.sequences.slice(position, position + read.query.limit);

    const shown = await readLogEntries(
      source.log,
      { thread: read.query.thread, sequences },
      source.taskNames,
    );

    const shownBySequence = new Map(shown.entries.map((entry) => [entry.sequence, entry]));

    for (const sequence of sequences) {
      position += 1;

      const entry = shownBySequence.get(sequence);

      if (entry !== undefined && entries.length < read.query.limit) {
        entries.push({ entry, cursor: `m${position}` });
      } else if (entry !== undefined) {
        position -= 1;
        break;
      }
    }
  }

  return { status: 'ok', entries, hasMore: position < found.sequences.length };
}
