import type { JsonObject } from '@heynixie/kernel';
import type { SearchUseOptions } from '@heynixie/search';
import { EDITED_KIND, WRITTEN_KIND } from '../constants.ts';
import { pickReadableBody } from './pick-readable-body.ts';

// What brings an item into a turn: each of its phrases alone, by words and by meaning.
export const MEMORY_PHRASES: SearchUseOptions = {
  name: 'phrases',
  declarations: [WRITTEN_KIND, EDITED_KIND].map((kind) => {
    // An item with no phrases gives an empty list, so an edit that drops them empties its entry too.
    const collectPhrases = (payload: JsonObject) =>
      pickReadableBody(kind, payload)?.triggers ?? null;

    return { kind, keywords: collectPhrases, vectors: collectPhrases };
  }),
};
