import type { JsonObject } from '@heynixie/kernel';
import type { SearchableOptions } from '@heynixie/search';
import { THREAD_KINDS } from '../constants.ts';
import { text } from '../messages/own-types.ts';

// What the threads service asks search to index: the words each thread was sent and said. A typed
// message has facts in place of words, so it gives none.
export const THREADS_SEARCHABLE: SearchableOptions = {
  declarations: [THREAD_KINDS.delivered, THREAD_KINDS.said].map((kind) => ({
    kind,
    keywords: pickWords,
    vectors: pickWords,
  })),
};

function pickWords(payload: JsonObject): string | null {
  return text.value.safeParse(payload['value']).data?.text ?? null;
}
