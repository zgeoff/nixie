import type { Log } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { measurePageBytes } from './measure-page-bytes';
import type { LogEntry } from './read-log-page';
import { readLogEntries } from './read-log-page';
import type { LogIndex, LogMeaningMatch } from './start-log-index';
import type { LogInclude } from './types';

export interface LogIndexSource {
  readonly log: Pick<Log, 'deploymentKey' | 'writer'>;
  readonly index: LogIndex;
  readonly taskNames: ReadonlyMap<string, string>;

  // the most bytes a page may take, the tool output limit
  readonly limitBytes: number;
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

// Reads one page of a search from the index, newest word match first or best meaning match first.
// It decrypts only the records the page shows.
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

interface PageState {
  readonly entries: IndexedEntry[];

  // set once a record did not fit, so the search goes on after the last entry kept
  isFull: boolean;
}

async function readWordPage(source: LogIndexSource, read: WordPageRead): Promise<LogIndexPage> {
  const cursor = read.query.after === null ? null : wordCursor.exec(read.query.after);

  if (read.query.after !== null && cursor === null) {
    return { status: 'error', message: 'after does not belong to this search' };
  }

  const page: PageState = { entries: [], isFull: false };
  let before = cursor === null ? null : Number(cursor.groups?.['sequence']);
  let hasMore = true;

  while (page.entries.length < read.query.limit && hasMore && !page.isFull) {
    const needed = read.query.limit - page.entries.length;

    // one match more than the page needs, to learn whether the search goes on; it is never decrypted
    const sequences = await source.index.readWordMatches({
      query: read.words,
      filter: read.filter,
      before,
      limit: needed + 1,
    });

    const taken = sequences.slice(0, needed);

    hasMore = sequences.length > needed;
    before = taken.at(-1) ?? before;

    await appendEntries(source, {
      page,
      thread: read.query.thread,
      limit: read.query.limit,
      matches: taken.map((sequence) => ({ sequence, cursor: `w${sequence}` })),
    });
  }

  return { status: 'ok', entries: page.entries, hasMore: hasMore || page.isFull };
}

interface AppendRead {
  readonly page: PageState;
  readonly thread: string;
  readonly limit: number;
  readonly matches: readonly { readonly sequence: number; readonly cursor: string }[];
}

// Stops at the first match whose size, as the index keeps it, would push the page past the limit,
// before it decrypts that match. A page keeps at least one entry. Returns how many matches it
// passed, which excludes the match that did not fit.
async function appendEntries(source: LogIndexSource, read: AppendRead): Promise<number> {
  let passed = 0;

  for (const match of read.matches) {
    if (read.page.entries.length >= read.limit) {
      break;
    }

    const entryBytes = await source.index.readEntryBytes(match.sequence);

    // a message forgotten since the match was read has left the index, and the page skips it
    if (entryBytes === null) {
      passed += 1;
      continue;
    }

    const kept = read.page.entries.map((item) => item.entry);

    if (kept.length > 0 && measurePageBytes(kept) + 1 + entryBytes > source.limitBytes) {
      read.page.isFull = true;
      break;
    }

    const shown = await readLogEntries(
      source.log,
      { thread: read.thread, sequences: [match.sequence] },
      source.taskNames,
    );

    const [entry] = shown.entries;

    if (entry !== undefined) {
      invariant(
        kept.length === 0 || measurePageBytes([...kept, entry]) <= source.limitBytes,
        'an entry outgrew the size the index keeps for it',
      );

      read.page.entries.push({ entry, cursor: match.cursor });
    }

    passed += 1;
  }

  return passed;
}

interface MeaningPageRead {
  readonly query: LogIndexPageQuery;
  readonly filter: Parameters<LogIndex['readWordMatches']>[0]['filter'];
  readonly about: string;
}

// The cursor holds the score and the sequence of the last entry, so a page that follows a forget
// still starts after that entry.
const meaningCursor = /^m(?<score>[0-9]{1,15})_(?<sequence>[0-9]{1,15})$/u;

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

  const matches = found.matches;
  const page: PageState = { entries: [], isFull: false };

  const start =
    cursor === null
      ? 0
      : pickPositionAfter(matches, {
          score: Number(cursor.groups?.['score']),
          sequence: Number(cursor.groups?.['sequence']),
        });

  const passed = await appendEntries(source, {
    page,
    thread: read.query.thread,
    limit: read.query.limit,
    matches: matches
      .slice(start)
      .map((match) => ({ sequence: match.sequence, cursor: `m${match.score}_${match.sequence}` })),
  });

  return { status: 'ok', entries: page.entries, hasMore: start + passed < matches.length };
}

// The index of the first match that ranks after the cursor's, whether or not the cursor's own match
// is still there.
function pickPositionAfter(matches: readonly LogMeaningMatch[], cursor: LogMeaningMatch): number {
  const position = matches.findIndex(
    (match) =>
      match.score < cursor.score ||
      (match.score === cursor.score && match.sequence < cursor.sequence),
  );

  return position === -1 ? matches.length : position;
}
