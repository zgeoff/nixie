import type { ReadTx } from '@heynixie/kernel';
import { RECORD_PAGE_BYTES, pickPageEntries, pickTextPage } from '@heynixie/threads';
import type { LoopScope } from '../types.ts';
import type { ThreadResult } from './collect-thread-results.ts';
import { readCallWords } from './read-call-words.ts';
import { readThreadResults } from './read-thread-results.ts';

export interface ShownResult {
  readonly actionID: string;
  readonly name: string;
  readonly atMs: number;
  readonly text: string | null;
  readonly isCut: boolean;
}

export interface ResultPage {
  readonly results: readonly ShownResult[];

  // Pass it back as after for the next page, or null on the last.
  readonly next: string | null;
}

export interface ResultPageRequest {
  readonly threadID: string;

  // The words that a result must hold, or null for every result.
  readonly query: string | null;

  // The place of the last result of the page before, or null for the first page.
  readonly beforeSeq: number | null;
  readonly limit: number;
  readonly scrubText: (text: string) => string;
}

// How many results a search opens at a time.
const OPEN_STEP = 50;

// One page of the thread's results, newest first. A search opens results until its page is full, so
// the page draws on no result past its last one.
export async function readResultPage(
  tx: ReadTx<LoopScope>,
  request: ResultPageRequest,
): Promise<ResultPage> {
  const read = await readThreadResults(tx, request.threadID);

  const beforeSeq = request.beforeSeq;

  const left = read.results.filter(
    (result) => beforeSeq === null || result.call.input.seq < beforeSeq,
  );

  const words =
    request.query
      ?.toLowerCase()
      .split(/\s+/u)
      .filter((word) => word !== '') ?? [];

  const step = request.query === null ? request.limit + 1 : OPEN_STEP;
  const found: { readonly result: ThreadResult; readonly shown: ShownResult }[] = [];

  for (let start = 0; start < left.length && found.length <= request.limit; start += step) {
    const part = left.slice(start, start + step);

    const opened = await readCallWords(
      tx,
      part.map((result) => result.call),
      { hidden: read.hidden, scrubText: request.scrubText },
    );

    found.push(
      ...part.flatMap((result, index) => {
        const text = opened[index]?.result ?? null;

        return request.query === null || hasEveryWord(text, words)
          ? [{ result, shown: toShownResult(result, text) }]
          : [];
      }),
    );
  }

  const listed = found.slice(0, request.limit);

  const results = pickPageEntries(
    listed.map((one) => one.shown),
    RECORD_PAGE_BYTES,
  );

  const last = listed[results.length - 1];

  return {
    results,
    next:
      found.length > results.length && last !== undefined
        ? String(last.result.call.input.seq)
        : null,
  };
}

function hasEveryWord(text: string | null, words: readonly string[]): boolean {
  const lower = text?.toLowerCase();

  return lower !== undefined && words.every((word) => lower.includes(word));
}

const LISTED_CHARACTERS = 2000;

function toShownResult(result: ThreadResult, text: string | null): ShownResult {
  const page = text === null ? null : pickTextPage(text, 0, (end) => end, LISTED_CHARACTERS);
  const end = page?.kind === 'page' ? page.end : 0;

  return {
    actionID: result.actionID,
    name: result.call.name,
    atMs: result.call.input.atMs,
    text: text === null ? null : text.slice(0, end),
    isCut: text !== null && end < text.length,
  };
}
