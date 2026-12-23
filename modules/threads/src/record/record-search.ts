import type { JsonObject } from '@heynixie/kernel';
import type { SearchUseOptions } from '@heynixie/search';
import { TEXT_TYPE, THREAD_KINDS } from '../constants.ts';
import { text } from '../messages/own-types.ts';
import type { MessagePayload } from '../messages/parse-message-payload.ts';
import { pickRowPayload } from '../messages/pick-row-payload.ts';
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
    { kind: THREAD_KINDS.heard, keywords: pickHeardWords, vectors: pickHeardWords },
  ],
};

function pickSentWords(payload: JsonObject, clear: JsonObject): string | null {
  const event = parseThreadClear(THREAD_KINDS.delivered, clear);

  return event.kind === THREAD_KINDS.delivered
    ? pickWords(
        pickRowPayload(
          { from_kind: event.clear.from.kind, type: event.clear.type },
          { kind: 'present', payload },
        ),
      )
    : null;
}

// A message that can't be read, or whose typed value holds no words after all, gives none, and stops
// no search.
function pickWords(message: MessagePayload | null): string | null {
  return message !== null && (message.type === TEXT_TYPE || message.hasWords)
    ? (text.value.safeParse(message.value).data?.text ?? null)
    : null;
}

function pickSaidWords(payload: JsonObject): string | null {
  return pickWords(
    pickRowPayload({ from_kind: 'self', type: TEXT_TYPE }, { kind: 'present', payload }),
  );
}

function pickHeardWords(payload: JsonObject): string | null {
  return pickWords(
    pickRowPayload({ from_kind: 'heard', type: TEXT_TYPE }, { kind: 'present', payload }),
  );
}
