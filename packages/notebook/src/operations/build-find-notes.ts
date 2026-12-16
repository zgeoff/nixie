import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { parseFindNotesInput } from '../inputs/parse-find-notes-input.ts';
import type { FindNotesInput, NoteSummary } from '../types.ts';
import { readMatchingSummaries } from './read-matching-summaries.ts';

export function buildFindNotes(): Operation<FindNotesInput, NoteSummary[]> {
  return operation<FindNotesInput, NoteSummary[]>({
    parse: parseFindNotesInput,
    run: (tx, input) => readMatchingSummaries(tx, input),
  });
}
