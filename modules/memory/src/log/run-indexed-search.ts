import type { Log } from '@heynixie/log/records';
import type { ToolOutcome } from '@heynixie/tools/definition';
import { recallPageLimitBytes } from '@heynixie/wire/text';
import type { z } from 'zod';
import { belongsToOtherReadMessage, defaultInclude, defaultLimit } from './constants';
import type { logReadArguments } from './log-read-arguments';
import { measurePageBytes } from './measure-page-bytes';
import { parseScanCursor } from './parse-scan-cursor';
import type { IndexedEntry, LogIndexSearch } from './read-log-index-page';
import { readLogIndexPage } from './read-log-index-page';
import type { LogEntry } from './read-log-page';
import type { LogIndex } from './start-log-index';
import { toEntryJSON } from './to-entry-json';
import type { LogInclude } from './types';

type LogReadInput = z.infer<typeof logReadArguments>;

export interface IndexedSearchRequest {
  readonly input: LogReadInput;
  readonly thread: string;
  readonly range: { readonly from: number | null; readonly to: number | null };
  readonly taskNames: ReadonlyMap<string, string>;
}

// What the scan still has to read after the index answered: the types the index does not hold,
// from a point of the log.
export interface TailScan {
  readonly status: 'tail';
  readonly include: readonly LogInclude[];
  readonly after: number;
}

// Answers a search from the index, or null when the scan must answer. A word search whose include
// holds both kinds of type answers the indexed ones first, then hands the scan the others.
export async function runIndexedSearch(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  index: LogIndex | null,
  request: IndexedSearchRequest,
): Promise<ToolOutcome | TailScan | null> {
  const input = request.input;

  if (input.about !== undefined && input.query !== undefined) {
    return { status: 'error', message: 'pass either about or query, not both' };
  }

  const include = input.include ?? defaultInclude;
  const indexedInclude = include.filter((name) => name === 'owner' || name === 'assistant');
  const tailInclude = include.filter((name) => name === 'tools' || name === 'tasks');
  const isIndexedRead = tailInclude.length === 0;

  if (input.about !== undefined && !isIndexedRead) {
    return {
      status: 'error',
      message:
        'about reads the owner and assistant entries only: leave tools and tasks out of include',
    };
  }

  if (input.about !== undefined && index === null) {
    return {
      status: 'error',
      message: 'meaning search is not available here: pass query with words the entry holds',
    };
  }

  const search = pickIndexSearch(input, index);
  const tailAfter = input.after === undefined ? null : parseTailCursor(input.after);

  if (tailAfter !== null) {
    const isMixedWordSearch =
      search?.kind === 'words' &&
      index?.isReady() === true &&
      indexedInclude.length > 0 &&
      tailInclude.length > 0;

    return isMixedWordSearch
      ? { status: 'tail', include: tailInclude, after: tailAfter }
      : { status: 'error', message: belongsToOtherReadMessage };
  }

  if (search === null || index === null) {
    return null;
  }

  const isWords = search.kind === 'words';
  const isScanCursor = input.after !== undefined && parseScanCursor(input.after) !== null;

  if (isWords && (!index.isReady() || indexedInclude.length === 0 || isScanCursor)) {
    return null;
  }

  if (!isWords && input.after !== undefined && isScanCursor) {
    return { status: 'error', message: 'after does not belong to this search' };
  }

  const page = await readLogIndexPage(
    {
      log,
      index,
      taskNames: request.taskNames,
      fits: (entries) => measurePageBytes(entries) <= recallPageLimitBytes,
    },
    {
      thread: request.thread,
      from: request.range.from,
      to: request.range.to,
      include: indexedInclude,
      limit: input.limit ?? defaultLimit,
      after: input.after ?? null,
    },
    search,
  );

  if (page.status === 'error') {
    return { status: 'error', message: page.message };
  }

  const hasTail = tailInclude.length > 0;

  if (hasTail && page.entries.length === 0) {
    return { status: 'tail', include: tailInclude, after: 0 };
  }

  const fitted = pickIndexedNext(page.entries, page.hasMore);
  const next = fitted.next ?? (hasTail ? 't0' : null);

  return {
    status: 'ok',
    result: {
      entries: fitted.entries.map((entry) => toEntryJSON(entry)),
      next,
    },
    record: {
      eventIDs: fitted.entries.map((entry) => String(entry.sequence)),
      next,
    },
  };
}

function pickIndexSearch(input: LogReadInput, index: LogIndex | null): LogIndexSearch | null {
  if (input.about !== undefined) {
    return { kind: 'meaning', about: input.about };
  }

  if (input.query === undefined || index === null || index.isUnsearchable(input.query)) {
    return null;
  }

  return { kind: 'words', query: input.query };
}

function parseTailCursor(after: string): number | null {
  const match = /^t(?<sequence>[0-9]{1,15})$/u.exec(after);

  return match === null ? null : Number(match.groups?.['sequence']);
}

// The entries of a page that the index read within the tool output limit, and the cursor that goes
// on after the last one, or null when the search holds no more.
function pickIndexedNext(
  indexed: readonly IndexedEntry[],
  hasMore: boolean,
): { readonly entries: readonly LogEntry[]; readonly next: string | null } {
  const last = indexed.at(-1);

  return {
    entries: indexed.map((item) => item.entry),
    next: hasMore && last !== undefined ? last.cursor : null,
  };
}
