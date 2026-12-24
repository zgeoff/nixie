import type { ReadTx } from '@heynixie/kernel';
import { RECORD_PAGE_BYTES, pickTextPage } from '@heynixie/threads';
import type { LoopScope } from '../types.ts';
import { readCallWords } from './read-call-words.ts';
import type { ResultPage, ShownResult } from './read-result-page.ts';
import { readThreadResults } from './read-thread-results.ts';

// unknown-result: no tool of this thread gave a result under the action. inside-character and past-end:
// start is a place that no page's next ever names.
export type WholeResultPage =
  | { readonly kind: 'page'; readonly page: ResultPage }
  | { readonly kind: 'unknown-result' }
  | { readonly kind: 'inside-character' }
  | { readonly kind: 'past-end' };

export interface WholeResultRequest {
  readonly threadID: string;
  readonly actionID: string;
  readonly start: number;
  readonly scrubText: (text: string) => string;
}

// The longest cursor a page can carry, so the measured page is never smaller than the one returned.
const LONGEST_NEXT = `m${'9'.repeat(15)}`;

// One page of one result of the thread, from a place in its text.
export async function readWholeResult(
  tx: ReadTx<LoopScope>,
  request: WholeResultRequest,
): Promise<WholeResultPage> {
  const read = await readThreadResults(tx, request.threadID);

  const result = read.results.find((candidate) => candidate.actionID === request.actionID);

  if (result === undefined) {
    return { kind: 'unknown-result' };
  }

  const [words] = await readCallWords(tx, [result.call], {
    hidden: read.hidden,
    scrubText: request.scrubText,
  });

  const text = words?.result ?? null;

  const buildShown = (start: number, end: number): ShownResult => ({
    actionID: result.actionID,
    name: result.call.name,
    atMs: result.call.input.atMs,
    text: text === null ? null : text.slice(start, end),
    isCut: text !== null && end < text.length,
  });

  const measureBytes = (end: number): number =>
    new TextEncoder().encode(
      JSON.stringify({ results: [buildShown(request.start, end)], next: LONGEST_NEXT }),
    ).length;

  const page = pickTextPage(text ?? '', request.start, measureBytes, RECORD_PAGE_BYTES);

  if (page.kind !== 'page') {
    return page;
  }

  return {
    kind: 'page',
    page: {
      results: [buildShown(page.start, page.end)],
      next: page.next === null ? null : `m${String(page.next)}`,
    },
  };
}
