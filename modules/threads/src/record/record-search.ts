import type { JsonObject } from '@heynixie/kernel';
import type { SearchUseOptions } from '@heynixie/search';
import { TEXT_TYPE, THREAD_KINDS } from '../constants.ts';
import { text } from '../messages/own-types.ts';

// What search indexes of the record: the words each thread was sent and said, with every word kept,
// so "book before dawn" never finds "book after dawn". A typed message gives words only when its
// type says that it holds them.
export const RECORD_SEARCH: SearchUseOptions = {
  name: 'record',
  keepsFunctionWords: true,
  declarations: [
    { kind: THREAD_KINDS.delivered, keywords: pickSentWords, vectors: pickSentWords },
    { kind: THREAD_KINDS.said, keywords: pickWords, vectors: pickWords },
  ],
};

// A newer delivery names its type in its payload too, and an older one only in its clear fields.
function pickSentWords(payload: JsonObject, clear: JsonObject): string | null {
  const type = payload['type'] ?? clear['type'];

  return type === TEXT_TYPE || payload['hasWords'] === true ? pickWords(payload) : null;
}

function pickWords(payload: JsonObject): string | null {
  return text.value.safeParse(payload['value']).data?.text ?? null;
}
