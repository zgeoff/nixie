import type { JsonObject } from '@heynixie/kernel';
import type { SearchUseOptions } from '@heynixie/search';
import { TEXT_TYPE, THREAD_KINDS } from '../constants.ts';
import { text } from '../messages/own-types.ts';

// What search indexes of the record: the words each thread was sent and said, with every word kept,
// so "book before dawn" never finds "book after dawn". A typed message holds facts in place of
// words, so it gives none.
export const RECORD_SEARCH: SearchUseOptions = {
  name: 'record',
  keepsFunctionWords: true,
  declarations: [
    { kind: THREAD_KINDS.delivered, keywords: pickSentWords, vectors: pickSentWords },
    { kind: THREAD_KINDS.said, keywords: pickWords, vectors: pickWords },
  ],
};

function pickSentWords(payload: JsonObject): string | null {
  return payload['type'] === TEXT_TYPE ? pickWords(payload) : null;
}

function pickWords(payload: JsonObject): string | null {
  return text.value.safeParse(payload['value']).data?.text ?? null;
}
