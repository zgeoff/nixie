import type { JsonObject } from '@heynixie/kernel';
import type { SearchUseOptions } from '@heynixie/search';
import { ORDINARY_KINDS } from './ordinary-projection.ts';

export const ORDINARY_SEARCH: SearchUseOptions = {
  name: 'messages',
  keepsFunctionWords: true,
  declarations: [{ kind: ORDINARY_KINDS.posted, keywords: pickWords, vectors: pickWords }],
};

function pickWords(payload: JsonObject, clear: JsonObject): string | null {
  return clear['isUserOnly'] !== true && typeof payload['text'] === 'string'
    ? payload['text']
    : null;
}
