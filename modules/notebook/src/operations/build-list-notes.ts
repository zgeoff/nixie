import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { parseListNotesInput } from '../inputs/parse-list-notes-input.ts';
import type { ListNotesInput, NoteSummary } from '../types.ts';
import { readMatchingSummaries } from './read-matching-summaries.ts';

export function buildListNotes(): Operation<ListNotesInput, NoteSummary[]> {
  return operation<ListNotesInput, NoteSummary[]>({
    parse: parseListNotesInput,
    run: (tx, input) => readMatchingSummaries(tx, input),
  });
}
