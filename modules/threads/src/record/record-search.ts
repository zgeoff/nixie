import type { JsonObject } from '@heynixie/kernel';
import type { SearchUseOptions } from '@heynixie/search';
import { TEXT_TYPE, THREAD_KINDS } from '../constants.ts';
import { text } from '../messages/own-types.ts';
import { parseMessagePayload } from '../messages/parse-message-payload.ts';
import type { MessagePayload } from '../messages/parse-message-payload.ts';
import { parseThreadClear } from '../state/parse-thread-clear.ts';

// What search indexes of the record: the words each thread was sent and said, with every word kept,
// so "book before dawn" never finds "book after dawn". A typed message gives words only when its
// type says that it holds them.
export const RECORD_SEARCH: SearchUseOptions = {
  name: 'record',
  keepsFunctionWords: true,
  declarations: [
    { kind: THREAD_KINDS.delivered, keywords: pickSentWords, vectors: pickSentWords },
    { kind: THREAD_KINDS.said, keywords: pickSaidWords, vectors: pickSaidWords },
  ],
};

function pickSentWords(payload: JsonObject, clear: JsonObject): string | null {
  const event = parseThreadClear(THREAD_KINDS.delivered, clear);

  return event.kind === THREAD_KINDS.delivered
    ? pickWords(parseMessagePayload({ kind: event.kind, type: event.clear.type }, payload))
    : null;
}

// A typed value that holds no words after all gives none, and stops no search.
function pickWords(message: MessagePayload): string | null {
  return message.type === TEXT_TYPE || message.hasWords
    ? (text.value.safeParse(message.value).data?.text ?? null)
    : null;
}

function pickSaidWords(payload: JsonObject): string | null {
  return pickWords(parseMessagePayload({ kind: THREAD_KINDS.said, type: TEXT_TYPE }, payload));
}
